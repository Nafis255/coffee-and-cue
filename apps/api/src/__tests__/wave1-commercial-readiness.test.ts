import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from '@coffee-and-cue/db';
import {
  devices,
  ingredients,
  menuItems,
  playTables,
  ratePlans,
  recipeLines,
  settings,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { calculateSessionCharge, type RatePlan } from '@coffee-and-cue/shared';
import { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function setupWave1Fixture() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  // Explicit WITA timestamps: 2026-06-10 14:00:00 WITA = 2026-06-10T06:00:00.000Z
  const nowRef = { current: new Date('2026-06-10T06:00:00.000Z') };
  const app = createApp({
    db,
    sessionSecret: 'wave1-commercial-readiness-secret-32-chars',
    demoMode: false,
    now: () => nowRef.current,
  });

  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const ownerProofKey = 'w1-owner-proof-key';
  const cashierProofKey = 'w1-cashier-proof-key';
  const deviceId = randomUUID();
  const deviceToken = 'cc_w1_dev_token';
  const shiftId = randomUUID();
  const menuId = randomUUID();
  const ingId = randomUUID();
  const regTable1Id = randomUUID();
  const regTable2Id = randomUUID();

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner W1',
      role: 'owner',
      email: 'owner@w1.local',
      passwordHash: hashSecretScrypt('OwnerPass2026!'),
      pinProofSalt: 's-w1-own',
      pinProofKey: ownerProofKey,
      pinVerifier: hashSecretScrypt('1122', 's-w1-own'),
      active: true,
    },
    {
      id: cashierId,
      name: 'Cashier W1',
      role: 'cashier',
      pinProofSalt: 's-w1-cas',
      pinProofKey: cashierProofKey,
      pinVerifier: hashSecretScrypt('3344', 's-w1-cas'),
      active: true,
    },
  ]);

  await db.insert(devices).values({
    id: deviceId,
    name: 'POS W1',
    tokenHash: hashToken(deviceToken),
    lastSeq: 0,
    createdBy: ownerId,
  });

  await db.insert(shifts).values({
    id: shiftId,
    userId: cashierId,
    deviceId,
    openedAt: new Date('2026-06-10T02:00:00.000Z'), // 10:00 WITA
    openingCash: 300_000,
  });

  await db.insert(ingredients).values({
    id: ingId,
    name: 'Biji Kopi Arabika',
    baseUnit: 'g',
    avgCostPer1000: 250_000,
    minStock: 100,
  });

  await db.insert(stockMovements).values({
    id: randomUUID(),
    ingredientId: ingId,
    userId: ownerId,
    type: 'purchase',
    qty: 5000,
    unitCostPer1000: 250_000,
    note: 'Stok awal',
    createdAt: new Date('2026-06-10T01:00:00.000Z'),
  });

  await db.insert(menuItems).values({
    id: menuId,
    category: 'Kopi Signature',
    name: 'Palm Espresso Latte',
    price: 35_000,
    taxCategory: 'fnb',
    active: true,
  });

  await db.insert(recipeLines).values({
    id: randomUUID(),
    menuItemId: menuId,
    ingredientId: ingId,
    qty: 20, // 20g per cup
  });

  await db.insert(playTables).values([
    { id: regTable1Id, code: 'R-01', type: 'regular', taxCategory: 'hiburan', active: true },
    { id: regTable2Id, code: 'R-02', type: 'regular', taxCategory: 'hiburan', active: true },
  ]);

  await db.insert(ratePlans).values([
    {
      id: randomUUID(),
      name: 'Regular Siang',
      tableType: 'regular',
      dayType: 'weekday',
      startTime: '10:00',
      endTime: '18:00',
      pricePerHour: 40_000,
    },
    {
      id: randomUUID(),
      name: 'Regular Malam',
      tableType: 'regular',
      dayType: 'weekday',
      startTime: '18:00',
      endTime: '02:00',
      pricePerHour: 60_000,
    },
  ]);

  await db.insert(settings).values([
    { key: 'utc_offset_minutes', value: 480, version: 1 },
    { key: 'day_start_hour', value: 6, version: 1 },
    { key: 'open_time', value: '10:00', version: 1 },
    { key: 'close_time', value: '02:00', version: 1 },
    { key: 'session_minimum_minutes', value: 60, version: 1 },
    { key: 'session_round_up_minutes', value: 15, version: 1 },
  ]);

  const ownerLogin = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@w1.local', password: 'OwnerPass2026!' }),
  });
  const ownerToken = ((await ownerLogin.json()) as { token: string }).token;

  return {
    db,
    app,
    nowRef,
    ownerId,
    cashierId,
    ownerProofKey,
    cashierProofKey,
    ownerToken,
    deviceId,
    deviceToken,
    shiftId,
    menuId,
    ingId,
    regTable1Id,
    regTable2Id,
  };
}

