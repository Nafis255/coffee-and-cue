import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  createPgliteMigrationExecutor,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  ratePlans,
  recipeLines,
  runVersionedMigrations,
  settings,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken } from '../crypto.js';
import { executeJobLogic } from '../jobs.js';
import { nextMasterVersion, type AppDb } from '../sync-engine.js';

async function setupWave2AFixture() {
  const client = new PGlite();
  await runVersionedMigrations(createPgliteMigrationExecutor(client));
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const nowRef = { current: new Date('2026-06-10T06:00:00.000Z') };
  const app = createApp({
    db,
    sessionSecret: 'wave2a-scale-hardening-secret-32-chars!!',
    demoMode: false,
    now: () => nowRef.current,
  });

  const ownerId = randomUUID();
  const inactiveMgrId = randomUUID();
  const cashierId = randomUUID();
  const deviceId = randomUUID();
  const shiftId = randomUUID();
  const activeMenuId = randomUUID();
  const inactiveMenuId = randomUUID();
  const usedIngId = randomUUID();
  const unusedIngId = randomUUID();
  const regTableId = randomUUID();
  const vipTableId = randomUUID();

  await db.insert(settings).values([
    { key: 'outlet_name', value: 'Coffee & Cue Losari Live' },
    { key: 'outlet_address', value: 'Jl. Penghibur No. 48, Makassar' },
    { key: 'open_time', value: '10:00' },
    { key: 'close_time', value: '02:00' },
    { key: 'session_minimum_minutes', value: 60 },
    { key: 'session_round_up_minutes', value: 15 },
  ]);

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner W2A',
      role: 'owner',
      email: 'Owner@W2A.Local',
      passwordHash: hashSecretScrypt('OwnerPass2026!'),
      pinProofSalt: 's-own',
      pinProofKey: 'k-own',
      pinVerifier: hashSecretScrypt('1122', 's-own'),
      active: true,
    },
    {
      id: inactiveMgrId,
      name: 'Inactive Manager',
      role: 'manager',
      email: 'inactive@w2a.local',
      passwordHash: hashSecretScrypt('InactivePass2026!'),
      active: false,
    },
    {
      id: cashierId,
      name: 'Cashier W2A',
      role: 'cashier',
      email: 'cashier@w2a.local',
      passwordHash: hashSecretScrypt('CashierPass2026!'),
      pinProofSalt: 's-cas',
      pinProofKey: 'k-cas',
      pinVerifier: hashSecretScrypt('3344', 's-cas'),
      active: true,
    },
  ]);

  await db.insert(devices).values({
    id: deviceId,
    name: 'POS W2A',
    tokenHash: hashToken('cc_w2a_dev_token'),
    lastSeq: 0,
    createdBy: ownerId,
  });

  await db.insert(shifts).values({
    id: shiftId,
    userId: cashierId,
    deviceId,
    openedAt: new Date('2026-06-10T02:00:00.000Z'),
    openingCash: 200_000,
  });

  await db.insert(ingredients).values([
    {
      id: usedIngId,
      name: 'Biji Kopi Toraja W2A',
      baseUnit: 'g',
      avgCostPer1000: 250_000,
      minStock: 500,
    },
    {
      id: unusedIngId,
      name: 'Sirup Pandan Cadangan',
      baseUnit: 'ml',
      avgCostPer1000: 120_000,
      minStock: 200,
    },
  ]);

  await db.insert(menuItems).values([
    {
      id: activeMenuId,
      category: 'Kopi Signature',
      name: 'Velvet Palm Espresso Latte',
      price: 31_000,
      taxCategory: 'fnb',
      active: true,
    },
    {
      id: inactiveMenuId,
      category: 'Non-Kopi',
      name: 'Hidden Draft Drink',
      price: 25_000,
      taxCategory: 'fnb',
      active: false,
    },
  ]);

  await db.insert(recipeLines).values({
    id: randomUUID(),
    menuItemId: activeMenuId,
    ingredientId: usedIngId,
    qty: 18,
  });

  await db.insert(playTables).values([
    { id: regTableId, code: 'B1', type: 'regular', taxCategory: 'hiburan', relayId: 'secret-relay-1', active: true },
    { id: vipTableId, code: 'VIP-1', type: 'vip', taxCategory: 'hiburan_khusus', relayId: 'secret-relay-vip', active: true },
  ]);

  await db.insert(ratePlans).values({
    id: randomUUID(),
    name: 'Reguler Siang Live',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '18:00',
    pricePerHour: 48_000,
  });

  const loginRes = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@w2a.local', password: 'OwnerPass2026!' }),
  });
  expect(loginRes.status).toBe(200);
  const { token: ownerToken } = (await loginRes.json()) as { token: string };

  return {
    client,
    db,
    app,
    nowRef,
    ownerId,
    ownerToken,
    cashierId,
    deviceId,
    shiftId,
    activeMenuId,
    usedIngId,
    unusedIngId,
    regTableId,
    vipTableId,
  };
}

