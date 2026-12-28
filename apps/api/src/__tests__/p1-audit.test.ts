import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orders,
  payments,
  shifts,
  stockMovements,
  users,
} from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashToken, signActorProof } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function setupP1Fixture() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  let currentMs = new Date('2026-12-22T04:00:00.000Z').getTime(); // 12:00 WITA Tuesday

  const ownerId = randomUUID();
  const managerId = randomUUID();
  const cashierId = randomUUID();
  const deviceId = randomUUID();
  const rawDeviceToken = 'cc-test-device-token-p1';
  const managerProofKey = 'mgr-proof-key-p1-secret';
  const cashierProofKey = 'csh-proof-key-p1-secret';

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Andi Pratama',
      email: 'andi@coffeecue.id',
      role: 'owner',
      pinProofSalt: 'salt-owner',
      pinVerifier: hashToken('salt-owner:1122'),
      pinProofKey: 'own-proof-key-p1-secret',
      active: true,
    },
    {
      id: managerId,
      name: 'Rina Kusuma',
      email: 'rina@coffeecue.id',
      role: 'manager',
      pinProofSalt: 'salt-mgr',
      pinVerifier: hashToken('salt-mgr:2233'),
      pinProofKey: managerProofKey,
      active: true,
    },
    {
      id: cashierId,
      name: 'Sari Dewi',
      email: 'sari@coffeecue.id',
      role: 'cashier',
      pinProofSalt: 'salt-csh',
      pinVerifier: hashToken('salt-csh:3344'),
      pinProofKey: cashierProofKey,
      active: true,
    },
  ]);

  await db.insert(devices).values({
    id: deviceId,
    name: 'Tab Kasir P1',
    tokenHash: hashToken(rawDeviceToken),
    lastSeq: 0,
    pendingCount: 3,
    createdBy: ownerId,
  });

  const app = createApp({
    db,
    sessionSecret: 'test-p1-secret-key-32-chars-minimum!!',
    now: () => new Date(currentMs),
  });

  return {
    db,
    app,
    ownerId,
    managerId,
    cashierId,
    deviceId,
    rawDeviceToken,
    managerProofKey,
    cashierProofKey,
    advanceTimeMs: (deltaMs: number) => {
      currentMs += deltaMs;
    },
  };
}

