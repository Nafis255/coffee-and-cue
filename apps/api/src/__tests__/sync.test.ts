import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq, and } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  playTables,
  ratePlans,
  recipeLines,
  settings,
  stockMovements,
  syncMutations,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashToken, signActorProof } from '../crypto.js';
import { nextMasterVersion, type AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_PATH = resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql');
const DDL_SQL = readFileSync(DDL_PATH, 'utf-8');

interface TestCtx {
  db: AppDb;
  app: ReturnType<typeof createApp>;
  nowRef: { current: Date };
  ownerId: string;
  cashierId: string;
  cashierProofKey: string;
  ownerProofKey: string;
  device1Id: string;
  device1Token: string;
  device2Id: string;
  device2Token: string;
  menuKopiId: string;
  ingredientBijiId: string;
  table1Id: string;
  table2Id: string;
  ratePlanWeekdayId: string;
  shift1Id: string;
}

async function setupFixture(): Promise<TestCtx> {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  // Fixed weekday afternoon (Wednesday 2026-06-10 14:00:00 local)
  const nowRef = { current: new Date(2026, 5, 10, 14, 0, 0) };
  const app = createApp({
    db,
    sessionSecret: 'test-secret',
    now: () => nowRef.current,
  });

  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const ownerProofKey = 'owner-secret-proof-key';
  const cashierProofKey = 'cashier-secret-proof-key';

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner Test',
      role: 'owner',
      email: 'owner@test.local',
      pinProofSalt: 's1',
      pinProofKey: ownerProofKey,
      pinVerifier: hashToken('s1:111111'),
      active: true,
      version: 1,
    },
    {
      id: cashierId,
      name: 'Kasir Test',
      role: 'cashier',
      email: 'kasir@test.local',
      pinProofSalt: 's2',
      pinProofKey: cashierProofKey,
      pinVerifier: hashToken('s2:222222'),
      active: true,
      version: 1,
    },
  ]);

  const device1Id = randomUUID();
  const device1Token = 'dev-token-1';
  const device2Id = randomUUID();
  const device2Token = 'dev-token-2';

  await db.insert(devices).values([
    {
      id: device1Id,
      name: 'POS Kasir 1',
      tokenHash: hashToken(device1Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
    {
      id: device2Id,
      name: 'POS Kasir 2',
      tokenHash: hashToken(device2Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
  ]);

  await db.insert(settings).values([
    { key: 'service_charge_bps', value: 500, version: 1 },
    { key: 'tax_rates_bps', value: { fnb: 1000, hiburan: 1000, hiburan_khusus: 1000 }, version: 1 },
    { key: 'business_hours', value: { open: '10:00', close: '02:00' }, version: 1 },
    { key: 'rounding_minutes', value: 15, version: 1 },
    { key: 'minimum_minutes', value: 60, version: 1 },
  ]);

  const ingredientBijiId = randomUUID();
  await db.insert(ingredients).values({
    id: ingredientBijiId,
    name: 'Biji Kopi Arabika',
    baseUnit: 'g',
    avgCostPer1000: 250_000,
    minStock: 1000,
  });

  await db.insert(stockMovements).values({
    id: randomUUID(),
    ingredientId: ingredientBijiId,
    userId: ownerId,
    type: 'purchase',
    qty: 50_000,
    unitCostPer1000: 250_000,
    note: 'Stok awal',
    createdAt: new Date(2026, 5, 10, 9, 0, 0),
  });

  const menuKopiId = randomUUID();
  await db.insert(menuItems).values({
    id: menuKopiId,
    category: 'Kopi',
    name: 'Kopi Susu Gula Aren',
    price: 28_000,
    taxCategory: 'fnb',
    active: true,
    version: 1,
  });

  await db.insert(recipeLines).values({
    id: randomUUID(),
    menuItemId: menuKopiId,
    ingredientId: ingredientBijiId,
    qty: 18,
  });

  const table1Id = randomUUID();
  const table2Id = randomUUID();
  await db.insert(playTables).values([
    { id: table1Id, code: 'M01', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
    { id: table2Id, code: 'M02', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
  ]);

  const ratePlanWeekdayId = randomUUID();
  await db.insert(ratePlans).values({
    id: ratePlanWeekdayId,
    name: 'Regular Weekday All Day',
    tableType: 'regular',
    dayType: 'all',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 40_000,
    version: 1,
  });

  // Open shift 1 on device 1
  const shift1Id = randomUUID();
  const openMutId = randomUUID();
  const openOccurredAt = new Date(2026, 5, 10, 10, 0, 0).toISOString();
  const openPayload = { shiftId: shift1Id, openingCash: 500_000 };
  const openCmd = {
    mutationId: openMutId,
    seq: 1,
    type: 'shift.open' as const,
    actorUserId: cashierId,
    actorProof: signActorProof(cashierProofKey, {
      mutationId: openMutId,
      seq: 1,
      type: 'shift.open',
      actorUserId: cashierId,
      occurredAt: openOccurredAt,
      payload: openPayload,
    }),
    occurredAt: openOccurredAt,
    payload: openPayload,
  };

  const res = await app.request('/api/v1/sync/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Token': device1Token,
      'X-Device-Time': nowRef.current.toISOString(),
    },
    body: JSON.stringify({ commands: [openCmd] }),
  });
  expect(res.status).toBe(200);

  return {
    db,
    app,
    nowRef,
    ownerId,
    cashierId,
    cashierProofKey,
    ownerProofKey,
    device1Id,
    device1Token,
    device2Id,
    device2Token,
    menuKopiId,
    ingredientBijiId,
    table1Id,
    table2Id,
    ratePlanWeekdayId,
    shift1Id,
  };
}

function makeCmd(
  ctx: TestCtx,
  opts: {
    mutationId?: string;
    seq: number;
    type: string;
    actorUserId?: string;
    proofKey?: string;
    occurredAt: Date;
    skewAtCreationMs?: number;
    retryOf?: string;
    payload: Record<string, unknown>;
  }
) {
  const mutationId = opts.mutationId ?? randomUUID();
  const actorUserId = opts.actorUserId ?? ctx.cashierId;
  const proofKey = opts.proofKey ?? ctx.cashierProofKey;
  const occurredAtIso = opts.occurredAt.toISOString();
  return {
    mutationId,
    seq: opts.seq,
    type: opts.type,
    actorUserId,
    actorProof: signActorProof(proofKey, {
      mutationId,
      seq: opts.seq,
      type: opts.type,
      actorUserId,
      occurredAt: occurredAtIso,
      payload: opts.payload,
    }),
    occurredAt: occurredAtIso,
    ...(opts.skewAtCreationMs !== undefined ? { skewAtCreationMs: opts.skewAtCreationMs } : {}),
    ...(opts.retryOf ? { retryOf: opts.retryOf } : {}),
    payload: opts.payload,
  };
}

async function push(
  ctx: TestCtx,
  commands: unknown[],
  deviceToken = ctx.device1Token,
  deviceTime = ctx.nowRef.current
) {
  const res = await ctx.app.request('/api/v1/sync/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Token': deviceToken,
      'X-Device-Time': deviceTime.toISOString(),
    },
    body: JSON.stringify({ commands }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: (await res.json()) as any };
}

describe('TDD §9.3 Sync Engine — 13 Mandatory Scenarios + Auth & Public Receipt', () => {
  let ctx: TestCtx;

  beforeEach(async () => {
    ctx = await setupFixture();
  });

  it('#1 Duplicate batch returns duplicate with zero state changes', async () => {
    const orderId = randomUUID();
    const cmd = makeCmd(ctx, {
      seq: 2,
      type: 'order.create',
      occurredAt: new Date(2026, 5, 10, 14, 1, 0),
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        type: 'dine_in',
        items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 2 }],
      },
    });

    const r1 = await push(ctx, [cmd]);
    expect(r1.status).toBe(200);
    expect(r1.body.results[0].status).toBe('applied');

    const r2 = await push(ctx, [cmd]);
    expect(r2.status).toBe(200);
    expect(r2.body.results[0].status).toBe('duplicate');

    const allOrders = await ctx.db.select().from(orders);
    expect(allOrders).toHaveLength(1);
  });

  it('#2 Disconnect after save before response: resend yields duplicate without double entry', async () => {
    const orderId = randomUUID();
    const createCmd = makeCmd(ctx, {
      seq: 2,
      type: 'order.create',
      occurredAt: new Date(2026, 5, 10, 14, 1, 0),
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        type: 'takeaway',
        items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 1 }],
      },
    });
    const rCreate = await push(ctx, [createCmd]);
    const expectedTotal = rCreate.body.results[0].result.total as number;

    const payCmd = makeCmd(ctx, {
      seq: 3,
      type: 'order.pay',
      occurredAt: new Date(2026, 5, 10, 14, 2, 0),
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        payments: [{ id: randomUUID(), method: 'cash', amount: expectedTotal, tendered: 50_000 }],
      },
    });

    const firstTry = await push(ctx, [payCmd]);
    expect(firstTry.body.results[0].status).toBe('applied');

    // Simulated client retry after network drop
    const resend = await push(ctx, [payCmd]);
    expect(resend.body.results[0].status).toBe('duplicate');
    expect(resend.body.results[0].result.status).toBe('paid');

    const sales = await ctx.db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.orderId, orderId), eq(stockMovements.type, 'sale')));
    expect(sales).toHaveLength(1);
    expect(sales[0]?.qty).toBe(-18);
  });

  it('#3 Batch with 3rd command rejected: 1-2 & 5 apply, dependent #4 gets DEPENDENCY_REJECTED', async () => {
    // Occupy table 1 first so command #3 fails with TABLE_BUSY
    const preOrderId = randomUUID();
    const preSessionId = randomUUID();
    await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'table.start',
        occurredAt: new Date(2026, 5, 10, 13, 0, 0),
        payload: { sessionId: preSessionId, tableId: ctx.table1Id, orderId: preOrderId, shiftId: ctx.shift1Id },
      }),
    ]);

    const orderA = randomUUID();
    const orderB = randomUUID(); // created by failing #3
    const orderC = randomUUID();

    const batch = [
      makeCmd(ctx, {
        seq: 3,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 14, 1, 0),
        payload: { orderId: orderA, shiftId: ctx.shift1Id, type: 'dine_in' },
      }),
      makeCmd(ctx, {
        seq: 4,
        type: 'order.addItems',
        occurredAt: new Date(2026, 5, 10, 14, 2, 0),
        payload: { orderId: orderA, items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 1 }] },
      }),
      makeCmd(ctx, {
        seq: 5,
        type: 'table.start',
        occurredAt: new Date(2026, 5, 10, 14, 3, 0),
        payload: { sessionId: randomUUID(), tableId: ctx.table1Id, orderId: orderB, shiftId: ctx.shift1Id },
      }),
      makeCmd(ctx, {
        seq: 6,
        type: 'order.addItems',
        occurredAt: new Date(2026, 5, 10, 14, 4, 0),
        payload: { orderId: orderB, items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 1 }] },
      }),
      makeCmd(ctx, {
        seq: 7,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 14, 5, 0),
        payload: { orderId: orderC, shiftId: ctx.shift1Id, type: 'takeaway' },
      }),
    ];

    const res = await push(ctx, batch);
    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'rejected',
      'rejected',
      'applied',
    ]);
    expect(res.body.results[2].error.code).toBe('TABLE_BUSY');
    expect(res.body.results[3].error.code).toBe('DEPENDENCY_REJECTED');
  });

  it('#4 Two offline devices start same table: 1 applied, 1 TABLE_BUSY', async () => {
    // Open shift on device 2
    const shift2Id = randomUUID();
    await push(
      ctx,
      [
        makeCmd(ctx, {
          seq: 1,
          type: 'shift.open',
          occurredAt: new Date(2026, 5, 10, 10, 5, 0),
          payload: { shiftId: shift2Id, openingCash: 300_000 },
        }),
      ],
      ctx.device2Token
    );

    const r1 = await push(
      ctx,
      [
        makeCmd(ctx, {
          seq: 2,
          type: 'table.start',
          occurredAt: new Date(2026, 5, 10, 14, 0, 0),
          payload: {
            sessionId: randomUUID(),
            tableId: ctx.table1Id,
            orderId: randomUUID(),
            shiftId: ctx.shift1Id,
          },
        }),
      ],
      ctx.device1Token
    );

    const r2 = await push(
      ctx,
      [
        makeCmd(ctx, {
          seq: 2,
          type: 'table.start',
          occurredAt: new Date(2026, 5, 10, 14, 0, 5),
          payload: {
            sessionId: randomUUID(),
            tableId: ctx.table1Id,
            orderId: randomUUID(),
            shiftId: shift2Id,
          },
        }),
      ],
      ctx.device2Token
    );

    expect(r1.body.results[0].status).toBe('applied');
    expect(r2.body.results[0].status).toBe('rejected');
    expect(r2.body.results[0].error.code).toBe('TABLE_BUSY');
  });

  it('#5 Device clock behind 10 min: corrected timestamp, accurate session charge, clockWarning returned', async () => {
    const behind10Min = new Date(ctx.nowRef.current.getTime() - 10 * 60_000);
    const sessionId = randomUUID();
    const orderId = randomUUID();

    // Device clock says 11:50 -> corrected to 12:00; ends at 12:50 -> corrected to 13:00 (60 min = Rp 40.000)
    const startRaw = new Date(2026, 5, 10, 11, 50, 0);
    const endRaw = new Date(2026, 5, 10, 12, 50, 0);

    const res = await push(
      ctx,
      [
        makeCmd(ctx, {
          seq: 2,
          type: 'table.start',
          occurredAt: startRaw,
          payload: { sessionId, tableId: ctx.table1Id, orderId, shiftId: ctx.shift1Id },
        }),
        makeCmd(ctx, {
          seq: 3,
          type: 'table.end',
          occurredAt: endRaw,
          payload: { sessionId },
        }),
      ],
      ctx.device1Token,
      behind10Min
    );

    expect(res.status).toBe(200);
    expect(res.body.clockWarning).toBeDefined();
    expect(res.body.clockWarning.skewMs).toBe(10 * 60_000);
    expect(res.body.results[0].status).toBe('applied');
    expect(res.body.results[1].status).toBe('applied');
    expect(res.body.results[1].result.amount).toBe(40_000);

    const [ses] = await ctx.db.select().from(tableSessions).where(eq(tableSessions.id, sessionId));
    expect(ses?.startedAt.getTime()).toBe(new Date(2026, 5, 10, 12, 0, 0).getTime());
    expect(ses?.endedAt?.getTime()).toBe(new Date(2026, 5, 10, 13, 0, 0).getTime());
  });

  it('#6 Offline burst of 500 commands (250 orders created + paid) preserves totals and stock balance', async () => {
    // 1x Kopi Susu (28,000) + 5% service (1,400) = 29,400 + 10% tax (2,940) = 32,340
    const expectedUnitTotal = 32_340;
    const allCmds = [];
    let seq = 2;
    const baseTime = new Date(2026, 5, 10, 10, 10, 0).getTime();

    for (let i = 0; i < 250; i++) {
      const orderId = randomUUID();
      allCmds.push(
        makeCmd(ctx, {
          seq: seq++,
          type: 'order.create',
          occurredAt: new Date(baseTime + i * 20_000),
          payload: {
            orderId,
            shiftId: ctx.shift1Id,
            type: 'takeaway',
            items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 1 }],
          },
        })
      );
      allCmds.push(
        makeCmd(ctx, {
          seq: seq++,
          type: 'order.pay',
          occurredAt: new Date(baseTime + i * 20_000 + 5_000),
          payload: {
            orderId,
            shiftId: ctx.shift1Id,
            payments: [{ id: randomUUID(), method: 'qris', amount: expectedUnitTotal }],
          },
        })
      );
    }

    // Push in 5 batches of 100 commands
    for (let b = 0; b < 5; b++) {
      const slice = allCmds.slice(b * 100, (b + 1) * 100);
      const res = await push(ctx, slice);
      expect(res.status).toBe(200);
      expect(res.body.results.every((r: { status: string }) => r.status === 'applied')).toBe(true);
    }

    const paidOrders = await ctx.db.select().from(orders).where(eq(orders.status, 'paid'));
    expect(paidOrders).toHaveLength(250);
    const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
    expect(totalRevenue).toBe(250 * expectedUnitTotal);

    const moves = await ctx.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.ingredientId, ctx.ingredientBijiId));
    const finalStock = moves.reduce((s, m) => s + m.qty, 0);
    expect(finalStock).toBe(50_000 - 250 * 18);
  }, 30_000);

  it('#7 Menu price changed by admin while offline: server-authoritative price enforced & sync.price_mismatch logged', async () => {
    await ctx.db
      .update(menuItems)
      .set({ price: 35_000, version: 2 })
      .where(eq(menuItems.id, ctx.menuKopiId));

    const orderId = randomUUID();
    const itemId = randomUUID();
    const res = await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 14, 1, 0),
        payload: {
          orderId,
          shiftId: ctx.shift1Id,
          type: 'dine_in',
          items: [{ id: itemId, menuItemId: ctx.menuKopiId, qty: 1, unitPrice: 28_000 }],
        },
      }),
    ]);

    expect(res.body.results[0].status).toBe('applied');
    const [oi] = await ctx.db.select().from(orderItems).where(eq(orderItems.id, itemId));
    expect(oi?.unitPrice).toBe(35_000);

    const logs = await ctx.db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.action, 'sync.price_mismatch'));
    expect(logs).toHaveLength(1);
    const mismatchPayload = logs[0]?.payload as Record<string, unknown> | undefined;
    expect(mismatchPayload?.commandPrice).toBe(28_000);
    expect(mismatchPayload?.currentPrice).toBe(35_000);
    expect(mismatchPayload?.enforcedPrice).toBe(35_000);
  });

  it('#8 User deactivated while offline: before deactivated_at applied, after rejected USER_INACTIVE', async () => {
    const deactivatedAt = new Date(2026, 5, 10, 13, 0, 0);
    await ctx.db
      .update(users)
      .set({ active: false, deactivatedAt, version: 2 })
      .where(eq(users.id, ctx.cashierId));

    const res = await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 12, 30, 0),
        payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
      }),
      makeCmd(ctx, {
        seq: 3,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 13, 15, 0),
        payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
      }),
    ]);

    expect(res.body.results[0].status).toBe('applied');
    expect(res.body.results[1].status).toBe('rejected');
    expect(res.body.results[1].error.code).toBe('USER_INACTIVE');
  });

  it('#9 Two parallel pushes from same device are serialized cleanly without duplicates or skips', async () => {
    const cmdA = makeCmd(ctx, {
      seq: 2,
      type: 'order.create',
      occurredAt: new Date(2026, 5, 10, 14, 1, 0),
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'dine_in' },
    });
    const cmdB = makeCmd(ctx, {
      seq: 3,
      type: 'order.create',
      occurredAt: new Date(2026, 5, 10, 14, 2, 0),
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });

    const [rA, rB] = await Promise.all([push(ctx, [cmdA]), push(ctx, [cmdB])]);
    expect(rA.status).toBe(200);
    expect(rB.status).toBe(200);
    expect(rA.body.results[0].status).toBe('applied');
    expect(rB.body.results[0].status).toBe('applied');

    const allOrders = await ctx.db.select().from(orders);
    expect(allOrders).toHaveLength(2);
  });

  it('#10 Concurrent admin master updates during pull: next pull delivers both via version > cursor', async () => {
    const pull1Res = await ctx.app.request('/api/v1/sync/pull?cursor=0', {
      headers: { 'X-Device-Token': ctx.device1Token },
    });
    expect(pull1Res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pull1 = (await pull1Res.json()) as any;
    const cursor1 = pull1.nextCursor as number;
    expect(cursor1).toBeGreaterThanOrEqual(1);

    // Two concurrent admin master updates
    const v2 = await nextMasterVersion(ctx.db);
    await ctx.db
      .update(menuItems)
      .set({ price: 30_000, version: v2 })
      .where(eq(menuItems.id, ctx.menuKopiId));

    const v3 = await nextMasterVersion(ctx.db);
    await ctx.db
      .update(playTables)
      .set({ code: 'M01-VIP', version: v3 })
      .where(eq(playTables.id, ctx.table1Id));

    const pull2Res = await ctx.app.request(`/api/v1/sync/pull?cursor=${cursor1}`, {
      headers: { 'X-Device-Token': ctx.device1Token },
    });
    expect(pull2Res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pull2 = (await pull2Res.json()) as any;
    expect(pull2.changes.menuItems).toHaveLength(1);
    expect(pull2.changes.menuItems[0].price).toBe(30_000);
    expect(pull2.changes.playTables).toHaveLength(1);
    expect(pull2.changes.playTables[0].code).toBe('M01-VIP');
    expect(pull2.nextCursor).toBe(v3);
  });

  it('#11 Device clock jumped back 1 hour while offline: stored time clamped monotonic & sync.clock_anomaly logged', async () => {
    const order1 = randomUUID();
    const order2 = randomUUID();
    const t1 = new Date(2026, 5, 10, 14, 0, 0);
    const t2Backward = new Date(2026, 5, 10, 13, 0, 0);

    const res = await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'order.create',
        occurredAt: t1,
        payload: { orderId: order1, shiftId: ctx.shift1Id, type: 'takeaway' },
      }),
      makeCmd(ctx, {
        seq: 3,
        type: 'order.create',
        occurredAt: t2Backward,
        payload: { orderId: order2, shiftId: ctx.shift1Id, type: 'takeaway' },
      }),
    ]);

    expect(res.body.results[0].status).toBe('applied');
    expect(res.body.results[1].status).toBe('applied');

    const [o1] = await ctx.db.select().from(orders).where(eq(orders.id, order1));
    const [o2] = await ctx.db.select().from(orders).where(eq(orders.id, order2));
    expect(o2!.createdAt.getTime()).toBeGreaterThan(o1!.createdAt.getTime());

    const anomalyLogs = await ctx.db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.action, 'sync.clock_anomaly'));
    expect(anomalyLogs).toHaveLength(1);
  });

  it('#12 Rejected command retried from K9 (retryOf + new mutationId/seq) after rate plan fixed', async () => {
    const sessionId = randomUUID();
    const orderId = randomUUID();

    // Start table normally
    await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'table.start',
        occurredAt: new Date(2026, 5, 10, 12, 0, 0),
        payload: { sessionId, tableId: ctx.table1Id, orderId, shiftId: ctx.shift1Id },
      }),
    ]);

    // Soft-delete rate plan so table.end rejects with NO_RATE_FOR_TIME
    await ctx.db
      .update(ratePlans)
      .set({ deletedAt: new Date() })
      .where(eq(ratePlans.id, ctx.ratePlanWeekdayId));

    const failedMutId = randomUUID();
    const rFail = await push(ctx, [
      makeCmd(ctx, {
        mutationId: failedMutId,
        seq: 3,
        type: 'table.end',
        occurredAt: new Date(2026, 5, 10, 13, 0, 0),
        payload: { sessionId },
      }),
    ]);
    expect(rFail.body.results[0].status).toBe('rejected');
    expect(rFail.body.results[0].error.code).toBe('NO_RATE_FOR_TIME');

    // Admin restores rate plan
    await ctx.db
      .update(ratePlans)
      .set({ deletedAt: null })
      .where(eq(ratePlans.id, ctx.ratePlanWeekdayId));

    // K9 retries with new mutationId + seq + retryOf
    const retryMutId = randomUUID();
    const rRetry = await push(ctx, [
      makeCmd(ctx, {
        mutationId: retryMutId,
        seq: 4,
        type: 'table.end',
        retryOf: failedMutId,
        occurredAt: new Date(2026, 5, 10, 13, 0, 0),
        payload: { sessionId },
      }),
    ]);
    expect(rRetry.body.results[0].status).toBe('applied');
    expect(rRetry.body.results[0].result.amount).toBe(40_000);

    // Old mutation stays rejected, new mutation is applied with retryOf
    const [oldRow] = await ctx.db
      .select()
      .from(syncMutations)
      .where(eq(syncMutations.mutationId, failedMutId));
    const [newRow] = await ctx.db
      .select()
      .from(syncMutations)
      .where(eq(syncMutations.mutationId, retryMutId));
    expect(oldRow?.status).toBe('rejected');
    expect(newRow?.status).toBe('applied');
    expect(newRow?.retryOf).toBe(failedMutId);
  });

  it('#13 Forged or wrong-user actorProof is rejected with FORBIDDEN', async () => {
    const forgedCmd = makeCmd(ctx, {
      seq: 2,
      type: 'order.create',
      actorUserId: ctx.cashierId,
      proofKey: 'wrong-secret-key',
      occurredAt: new Date(2026, 5, 10, 14, 1, 0),
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });

    const res = await push(ctx, [forgedCmd]);
    expect(res.status).toBe(200);
    expect(res.body.results[0].status).toBe('rejected');
    expect(res.body.results[0].error.code).toBe('FORBIDDEN');
  });

  it('Public receipt endpoint returns order details without auth & revoking device blocks sync', async () => {
    const orderId = randomUUID();
    const receiptToken = 'rcpt_makassar_001_secure24';
    const createRes = await push(ctx, [
      makeCmd(ctx, {
        seq: 2,
        type: 'order.create',
        occurredAt: new Date(2026, 5, 10, 14, 1, 0),
        payload: {
          orderId,
          shiftId: ctx.shift1Id,
          type: 'dine_in',
          dineInTable: 'K-04',
          receiptToken,
          items: [{ id: randomUUID(), menuItemId: ctx.menuKopiId, qty: 2 }],
        },
      }),
    ]);
    const orderTotal = createRes.body.results[0].result.total as number;

    // F-29: Open (unpaid) order must not be exposed via public receipt endpoint
    const unpaidRes = await ctx.app.request(`/api/v1/public/receipts/${receiptToken}`);
    expect(unpaidRes.status).toBe(404);

    // Settle order -> public receipt now returns 200 without auth
    await push(ctx, [
      makeCmd(ctx, {
        seq: 3,
        type: 'order.pay',
        occurredAt: new Date(2026, 5, 10, 14, 2, 0),
        payload: {
          orderId,
          shiftId: ctx.shift1Id,
          payments: [{ id: randomUUID(), method: 'qris', amount: orderTotal }],
        },
      }),
    ]);

    const receiptRes = await ctx.app.request(`/api/v1/public/receipts/${receiptToken}`);
    expect(receiptRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const receiptBody = (await receiptRes.json()) as any;
    expect(receiptBody.receipt.orderId).toBe(orderId);
    expect(receiptBody.receipt.items).toHaveLength(1);
    expect(receiptBody.receipt.items[0].qty).toBe(2);

    // Demo login as owner -> register & revoke a device
    const demoRes = await ctx.app.request('/api/v1/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });
    expect(demoRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { token: ownerJwt } = (await demoRes.json()) as any;

    const regRes = await ctx.app.request('/api/v1/auth/devices', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJwt}`,
      },
      body: JSON.stringify({ name: 'POS Cadangan' }),
    });
    expect(regRes.status).toBe(201);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { device, deviceToken } = (await regRes.json()) as any;

    const revokeRes = await ctx.app.request(`/api/v1/auth/devices/${device.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJwt}`,
      },
    });
    expect(revokeRes.status).toBe(200);

    const pullRevoked = await ctx.app.request('/api/v1/sync/pull?cursor=0', {
      headers: { 'X-Device-Token': deviceToken },
    });
    expect(pullRevoked.status).toBe(401);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pullRevokedBody = (await pullRevoked.json()) as any;
    expect(pullRevokedBody.error.code).toBe('DEVICE_REVOKED');
  });
});
