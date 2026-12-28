import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import { devices, stockMovements, users } from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashToken } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

interface AdminTestCtx {
  db: AppDb;
  app: ReturnType<typeof createApp>;
  ownerToken: string;
  managerToken: string;
  cashierToken: string;
  deviceToken: string;
  ownerId: string;
}

async function setupAdminFixture(): Promise<AdminTestCtx> {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;
  const now = new Date(2026, 5, 10, 14, 0, 0);
  const app = createApp({ db, sessionSecret: 'test-m2-secret', now: () => now });

  const ownerId = randomUUID();
  const managerId = randomUUID();
  const cashierId = randomUUID();

  await db.insert(users).values([
    { id: ownerId, name: 'Owner M2', role: 'owner', email: 'owner@m2.local', active: true, version: 1 },
    { id: managerId, name: 'Manager M2', role: 'manager', email: 'mgr@m2.local', active: true, version: 1 },
    { id: cashierId, name: 'Cashier M2', role: 'cashier', email: 'ksr@m2.local', active: true, version: 1 },
  ]);

  const deviceToken = 'm2-dev-token';
  await db.insert(devices).values({
    id: randomUUID(),
    name: 'POS M2',
    tokenHash: hashToken(deviceToken),
    lastSeq: 0,
    createdBy: ownerId,
  });

  const login = async (role: 'owner' | 'manager' | 'cashier') => {
    const res = await app.request('/api/v1/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body = (await res.json()) as any;
    return body.token as string;
  };

  return {
    db,
    app,
    ownerToken: await login('owner'),
    managerToken: await login('manager'),
    cashierToken: await login('cashier'),
    deviceToken,
    ownerId,
  };
}

describe('M2 Master Data, Recipe/HPP & Stock Movement APIs', () => {
  let ctx: AdminTestCtx;

  beforeEach(async () => {
    ctx = await setupAdminFixture();
  });

  it('enforces RBAC: cashier blocked on admin routes, manager blocked on owner-only user/settings', async () => {
    const cashierMenu = await ctx.app.request('/api/v1/menu-items', {
      headers: { Authorization: `Bearer ${ctx.cashierToken}` },
    });
    expect(cashierMenu.status).toBe(403);

    const managerMenu = await ctx.app.request('/api/v1/menu-items', {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    expect(managerMenu.status).toBe(200);

    const managerUsers = await ctx.app.request('/api/v1/users', {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    expect(managerUsers.status).toBe(403);

    const ownerUsers = await ctx.app.request('/api/v1/users', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(ownerUsers.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usersBody = (await ownerUsers.json()) as any;
    expect(usersBody.users).toHaveLength(3);
    expect(usersBody.users[0].pinProofKey).toBeUndefined();
    expect(usersBody.users[0].pinVerifier).toBeUndefined();
  });

  it('creates menu + ingredients + recipe, calculates live HPP/margin, soft deletes & bumps sync cursor', async () => {
    // 1. Create ingredient Biji Kopi (Rp 240.000 / 1000g) & Susu (Rp 22.000 / 1000ml)
    const ing1Res = await ctx.app.request('/api/v1/ingredients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ name: 'Biji Kopi Toraja', baseUnit: 'g', avgCostPer1000: 240_000, minStock: 500 }),
    });
    expect(ing1Res.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ing1 = ((await ing1Res.json()) as any).ingredient;

    const ing2Res = await ctx.app.request('/api/v1/ingredients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ name: 'Susu Fresh Milk', baseUnit: 'ml', avgCostPer1000: 22_000, minStock: 1000 }),
    });
    expect(ing2Res.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ing2 = ((await ing2Res.json()) as any).ingredient;

    // 2. Create menu Palm Sugar Latte (Rp 28.000)
    const menuRes = await ctx.app.request('/api/v1/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ category: 'Kopi Signature', name: 'Palm Sugar Latte', price: 28_000 }),
    });
    expect(menuRes.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const menu = ((await menuRes.json()) as any).menuItem;

    // 3. Put recipe: 18g kopi (4320) + 150ml susu (3300) = HPP 7620
    const recipeRes = await ctx.app.request(`/api/v1/menu-items/${menu.id}/recipe`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({
        lines: [
          { ingredientId: ing1.id, qty: 18 },
          { ingredientId: ing2.id, qty: 150 },
        ],
      }),
    });
    expect(recipeRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recipeBody = (await recipeRes.json()) as any;
    expect(recipeBody.hpp).toBe(7_620);
    expect(recipeBody.marginPercent).toBeCloseTo(((28_000 - 7_620) / 28_000) * 100, 1);

    // 4. Verify sync/pull delivers new menu item
    const pullRes = await ctx.app.request('/api/v1/sync/pull?cursor=1', {
      headers: { 'X-Device-Token': ctx.deviceToken },
    });
    expect(pullRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pullBody = (await pullRes.json()) as any;
    expect(pullBody.changes.menuItems.some((m: { id: string }) => m.id === menu.id)).toBe(true);

    // 5. Soft delete menu
    const delRes = await ctx.app.request(`/api/v1/menu-items/${menu.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.managerToken}`,
      },
    });
    expect(delRes.status).toBe(200);

    const listRes = await ctx.app.request('/api/v1/menu-items', {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listBody = (await listRes.json()) as any;
    expect(listBody.menuItems).toHaveLength(0);
  });

  it('computes weighted-average HPP on purchase (including from negative stock), waste, and opname', async () => {
    const ingRes = await ctx.app.request('/api/v1/ingredients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ name: 'Bubuk Matcha', baseUnit: 'g', avgCostPer1000: 500_000, minStock: 200 }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ing = ((await ingRes.json()) as any).ingredient;

    // Simulate negative stock (-100g) before purchase (PRD §8.3)
    await ctx.db.insert(stockMovements).values({
      id: randomUUID(),
      ingredientId: ing.id,
      userId: ctx.ownerId,
      type: 'adjustment',
      qty: -100,
      unitCostPer1000: 500_000,
      note: 'Simulated negative stock from offline sales',
      createdAt: new Date(2026, 5, 10, 11, 0, 0),
    });

    // Purchase 1000g for Rp 600.000 -> negative stock treated as 0, so new avg = Rp 600.000 / 1000g
    const pur1Res = await ctx.app.request('/api/v1/stock/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ ingredientId: ing.id, qty: 1000, totalCost: 600_000, note: 'Restock 1' }),
    });
    expect(pur1Res.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pur1 = (await pur1Res.json()) as any;
    expect(pur1.newAvgCostPer1000).toBe(600_000);
    expect(pur1.newBalance).toBe(900);

    // Purchase another 900g for Rp 720.000 (800.000/kg) -> weighted avg of (900@600k + 900@800k) = 700.000
    const pur2Res = await ctx.app.request('/api/v1/stock/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ ingredientId: ing.id, qty: 900, totalCost: 720_000, note: 'Restock 2' }),
    });
    expect(pur2Res.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pur2 = (await pur2Res.json()) as any;
    expect(pur2.newAvgCostPer1000).toBe(700_000);
    expect(pur2.newBalance).toBe(1800);

    // Waste 50g -> balance becomes 1750g
    const wasteRes = await ctx.app.request('/api/v1/stock/waste', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ ingredientId: ing.id, qty: 50, note: 'Tumpah saat kalibrasi' }),
    });
    expect(wasteRes.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await wasteRes.json()) as any).newBalance).toBe(1750);

    // Opname counted 1700g -> delta = -50g
    const opnameRes = await ctx.app.request('/api/v1/stock/opname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ ingredientId: ing.id, countedQty: 1700, note: 'Opname malam' }),
    });
    expect(opnameRes.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opname = (await opnameRes.json()) as any;
    expect(opname.delta).toBe(-50);

    // Check balances & movements ledger
    const balRes = await ctx.app.request('/api/v1/stock/balances', {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const balBody = (await balRes.json()) as any;
    expect(balBody.balances[0].balance).toBe(1700);
    expect(balBody.balances[0].isLowStock).toBe(false);

    const movRes = await ctx.app.request(`/api/v1/stock/movements?ingredientId=${ing.id}`, {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const movBody = (await movRes.json()) as any;
    expect(movBody.movements).toHaveLength(5);
  });

  it('owner can manage users, settings, and list registered devices', async () => {
    const createUserRes = await ctx.app.request('/api/v1/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.ownerToken}` },
      body: JSON.stringify({ name: 'Barista Baru', role: 'cashier', pin: '445566' }),
    });
    expect(createUserRes.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const createdUser = ((await createUserRes.json()) as any).user;

    const deactivateRes = await ctx.app.request(`/api/v1/users/${createdUser.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.ownerToken}` },
      body: JSON.stringify({ active: false }),
    });
    expect(deactivateRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const deactUser = ((await deactivateRes.json()) as any).user;
    expect(deactUser.active).toBe(false);
    expect(deactUser.deactivatedAt).not.toBeNull();

    const putSetRes = await ctx.app.request('/api/v1/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.ownerToken}` },
      body: JSON.stringify({ key: 'store_name', value: 'Coffee & Cue Pettarani' }),
    });
    expect(putSetRes.status).toBe(200);

    const devRes = await ctx.app.request('/api/v1/devices', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(devRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const devBody = (await devRes.json()) as any;
    expect(devBody.devices).toHaveLength(1);
    expect(devBody.devices[0].tokenHash).toBeUndefined();
  });
});