describe('Audit v3 Wave 1 Commercial Readiness Regressions', () => {
  it('V3-CRIT-01: calculateSessionCharge uses explicit utcOffsetMinutes (WITA) regardless of host timezone', () => {
    const plans: RatePlan[] = [
      {
        id: 'day',
        name: 'Siang',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '10:00',
        endTime: '18:00',
        pricePerHour: 40_000,
      },
      {
        id: 'night',
        name: 'Malam',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '18:00',
        endTime: '02:00',
        pricePerHour: 60_000,
      },
    ];
    // 2026-06-10T03:00:00.000Z is 11:00 WITA (inside opening hours 10:00-18:00 WITA, even in TZ=UTC Docker)
    const charge = calculateSessionCharge({
      tableType: 'regular',
      startedAt: new Date('2026-06-10T03:00:00.000Z'),
      endedAt: new Date('2026-06-10T04:00:00.000Z'),
      ratePlans: plans,
      utcOffsetMinutes: 480,
      operationalDayStartHour: 6,
    });
    expect(charge.operationalDate).toBe('2026-06-10');
    expect(charge.totalAmount).toBe(40_000);
    expect(charge.rows[0]?.ratePlanId).toBe('day');
  });

  it('V3-CRIT-03, V3-CRIT-04 & V3-HIGH-02: sync pull includes openOrder items, clearing discount to 0 works, Rp 0 order pays cleanly, and opname delta=0 succeeds', async () => {
    const ctx = await setupWave1Fixture();
    const occurredAt = ctx.nowRef.current.toISOString();
    const orderId = randomUUID();
    const itemId = randomUUID();

    const makeSigned = (
      seq: number,
      type: string,
      payload: Record<string, unknown>,
      approver?: { id: string; key: string }
    ) => {
      const mutationId = randomUUID();
      return {
        mutationId,
        seq,
        type,
        actorUserId: ctx.cashierId,
        actorProof: signActorProof(ctx.cashierProofKey, {
          mutationId,
          seq,
          type,
          actorUserId: ctx.cashierId,
          occurredAt,
          payload,
        }),
        ...(approver
          ? {
              approverUserId: approver.id,
              approverProof: signActorProof(approver.key, {
                mutationId,
                seq,
                type,
                actorUserId: approver.id,
                occurredAt,
                payload,
              }),
            }
          : {}),
        occurredAt,
        payload,
      };
    };

    // 1. Create open order + apply 10% discount -> verify sync/pull includes items
    const push1 = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.deviceToken,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          makeSigned(1, 'order.create', {
            orderId,
            shiftId: ctx.shiftId,
            type: 'dine_in',
            items: [{ id: itemId, menuItemId: ctx.menuId, qty: 1 }],
          }),
          makeSigned(2, 'order.applyDiscount', {
            orderId,
            discount: 3500,
            reason: 'Promo kasir',
          }),
        ],
      }),
    });
    const push1Json = (await push1.json()) as { results: Array<{ status: string }> };
    expect(push1Json.results.map((r) => r.status)).toEqual(['applied', 'applied']);

    // V3-CRIT-04: /sync/pull returns openOrders with items populated
    const pullRes = await ctx.app.request('/api/v1/sync/pull?cursor=0', {
      headers: { 'X-Device-Token': ctx.deviceToken },
    });
    expect(pullRes.status).toBe(200);
    const pullJson = (await pullRes.json()) as {
      openOrders: Array<{ id: string; items: Array<{ id: string; qty: number }> }>;
    };
    const pulledOrder = pullJson.openOrders.find((o) => o.id === orderId);
    expect(pulledOrder?.items).toHaveLength(1);
    expect(pulledOrder?.items[0]?.id).toBe(itemId);

    // V3-CRIT-03: Resetting discount to 0 succeeds; then applying 100% owner comp discount and paying Rp 0 succeeds (V3-HIGH-02)
    const push2 = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.deviceToken,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          makeSigned(3, 'order.applyDiscount', { orderId, discount: 0, reason: 'Hapus diskon' }),
          makeSigned(
            4,
            'order.applyDiscount',
            { orderId, discount: 35_000, reason: 'Komplimen tamu VIP' },
            { id: ctx.ownerId, key: ctx.ownerProofKey }
          ),
          makeSigned(5, 'order.pay', {
            orderId,
            shiftId: ctx.shiftId,
            payments: [],
          }),
        ],
      }),
    });
    const push2Json = (await push2.json()) as {
      results: Array<{ status: string; result?: { total?: number; status?: string } }>;
    };
    expect(push2Json.results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied']);
    expect(push2Json.results[2]?.result?.total).toBe(0);
    expect(push2Json.results[2]?.result?.status).toBe('paid');

    // V3-HIGH-02: Single-item opname with zero variance (delta === 0) succeeds 201 with movementId: null
    const opnameRes = await ctx.app.request('/api/v1/stock/opname', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.ownerToken}`,
      },
      body: JSON.stringify({
        ingredientId: ctx.ingId,
        countedQty: 4980, // 5000 initial - 20 sold
        note: 'Opname cocok',
      }),
    });
    expect(opnameRes.status).toBe(201);
    const opnameJson = (await opnameRes.json()) as { movementId: string | null; delta: number };
    expect(opnameJson.delta).toBe(0);
    expect(opnameJson.movementId).toBeNull();
  });

  it('V3-HIGH-01: table.extend rejects open-time sessions and bills only extension window on transferred prepaid sessions', async () => {
    const ctx = await setupWave1Fixture();
    const occurredAt = ctx.nowRef.current.toISOString();

    const makeCmd = (seq: number, type: string, payload: Record<string, unknown>) => {
      const mutationId = randomUUID();
      return {
        mutationId,
        seq,
        type,
        actorUserId: ctx.cashierId,
        actorProof: signActorProof(ctx.cashierProofKey, {
          mutationId,
          seq,
          type,
          actorUserId: ctx.cashierId,
          occurredAt,
          payload,
        }),
        occurredAt,
        payload,
      };
    };

    // 1. Open-time session on R-01 -> table.extend must reject 422 INVALID_TRANSITION
    const openSesId = randomUUID();
    const openOrdId = randomUUID();
    const res1 = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.deviceToken,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          makeCmd(1, 'table.start', {
            sessionId: openSesId,
            tableId: ctx.regTable1Id,
            orderId: openOrdId,
            shiftId: ctx.shiftId,
          }),
          makeCmd(2, 'table.extend', {
            sessionId: openSesId,
            addMinutes: 30,
          }),
        ],
      }),
    });
    const json1 = (await res1.json()) as {
      results: Array<{ status: string; error?: { code: string } }>;
    };
    expect(json1.results[0]?.status).toBe('applied');
    expect(json1.results[1]?.status).toBe('rejected');
    expect(json1.results[1]?.error?.code).toBe('INVALID_TRANSITION');

    // 2. Prepaid 60m package on R-02 (40,000), moved to R-01 after ending R-01, then extended +60m -> extension bills ONLY +40,000 (not 80,000!)
    const pkgSes1 = randomUUID();
    const pkgSes2 = randomUUID();
    const pkgOrdId = randomUUID();
    const res2 = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.deviceToken,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          makeCmd(3, 'table.end', { sessionId: openSesId }),
          makeCmd(4, 'table.start', {
            sessionId: pkgSes1,
            tableId: ctx.regTable2Id,
            orderId: pkgOrdId,
            shiftId: ctx.shiftId,
            plannedMinutes: 60,
          }),
          makeCmd(5, 'table.move', {
            fromSessionId: pkgSes1,
            toSessionId: pkgSes2,
            toTableId: ctx.regTable1Id,
          }),
          makeCmd(6, 'table.extend', {
            sessionId: pkgSes2,
            addMinutes: 60,
          }),
        ],
      }),
    });
    const json2 = (await res2.json()) as {
      results: Array<{ status: string; result?: { amount?: number } }>;
    };
    expect(json2.results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
    // Transferred session extension should bill only the added 60m (40,000), not double-bill original 60m
    expect(json2.results[3]?.result?.amount).toBe(40_000);
    const sessions = await ctx.db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.orderId, pkgOrdId));
    const totalSessionAmount = sessions.reduce((s, r) => s + r.amount, 0);
    expect(totalSessionAmount).toBe(80_000); // 40k original + 40k extension (never 120k!)
  });

  it('V3-HIGH-03, V3-HIGH-04, V3-HIGH-12, M-05 & M-10: void reverses exact original sale stock, deactivation grace works after key rotation, health returns 503 on DB failure & malformed JSON returns 400', async () => {
    const ctx = await setupWave1Fixture();
    const tBeforeDeactivate = '2026-06-10T05:30:00.000Z'; // 13:30 WITA
    const orderId = randomUUID();
    const payId = randomUUID();
    const receiptToken = 'w1_valid_receipt_token_24c';

    // Cashier creates & pays order offline before deactivation (20g @ 250,000/1000)
    const mCreate = randomUUID();
    const createPayload = {
      orderId,
      shiftId: ctx.shiftId,
      type: 'dine_in',
      receiptToken,
      items: [{ id: randomUUID(), menuItemId: ctx.menuId, qty: 1 }],
    };
    // Subtotal 35,000 + 5% service (1,750) + 10% tax (3,675) = 40,425
    const mPay = randomUUID();
    const payPayload = {
      orderId,
      shiftId: ctx.shiftId,
      payments: [{ id: payId, method: 'qris', amount: 40_425 }],
    };

    const offlineCmds = [
      {
        mutationId: mCreate,
        seq: 1,
        type: 'order.create',
        actorUserId: ctx.cashierId,
        actorProof: signActorProof(ctx.cashierProofKey, {
          mutationId: mCreate,
          seq: 1,
          type: 'order.create',
          actorUserId: ctx.cashierId,
          occurredAt: tBeforeDeactivate,
          payload: createPayload,
        }),
        occurredAt: tBeforeDeactivate,
        payload: createPayload,
      },
      {
        mutationId: mPay,
        seq: 2,
        type: 'order.pay',
        actorUserId: ctx.cashierId,
        actorProof: signActorProof(ctx.cashierProofKey, {
          mutationId: mPay,
          seq: 2,
          type: 'order.pay',
          actorUserId: ctx.cashierId,
          occurredAt: tBeforeDeactivate,
          payload: payPayload,
        }),
        occurredAt: tBeforeDeactivate,
        payload: payPayload,
      },
    ];

    // Owner deactivates cashier at 14:00 WITA (rotates pinProofKey per F-14, keeps previousPinProofKey for 24h grace)
    const deactRes = await ctx.app.request(`/api/v1/users/${ctx.cashierId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.ownerToken}`,
      },
      body: JSON.stringify({ active: false }),
    });
    expect(deactRes.status).toBe(200);

    // V3-HIGH-04: Pre-deactivation offline orders still sync cleanly within 24h grace!
    const syncPreDeact = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.deviceToken,
        'X-Device-Time': ctx.nowRef.current.toISOString(),
      },
      body: JSON.stringify({ commands: offlineCmds }),
    });
    const syncPreJson = (await syncPreDeact.json()) as { results: Array<{ status: string }> };
    expect(syncPreJson.results.map((r) => r.status)).toEqual(['applied', 'applied']);

    // M-05: Public receipt carries Cache-Control: no-store
    const rcptRes = await ctx.app.request(`/api/v1/public/receipts/${receiptToken}`);
    expect(rcptRes.status).toBe(200);
    expect(rcptRes.headers.get('cache-control')).toContain('no-store');

    // Admin edits recipe (20g -> 99g) and ingredient HPP (250k -> 900k) BEFORE voiding the paid order
    await ctx.db
      .update(recipeLines)
      .set({ qty: 99 })
      .where(eq(recipeLines.menuItemId, ctx.menuId));
    await ctx.db
      .update(ingredients)
      .set({ avgCostPer1000: 900_000 })
      .where(eq(ingredients.id, ctx.ingId));

    // V3-HIGH-03: Void order -> must restore exact original 20g @ 250,000 (not 99g @ 900,000!)
    const voidRes = await ctx.app.request(`/api/v1/orders/${orderId}/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.ownerToken}`,
      },
      body: JSON.stringify({ reason: 'Pelanggan batal' }),
    });
    expect(voidRes.status).toBe(200);
    const voidMoves = await ctx.db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.orderId, orderId), eq(stockMovements.type, 'void_return')));
    expect(voidMoves).toHaveLength(1);
    expect(voidMoves[0]?.qty).toBe(20);
    expect(voidMoves[0]?.unitCostPer1000).toBe(250_000);

    // M-10: Malformed JSON returns 400 VALIDATION_FAILED (never 500)
    const badJsonRes = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJsonRes.status).toBe(400);

    // V3-HIGH-12: Health probe returns 503 when database fails
    const brokenApp = createApp({
      db: {
        select: () => ({
          from: () => ({
            limit: async () => {
              throw new Error('pg_down');
            },
          }),
        }),
      } as unknown as AppDb,
      sessionSecret: 'broken-db-test-secret-32-chars-min',
      demoMode: false,
    });
    const healthDown = await brokenApp.request('/api/v1/health');
    expect(healthDown.status).toBe(503);
    const healthJson = (await healthDown.json()) as { ok: boolean; database: string };
    expect(healthJson.ok).toBe(false);
    expect(healthJson.database).toBe('degraded');
  });
});