describe('Wave 2 Batch 2A: DB Scale, Keyset Pagination, Public Catalog & Medium Hardening', () => {
  it('V3-HIGH-09: serves live public catalog without internal cost/relay secrets or inactive items', async () => {
    const ctx = await setupWave2AFixture();
    try {
      const res = await ctx.app.request('/api/v1/public/catalog');
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        outlet: { name: string; sessionMinimumMinutes: number };
        menuItems: Array<Record<string, unknown>>;
        ratePlans: Array<{ name: string; pricePerHour: number }>;
        tables: { totalCount: number; regularCount: number; vipCount: number; vipCodes: string[] };
      };

      expect(body.outlet.name).toBe('Coffee & Cue Losari Live');
      expect(body.menuItems).toHaveLength(1);
      expect(body.menuItems[0]?.name).toBe('Velvet Palm Espresso Latte');
      expect(body.menuItems[0]?.price).toBe(31_000);
      expect(body.menuItems[0]).not.toHaveProperty('taxCategory');
      expect(body.ratePlans[0]?.pricePerHour).toBe(48_000);
      expect(body.tables).toEqual({
        totalCount: 2,
        regularCount: 1,
        vipCount: 1,
        vipCodes: ['VIP-1'],
      });
      expect(JSON.stringify(body)).not.toContain('secret-relay');
    } finally {
      await ctx.client.close();
    }
  });

  it('M-07 & M-09: blocks email enumeration on wrong password and prevents deleting ingredients in active recipes', async () => {
    const ctx = await setupWave2AFixture();
    try {
      // Unauthenticated attacker probing inactive manager email with wrong password must get 401 (not 403)
      const probeInactive = await ctx.app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'inactive@w2a.local', password: 'WrongPassword123!' }),
      });
      expect(probeInactive.status).toBe(401);

      // Probing cashier email with wrong password must also get 401 (not 403)
      const probeCashier = await ctx.app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'cashier@w2a.local', password: 'WrongPassword123!' }),
      });
      expect(probeCashier.status).toBe(401);

      // Legitimate inactive user entering correct password still receives 403 USER_INACTIVE
      const realInactive = await ctx.app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'INACTIVE@w2a.local', password: 'InactivePass2026!' }),
      });
      expect(realInactive.status).toBe(403);

      // M-09: Deleting ingredient used by active menu recipe is blocked with 409
      const delUsed = await ctx.app.request(`/api/v1/ingredients/${ctx.usedIngId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${ctx.ownerToken}`,
          'Content-Type': 'application/json',
        },
      });
      expect(delUsed.status).toBe(409);
      const delUsedErr = (await delUsed.json()) as { error: { code: string; message: string } };
      expect(delUsedErr.error.code).toBe('INVALID_TRANSITION');
      expect(delUsedErr.error.message).toContain('Velvet Palm Espresso Latte');

      // Unused ingredient can be soft-deleted cleanly
      const delUnused = await ctx.app.request(`/api/v1/ingredients/${ctx.unusedIngId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${ctx.ownerToken}`,
          'Content-Type': 'application/json',
        },
      });
      expect(delUnused.status).toBe(200);
    } finally {
      await ctx.client.close();
    }
  });

  it('M-04 & V3-HIGH-05: counts only paid table revenue in reports/tables and runs SQL SUM() GROUP BY summary & jobs', async () => {
    const ctx = await setupWave2AFixture();
    try {
      const paidOrderId = randomUUID();
      const openOrderId = randomUUID();

      await ctx.db.insert(orders).values([
        {
          id: paidOrderId,
          shiftId: ctx.shiftId,
          deviceId: ctx.deviceId,
          type: 'table_play',
          status: 'paid',
          subtotal: 50_000,
          discount: 0,
          service: 2_500,
          tax: 5_250,
          total: 57_750,
          taxBreakdown: [],
          receiptToken: 'rcpt_w2a_paid_token_12345678',
          createdAt: new Date('2026-06-10T04:00:00.000Z'),
          paidAt: new Date('2026-06-10T05:00:00.000Z'),
        },
        {
          id: openOrderId,
          shiftId: ctx.shiftId,
          deviceId: ctx.deviceId,
          type: 'table_play',
          status: 'open',
          subtotal: 95_000,
          discount: 0,
          service: 4_750,
          tax: 9_975,
          total: 109_725,
          taxBreakdown: [],
          receiptToken: 'rcpt_w2a_open_token_12345678',
          createdAt: new Date('2026-06-10T04:30:00.000Z'),
        },
      ]);

      await ctx.db.insert(orderItems).values({
        id: randomUUID(),
        orderId: paidOrderId,
        menuItemId: ctx.activeMenuId,
        nameSnapshot: 'Velvet Palm Espresso Latte',
        taxCategory: 'fnb',
        qty: 1,
        unitPrice: 2_000,
        unitCost: 500,
        status: 'active',
      });

      await ctx.db.insert(tableSessions).values([
        {
          id: randomUUID(),
          tableId: ctx.regTableId,
          orderId: paidOrderId,
          taxCategory: 'hiburan',
          startedAt: new Date('2026-06-10T04:00:00.000Z'),
          endedAt: new Date('2026-06-10T05:00:00.000Z'),
          amount: 48_000,
          rateBreakdown: [],
        },
        {
          id: randomUUID(),
          tableId: ctx.vipTableId,
          orderId: openOrderId,
          taxCategory: 'hiburan_khusus',
          startedAt: new Date('2026-06-10T04:30:00.000Z'),
          endedAt: new Date('2026-06-10T05:30:00.000Z'),
          amount: 95_000,
          rateBreakdown: [],
        },
      ]);

      await ctx.db.insert(payments).values({
        id: randomUUID(),
        orderId: paidOrderId,
        shiftId: ctx.shiftId,
        method: 'qris',
        amount: 57_750,
        createdAt: new Date('2026-06-10T05:00:00.000Z'),
      });

      const tblRes = await ctx.app.request('/api/v1/reports/tables?from=2026-06-10&to=2026-06-10', {
        headers: { Authorization: `Bearer ${ctx.ownerToken}` },
      });
      expect(tblRes.status).toBe(200);
      const tblBody = (await tblRes.json()) as {
        tables: Array<{ code: string; sessionCount: number; totalMinutes: number; revenue: number }>;
      };
      const b1 = tblBody.tables.find((t) => t.code === 'B1')!;
      const vip1 = tblBody.tables.find((t) => t.code === 'VIP-1')!;
      expect(b1.revenue).toBe(48_000);
      expect(vip1.sessionCount).toBe(1);
      expect(vip1.totalMinutes).toBe(60);
      // Unpaid open order must NOT inflate realized table revenue
      expect(vip1.revenue).toBe(0);

      const sumRes = await ctx.app.request('/api/v1/reports/summary?from=2026-06-10&to=2026-06-10', {
        headers: { Authorization: `Bearer ${ctx.ownerToken}` },
      });
      expect(sumRes.status).toBe(200);
      const sumBody = (await sumRes.json()) as {
        revenue: number;
        fnbRevenue: number;
        tableRevenue: number;
        totalHpp: number;
        live: { lowStockCount: number };
      };
      expect(sumBody.revenue).toBe(57_750);
      expect(sumBody.fnbRevenue).toBe(2_000);
      expect(sumBody.tableRevenue).toBe(48_000);
      expect(sumBody.totalHpp).toBe(500);
      expect(sumBody.live.lowStockCount).toBe(2);

      const lowJob = await executeJobLogic(
        { db: ctx.db, demoMode: false, getNow: () => ctx.nowRef.current },
        'stock.lowStockCheck'
      );
      expect(lowJob.lowStockCount).toBe(2);
    } finally {
      await ctx.client.close();
    }
  });

  it('V3-HIGH-05 & V3-HIGH-10: supports tie-safe (createdAt, id) keyset pagination and atomic master_version_seq', async () => {
    const ctx = await setupWave2AFixture();
    try {
      // Atomic monotonic versions via master_version_seq
      const versions = await Promise.all([
        nextMasterVersion(ctx.db),
        nextMasterVersion(ctx.db),
        nextMasterVersion(ctx.db),
      ]);
      expect(new Set(versions).size).toBe(3);

      // Insert 5 activity logs & 5 stock movements sharing the EXACT same millisecond timestamp
      const identicalTime = new Date('2026-06-10T05:15:00.000Z');
      for (let i = 0; i < 5; i++) {
        await ctx.db.insert(activityLogs).values({
          id: randomUUID(),
          userId: ctx.ownerId,
          action: 'menu.update',
          entity: 'menu_item',
          entityId: ctx.activeMenuId,
          payload: { step: i },
          createdAt: identicalTime,
        });
        await ctx.db.insert(stockMovements).values({
          id: randomUUID(),
          ingredientId: ctx.usedIngId,
          userId: ctx.ownerId,
          type: 'purchase',
          qty: 100 + i,
          unitCostPer1000: 250_000,
          note: `Batch ${i}`,
          createdAt: identicalTime,
        });
      }

      // Activity logs keyset pagination (limit=2 -> 2 + 2 + 1 = 5 unique rows, 0 duplicates)
      const seenLogIds = new Set<string>();
      let logCursor: string | null = null;
      let pages = 0;
      do {
        const qs = new URLSearchParams({ limit: '2', action: 'menu.' });
        if (logCursor) qs.set('cursor', logCursor);
        const pageRes = await ctx.app.request(`/api/v1/activity-logs?${qs}`, {
          headers: { Authorization: `Bearer ${ctx.ownerToken}` },
        });
        expect(pageRes.status).toBe(200);
        const pageBody = (await pageRes.json()) as {
          logs: Array<{ id: string }>;
          nextCursor: string | null;
        };
        for (const l of pageBody.logs) {
          expect(seenLogIds.has(l.id)).toBe(false);
          seenLogIds.add(l.id);
        }
        logCursor = pageBody.nextCursor;
        pages += 1;
      } while (logCursor && pages < 5);

      expect(seenLogIds.size).toBe(5);
      expect(pages).toBe(3);

      // Stock movements keyset pagination with identical timestamps
      const seenMoveIds = new Set<string>();
      let moveCursor: string | null = null;
      do {
        const qs = new URLSearchParams({ ingredientId: ctx.usedIngId, limit: '2' });
        if (moveCursor) qs.set('cursor', moveCursor);
        const mvRes = await ctx.app.request(`/api/v1/stock/movements?${qs}`, {
          headers: { Authorization: `Bearer ${ctx.ownerToken}` },
        });
        expect(mvRes.status).toBe(200);
        const mvBody = (await mvRes.json()) as {
          movements: Array<{ id: string }>;
          nextCursor: string | null;
        };
        for (const m of mvBody.movements) {
          expect(seenMoveIds.has(m.id)).toBe(false);
          seenMoveIds.add(m.id);
        }
        moveCursor = mvBody.nextCursor;
      } while (moveCursor);

      expect(seenMoveIds.size).toBe(5);
    } finally {
      await ctx.client.close();
    }
  });
});