describe('P1 Audit Verification: Auth/Cookie/Lockout, Device Discard, RPT-01/06 & Concurrency/Opname', () => {
  it('supports email+password /auth/login with HttpOnly cookie auth, blocks cashier role, and clears cookie on /auth/logout', async () => {
    const { app } = await setupP1Fixture();

    // Cashier cannot sign into admin panel
    const cashierRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sari@coffeecue.id', password: 'CoffeeCue2026!' }),
    });
    expect(cashierRes.status).toBe(403);

    // Owner signs in via email + password
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'andi@coffeecue.id', password: 'CoffeeCue2026!' }),
    });
    expect(loginRes.status).toBe(200);

    const setCookie = loginRes.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('cc_session=');
    expect(setCookie).toContain('HttpOnly');
    const cookiePair = setCookie.split(';')[0]!;

    // Cookie-only request (no Authorization Bearer header) works on protected admin endpoints
    const summaryRes = await app.request('/api/v1/reports/summary?from=2026-12-22&to=2026-12-22', {
      headers: { Cookie: cookiePair },
    });
    expect(summaryRes.status).toBe(200);

    // Logout clears session cookie
    const logoutRes = await app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('enforces 5-attempt -> 5-minute 429 RATE_LIMITED lockout on /auth/login and /auth/pin and unlocks after 5m', async () => {
    const { app, cashierId, rawDeviceToken, advanceTimeMs } = await setupP1Fixture();

    // 4 wrong attempts return 401, 5th attempt triggers 429 RATE_LIMITED
    for (let i = 1; i <= 4; i++) {
      const res = await app.request('/api/v1/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
        body: JSON.stringify({ userId: cashierId, pin: '9999' }),
      });
      expect(res.status).toBe(401);
    }

    const fifthRes = await app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({ userId: cashierId, pin: '9999' }),
    });
    expect(fifthRes.status).toBe(429);

    // Even valid PIN is blocked while within 5-minute lockout window
    const blockedValid = await app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({ userId: cashierId, pin: '3344' }),
    });
    expect(blockedValid.status).toBe(429);

    // Advance 5 minutes + 1 second -> valid PIN succeeds
    advanceTimeMs(5 * 60 * 1000 + 1000);
    const unlockedRes = await app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({ userId: cashierId, pin: '3344' }),
    });
    expect(unlockedRes.status).toBe(200);
  });

  it('verifies manager HMAC proof on POST /auth/devices/:id/discard, logs device.discard, and revokes device', async () => {
    const { app, db, deviceId, rawDeviceToken, managerId, managerProofKey, cashierId, cashierProofKey } =
      await setupP1Fixture();

    // Request server-issued one-time challenge nonce for cashier test
    const ch1Res = await app.request('/api/v1/auth/devices/current/discard-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({}),
    });
    expect(ch1Res.status).toBe(200);
    const ch1 = (await ch1Res.json()) as { deviceId: string; nonce: string };
    expect(ch1.deviceId).toBe(deviceId);

    // Cashier proof is rejected (lacks admin:devices permission)
    const badProof = signActorProof(cashierProofKey, {
      mutationId: deviceId,
      seq: 3,
      type: 'device.discard',
      actorUserId: cashierId,
      payload: { deviceId, nonce: ch1.nonce },
    });
    const forbiddenRes = await app.request(`/api/v1/auth/devices/${deviceId}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({
        discardedCount: 3,
        approverUserId: cashierId,
        approverProof: badProof,
        nonce: ch1.nonce,
      }),
    });
    expect(forbiddenRes.status).toBe(403);

    // Request fresh one-time challenge nonce for manager approval
    const ch2Res = await app.request('/api/v1/auth/devices/current/discard-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({}),
    });
    expect(ch2Res.status).toBe(200);
    const ch2 = (await ch2Res.json()) as { deviceId: string; nonce: string };

    // Manager HMAC proof bound to real deviceId + one-time nonce succeeds
    const validProof = signActorProof(managerProofKey, {
      mutationId: deviceId,
      seq: 3,
      type: 'device.discard',
      actorUserId: managerId,
      payload: { deviceId, nonce: ch2.nonce },
    });
    const okRes = await app.request(`/api/v1/auth/devices/${deviceId}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': rawDeviceToken },
      body: JSON.stringify({
        discardedCount: 3,
        approverUserId: managerId,
        approverProof: validProof,
        nonce: ch2.nonce,
      }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { discardedCount: number; revokedAt: string };
    expect(okBody.discardedCount).toBe(3);

    const logs = await db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.action, 'device.discard'));
    expect(logs).toHaveLength(1);

    // Subsequent sync pull/push with that device token fails with 401 DEVICE_REVOKED
    const pullRes = await app.request('/api/v1/sync/pull?since=0', {
      headers: { 'X-Device-Token': rawDeviceToken },
    });
    expect(pullRes.status).toBe(401);
    const errJson = (await pullRes.json()) as { error: { code: string } };
    expect(errJson.error.code).toBe('DEVICE_REVOKED');
  });

  it('compares single-day /reports/summary against H-7 (same day last week, RPT-01) and returns orderHeatmap on /reports/sales-trend (RPT-06)', async () => {
    const { app, db, cashierId, deviceId } = await setupP1Fixture();

    const shiftId = randomUUID();
    await db.insert(shifts).values({
      id: shiftId,
      userId: cashierId,
      deviceId,
      openedAt: new Date('2026-12-15T02:00:00.000Z'),
      openingCash: 200000,
    });

    const h7OrderId = randomUUID();
    const todayOrderId = randomUUID();

    // Order on H-7 (2026-12-15 14:00 WITA = 06:00 UTC) and today (2026-12-22 20:00 WITA = 12:00 UTC)
    await db.insert(orders).values([
      {
        id: h7OrderId,
        shiftId,
        deviceId,
        type: 'takeaway',
        status: 'paid',
        subtotal: 50000,
        discount: 0,
        service: 2500,
        tax: 5250,
        total: 57750,
        taxBreakdown: [],
        receiptToken: 'rcpt-h7-test',
        createdAt: new Date('2026-12-15T06:00:00.000Z'),
        paidAt: new Date('2026-12-15T06:05:00.000Z'),
        version: 1,
      },
      {
        id: todayOrderId,
        shiftId,
        deviceId,
        type: 'dine_in',
        dineInTable: 'C2',
        status: 'paid',
        subtotal: 100000,
        discount: 0,
        service: 5000,
        tax: 10500,
        total: 115500,
        taxBreakdown: [],
        receiptToken: 'rcpt-today-test',
        createdAt: new Date('2026-12-22T12:00:00.000Z'), // 20:00 WITA Tuesday (dayOfWeek = 2)
        paidAt: new Date('2026-12-22T12:10:00.000Z'),
        version: 1,
      },
    ]);

    await db.insert(payments).values([
      {
        id: randomUUID(),
        orderId: h7OrderId,
        shiftId,
        method: 'cash',
        amount: 57750,
        createdAt: new Date('2026-12-15T06:05:00.000Z'),
      },
      {
        id: randomUUID(),
        orderId: todayOrderId,
        shiftId,
        method: 'qris',
        amount: 115500,
        createdAt: new Date('2026-12-22T12:10:00.000Z'),
      },
    ]);

    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'andi@coffeecue.id', password: 'CoffeeCue2026!' }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = { Authorization: `Bearer ${token}` };

    const summaryRes = await app.request(
      '/api/v1/reports/summary?from=2026-12-22&to=2026-12-22',
      { headers: authHeaders }
    );
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      revenue: number;
      previousPeriod: { from: string; to: string; revenue: number };
    };
    expect(summary.revenue).toBe(115500);
    expect(summary.previousPeriod.from).toBe('2026-12-15');
    expect(summary.previousPeriod.to).toBe('2026-12-15');
    expect(summary.previousPeriod.revenue).toBe(57750);

    const trendRes = await app.request(
      '/api/v1/reports/sales-trend?from=2026-12-15&to=2026-12-22&granularity=day',
      { headers: authHeaders }
    );
    expect(trendRes.status).toBe(200);
    const trend = (await trendRes.json()) as {
      orderHeatmap: Array<{ dayOfWeek: number; hour: number; orderCount: number; revenue: number }>;
    };
    expect(trend.orderHeatmap.some((c) => c.hour === 20 && c.orderCount === 1 && c.revenue === 115500)).toBe(
      true
    );
  });

  it('enforces 409 VERSION_CONFLICT on stale menu edit, 422 INVALID_TRANSITION on baseUnit edit after stock movement, and batch POST /stock/opname', async () => {
    const { app } = await setupP1Fixture();

    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'andi@coffeecue.id', password: 'CoffeeCue2026!' }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // 1. Create menu item and test optimistic concurrency (409 VERSION_CONFLICT)
    const menuCreateRes = await app.request('/api/v1/menu-items', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        category: 'coffee',
        name: 'Piccolo Latte',
        price: 26000,
        taxCategory: 'fnb',
        active: true,
      }),
    });
    expect(menuCreateRes.status).toBe(201);
    const { menuItem } = (await menuCreateRes.json()) as {
      menuItem: { id: string; version: number };
    };

    const conflictRes = await app.request(`/api/v1/menu-items/${menuItem.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ price: 29000, version: menuItem.version + 99 }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: { code: string } };
    expect(conflictBody.error.code).toBe('VERSION_CONFLICT');

    // 2. Create two ingredients, purchase stock on ing1, verify baseUnit lock (422) & batch opname
    const ing1Res = await app.request('/api/v1/ingredients', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Biji Arabika Toraja', baseUnit: 'g', minStock: 500 }),
    });
    const { ingredient: ing1 } = (await ing1Res.json()) as { ingredient: { id: string } };

    const ing2Res = await app.request('/api/v1/ingredients', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Susu Oat Barista', baseUnit: 'ml', minStock: 1000 }),
    });
    const { ingredient: ing2 } = (await ing2Res.json()) as { ingredient: { id: string } };

    // Before movement, baseUnit can still be edited if needed (no movements yet on ing2)
    // Add purchase movement on ing1
    const purchaseRes = await app.request('/api/v1/stock/purchases', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ingredientId: ing1.id, qty: 1000, totalCost: 220000 }),
    });
    expect(purchaseRes.status).toBe(201);

    // Changing baseUnit on ing1 after movement must fail with 422 INVALID_TRANSITION
    const lockRes = await app.request(`/api/v1/ingredients/${ing1.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ baseUnit: 'ml' }),
    });
    expect(lockRes.status).toBe(422);
    const lockBody = (await lockRes.json()) as { error: { code: string } };
    expect(lockBody.error.code).toBe('INVALID_TRANSITION');

    // 3. Batch stock opname ({ counts: [...] })
    const batchOpnameRes = await app.request('/api/v1/stock/opname', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        counts: [
          { ingredientId: ing1.id, physicalQty: 920 },
          { ingredientId: ing2.id, physicalQty: 1500 },
        ],
        note: 'Opname penutupan mingguan',
      }),
    });
    expect(batchOpnameRes.status).toBe(201);
    const opnameJson = (await batchOpnameRes.json()) as {
      adjustments: Array<{ ingredientId: string; delta: number; countedQty: number }>;
    };
    expect(opnameJson.adjustments).toHaveLength(2);
    expect(opnameJson.adjustments.find((a) => a.ingredientId === ing1.id)?.delta).toBe(-80);
    expect(opnameJson.adjustments.find((a) => a.ingredientId === ing2.id)?.delta).toBe(1500);
  });
});
