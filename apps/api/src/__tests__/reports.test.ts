import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  recipeLines,
  settings,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { calculateOrderTotals } from '@coffee-and-cue/shared';
import { createApp } from '../app.js';
import { hashToken, signActorProof } from '../crypto.js';
import { RealtimeEventBus, type RealtimeEvent } from '../realtime.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

interface M4Ctx {
  db: AppDb;
  app: ReturnType<typeof createApp>;
  events: RealtimeEvent[];
  ownerToken: string;
  cashierToken: string;
  ownerId: string;
  cashierId: string;
  shiftId: string;
  paidOrderId: string;
  lateNightOrderId: string;
  espressoMenuId: string;
  coffeeBeanId: string;
  table1Id: string;
}

const TAX_CFG = {
  serviceChargeBps: 500,
  taxRatesBps: {
    fnb: 1000,
    hiburan: 1000,
    hiburan_khusus: 4000,
  },
};

async function setupM4Fixture(): Promise<M4Ctx> {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  // Fixed clock: 2026-06-11 14:00:00 WITA (06:00:00Z)
  const now = new Date('2026-06-11T14:00:00+08:00');
  const realtimeBus = new RealtimeEventBus();
  const events: RealtimeEvent[] = [];
  realtimeBus.subscribe((e) => events.push(e));

  const app = createApp({
    db,
    sessionSecret: 'test-m4-secret',
    now: () => now,
    realtimeBus,
  });

  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const deviceId = randomUUID();
  const shiftId = randomUUID();
  const coffeeBeanId = randomUUID();
  const milkId = randomUUID();
  const espressoMenuId = randomUUID();
  const table1Id = randomUUID();
  const table2Id = randomUUID();

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner M4',
      role: 'owner',
      email: 'owner@m4.local',
      active: true,
      version: 1,
    },
    {
      id: cashierId,
      name: 'Kasir M4',
      role: 'cashier',
      email: 'kasir@m4.local',
      active: true,
      version: 1,
    },
  ]);

  await db.insert(devices).values({
    id: deviceId,
    name: 'POS Utama',
    tokenHash: hashToken('m4-dev-token'),
    lastSeq: 0,
    pendingCount: 0,
    createdBy: ownerId,
  });

  await db.insert(settings).values({
    key: 'business_hours',
    value: { open: '10:00', close: '02:00' },
  });

  await db.insert(ingredients).values([
    {
      id: coffeeBeanId,
      name: 'Biji Kopi Toraja',
      baseUnit: 'g',
      avgCostPer1000: 250000,
      minStock: 500,
    },
    {
      id: milkId,
      name: 'Susu Segar',
      baseUnit: 'ml',
      avgCostPer1000: 24000,
      minStock: 2000,
    },
  ]);

  // Initial stock: coffee bean = 1000g (OK), milk = 1000ml (low stock <= 2000)
  await db.insert(stockMovements).values([
    {
      id: randomUUID(),
      ingredientId: coffeeBeanId,
      userId: ownerId,
      type: 'purchase',
      qty: 1000,
      unitCostPer1000: 250000,
      createdAt: new Date('2026-06-09T10:00:00+08:00'),
    },
    {
      id: randomUUID(),
      ingredientId: milkId,
      userId: ownerId,
      type: 'purchase',
      qty: 1000,
      unitCostPer1000: 24000,
      createdAt: new Date('2026-06-09T10:00:00+08:00'),
    },
  ]);

  await db.insert(menuItems).values({
    id: espressoMenuId,
    category: 'Kopi Signature',
    name: 'Kopi Susu Gula Aren',
    price: 28000,
    taxCategory: 'fnb',
    active: true,
    version: 1,
  });

  await db.insert(recipeLines).values({
    id: randomUUID(),
    menuItemId: espressoMenuId,
    ingredientId: coffeeBeanId,
    qty: 20, // 20g per cup
  });

  await db.insert(playTables).values([
    {
      id: table1Id,
      code: 'M1',
      type: 'regular',
      taxCategory: 'hiburan',
      active: true,
      version: 1,
    },
    {
      id: table2Id,
      code: 'V1',
      type: 'vip',
      taxCategory: 'hiburan_khusus',
      active: true,
      version: 1,
    },
  ]);

  await db.insert(shifts).values({
    id: shiftId,
    userId: cashierId,
    deviceId,
    openedAt: new Date('2026-06-10T10:00:00+08:00'),
    closedAt: new Date('2026-06-11T02:00:00+08:00'),
    openingCash: 500000,
    closingCash: 560000,
    closeNote: 'Tutup shift normal',
  });

  // Order 1: Operational day 2026-06-10 (15:00 WITA), F&B (2x 28000 = 56000) + Table M1 (45000)
  const paidOrderId = randomUUID();
  const totals1 = calculateOrderTotals(
    [
      { id: 'i1', qty: 2, unitPrice: 28000, taxCategory: 'fnb', status: 'active' },
      { id: 't1', qty: 1, unitPrice: 45000, taxCategory: 'hiburan', status: 'active' },
    ],
    0,
    TAX_CFG
  );

  await db.insert(orders).values({
    id: paidOrderId,
    shiftId,
    deviceId,
    type: 'table_play',
    status: 'paid',
    subtotal: totals1.subtotal,
    discount: totals1.discount,
    service: totals1.service,
    tax: totals1.tax,
    total: totals1.total,
    taxBreakdown: totals1.taxBreakdown,
    receiptToken: 'rcpt-m4-1',
    createdAt: new Date('2026-06-10T15:00:00+08:00'),
    paidAt: new Date('2026-06-10T16:30:00+08:00'),
    version: 1,
  });

  await db.insert(orderItems).values({
    id: randomUUID(),
    orderId: paidOrderId,
    menuItemId: espressoMenuId,
    nameSnapshot: 'Kopi Susu Gula Aren',
    taxCategory: 'fnb',
    qty: 2,
    unitPrice: 28000,
    unitCost: 5000,
    status: 'active',
  });

  await db.insert(tableSessions).values({
    id: randomUUID(),
    tableId: table1Id,
    orderId: paidOrderId,
    taxCategory: 'hiburan',
    startedAt: new Date('2026-06-10T15:00:00+08:00'),
    endedAt: new Date('2026-06-10T16:00:00+08:00'),
    amount: 45000,
    rateBreakdown: [{ label: 'Siang', minutes: 60, amount: 45000 }],
  });

  await db.insert(payments).values([
    {
      id: randomUUID(),
      orderId: paidOrderId,
      shiftId,
      method: 'cash',
      amount: 60000,
      tendered: 100000,
      createdAt: new Date('2026-06-10T16:30:00+08:00'),
    },
    {
      id: randomUUID(),
      orderId: paidOrderId,
      shiftId,
      method: 'qris',
      amount: totals1.total - 60000,
      createdAt: new Date('2026-06-10T16:30:00+08:00'),
    },
  ]);

  // Stock deduction from Order 1 (-40g coffee beans)
  await db.insert(stockMovements).values({
    id: randomUUID(),
    ingredientId: coffeeBeanId,
    orderId: paidOrderId,
    userId: cashierId,
    type: 'sale',
    qty: -40,
    unitCostPer1000: 250000,
    createdAt: new Date('2026-06-10T16:30:00+08:00'),
  });

  // Order 2: Late night 2026-06-11 01:30 WITA -> belongs to operational day 2026-06-10!
  // Uses VIP table (hiburan_khusus) to verify multi-category PBJT
  const lateNightOrderId = randomUUID();
  const totals2 = calculateOrderTotals(
    [{ id: 't2', qty: 1, unitPrice: 100000, taxCategory: 'hiburan_khusus', status: 'active' }],
    0,
    TAX_CFG
  );

  await db.insert(orders).values({
    id: lateNightOrderId,
    shiftId,
    deviceId,
    type: 'table_play',
    status: 'paid',
    subtotal: totals2.subtotal,
    discount: totals2.discount,
    service: totals2.service,
    tax: totals2.tax,
    total: totals2.total,
    taxBreakdown: totals2.taxBreakdown,
    receiptToken: 'rcpt-m4-2',
    createdAt: new Date('2026-06-11T01:30:00+08:00'),
    paidAt: new Date('2026-06-11T02:30:00+08:00'),
    version: 1,
  });

  await db.insert(tableSessions).values({
    id: randomUUID(),
    tableId: table2Id,
    orderId: lateNightOrderId,
    taxCategory: 'hiburan_khusus',
    startedAt: new Date('2026-06-11T01:30:00+08:00'),
    endedAt: new Date('2026-06-11T02:30:00+08:00'),
    amount: 100000,
    rateBreakdown: [{ label: 'VIP Malam', minutes: 60, amount: 100000 }],
  });

  await db.insert(payments).values({
    id: randomUUID(),
    orderId: lateNightOrderId,
    shiftId,
    method: 'qris',
    amount: totals2.total,
    createdAt: new Date('2026-06-11T02:30:00+08:00'),
  });

  // Order 3: Operational day 2026-06-11 (10:00 WITA), 1x Kopi Susu
  const day2OrderId = randomUUID();
  const totals3 = calculateOrderTotals(
    [{ id: 'i3', qty: 1, unitPrice: 28000, taxCategory: 'fnb', status: 'active' }],
    0,
    TAX_CFG
  );

  await db.insert(orders).values({
    id: day2OrderId,
    shiftId,
    deviceId,
    type: 'takeaway',
    status: 'paid',
    subtotal: totals3.subtotal,
    discount: totals3.discount,
    service: totals3.service,
    tax: totals3.tax,
    total: totals3.total,
    taxBreakdown: totals3.taxBreakdown,
    receiptToken: 'rcpt-m4-3',
    createdAt: new Date('2026-06-11T10:00:00+08:00'),
    paidAt: new Date('2026-06-11T10:05:00+08:00'),
    version: 1,
  });

  await db.insert(orderItems).values({
    id: randomUUID(),
    orderId: day2OrderId,
    menuItemId: espressoMenuId,
    nameSnapshot: 'Kopi Susu Gula Aren',
    taxCategory: 'fnb',
    qty: 1,
    unitPrice: 28000,
    unitCost: 5000,
    status: 'active',
  });

  await db.insert(activityLogs).values([
    {
      id: randomUUID(),
      userId: ownerId,
      action: 'menu.update',
      entity: 'menu_item',
      entityId: espressoMenuId,
      payload: { price: 28000 },
      createdAt: new Date('2026-06-10T11:00:00+08:00'),
    },
    {
      id: randomUUID(),
      userId: cashierId,
      action: 'shift.open',
      entity: 'shift',
      entityId: shiftId,
      payload: { openingCash: 500000 },
      createdAt: new Date('2026-06-10T10:00:00+08:00'),
    },
  ]);

  const ownerLogin = await app.request('/api/v1/auth/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'owner' }),
  });
  const ownerToken = ((await ownerLogin.json()) as { token: string }).token;

  const cashierLogin = await app.request('/api/v1/auth/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'cashier' }),
  });
  const cashierToken = ((await cashierLogin.json()) as { token: string }).token;

  return {
    db,
    app,
    events,
    ownerToken,
    cashierToken,
    ownerId,
    cashierId,
    shiftId,
    paidOrderId,
    lateNightOrderId,
    espressoMenuId,
    coffeeBeanId,
    table1Id,
  };
}

describe('M4 Reports, Orders & Audit Log API', () => {
  let ctx: M4Ctx;

  beforeEach(async () => {
    ctx = await setupM4Fixture();
  });

  it('respects 06:00 WITA operational day boundary in summary & sales-trend + supports CSV export', async () => {
    // 2026-06-10 operational day includes Order 1 (15:00) AND Order 2 (2026-06-11 01:30 WITA)
    const res = await ctx.app.request('/api/v1/reports/summary?from=2026-06-10&to=2026-06-10', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      orderCount: number;
      fnbRevenue: number;
      tableRevenue: number;
      totalHpp: number;
      live: { totalTableCount: number; lowStockCount: number };
    };
    expect(body.orderCount).toBe(2);
    expect(body.fnbRevenue).toBe(56000);
    expect(body.tableRevenue).toBe(145000);
    expect(body.totalHpp).toBe(10000);
    expect(body.live.totalTableCount).toBe(2);
    expect(body.live.lowStockCount).toBe(1); // Susu Segar 1000 <= 2000

    // Sales trend across 3 days (2026-06-09..2026-06-11) zero-fills 06-09 and separates 06-10 vs 06-11
    const trendRes = await ctx.app.request(
      '/api/v1/reports/sales-trend?from=2026-06-09&to=2026-06-11&granularity=day',
      { headers: { Authorization: `Bearer ${ctx.ownerToken}` } }
    );
    expect(trendRes.status).toBe(200);
    const trend = (await trendRes.json()) as {
      series: Array<{ bucket: string; orderCount: number; fnbRevenue: number; tableRevenue: number }>;
    };
    expect(trend.series.map((s) => s.bucket)).toEqual(['2026-06-09', '2026-06-10', '2026-06-11']);
    expect(trend.series[0]?.orderCount).toBe(0);
    expect(trend.series[1]?.orderCount).toBe(2);
    expect(trend.series[2]?.orderCount).toBe(1);
    expect(trend.series[2]?.fnbRevenue).toBe(28000);

    // CSV export
    const csvRes = await ctx.app.request(
      '/api/v1/reports/summary?from=2026-06-10&to=2026-06-10&format=csv',
      { headers: { Authorization: `Bearer ${ctx.ownerToken}` } }
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Omzet (Rp)');
  });

  it('computes menu performance, table occupancy + heatmap, shift reconciliation & monthly PBJT tax (RPT-08)', async () => {
    const menuRes = await ctx.app.request('/api/v1/reports/menu?from=2026-06-10&to=2026-06-11', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(menuRes.status).toBe(200);
    const menuBody = (await menuRes.json()) as {
      items: Array<{ name: string; qty: number; revenue: number; hpp: number; profit: number }>;
    };
    expect(menuBody.items).toHaveLength(1);
    expect(menuBody.items[0]?.qty).toBe(3);
    expect(menuBody.items[0]?.revenue).toBe(84000);
    expect(menuBody.items[0]?.hpp).toBe(15000);
    expect(menuBody.items[0]?.profit).toBe(69000);

    const tablesRes = await ctx.app.request('/api/v1/reports/tables?from=2026-06-10&to=2026-06-10', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(tablesRes.status).toBe(200);
    const tablesBody = (await tablesRes.json()) as {
      tables: Array<{ code: string; sessionCount: number; totalMinutes: number; revenue: number }>;
      heatmap: Array<{ dayOfWeek: number; hour: number; occupiedMinutes: number }>;
    };
    expect(tablesBody.tables.find((t) => t.code === 'M1')?.totalMinutes).toBe(60);
    expect(tablesBody.tables.find((t) => t.code === 'V1')?.revenue).toBe(100000);
    expect(tablesBody.heatmap.length).toBeGreaterThanOrEqual(2);

    const shiftRes = await ctx.app.request(`/api/v1/reports/shifts/${ctx.shiftId}`, {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(shiftRes.status).toBe(200);
    const shiftBody = (await shiftRes.json()) as {
      cashSales: number;
      expectedCash: number;
      actualCash: number;
      cashVariance: number;
      paymentsByMethod: Array<{ method: string; amount: number }>;
    };
    expect(shiftBody.cashSales).toBe(60000);
    expect(shiftBody.expectedCash).toBe(560000);
    expect(shiftBody.actualCash).toBe(560000);
    expect(shiftBody.cashVariance).toBe(0);
    expect(shiftBody.paymentsByMethod.some((p) => p.method === 'qris')).toBe(true);

    const taxRes = await ctx.app.request('/api/v1/reports/monthly-tax?year=2026', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(taxRes.status).toBe(200);
    const taxBody = (await taxRes.json()) as {
      months: Array<{
        month: number;
        pbjtFnb: number;
        pbjtHiburan: number;
        pbjtHiburanKhusus: number;
        totalTax: number;
      }>;
      annualTotals: { totalTax: number };
    };
    const june = taxBody.months[5]!;
    expect(june.month).toBe(6);
    expect(june.pbjtFnb).toBeGreaterThan(0);
    expect(june.pbjtHiburan).toBeGreaterThan(0);
    expect(june.pbjtHiburanKhusus).toBeGreaterThan(0);
    expect(june.totalTax).toBe(june.pbjtFnb + june.pbjtHiburan + june.pbjtHiburanKhusus);
    expect(taxBody.annualTotals.totalTax).toBe(june.totalTax);
  });

  it('voids a paid order with reason, restores recipe stock, writes audit log, and blocks cashier RBAC', async () => {
    // Cashier cannot access reports or void
    const forbidRes = await ctx.app.request('/api/v1/reports/summary', {
      headers: { Authorization: `Bearer ${ctx.cashierToken}` },
    });
    expect(forbidRes.status).toBe(403);

    // Missing reason -> 400 REASON_REQUIRED
    const noReasonRes = await ctx.app.request(`/api/v1/orders/${ctx.paidOrderId}/void`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: '   ' }),
    });
    expect(noReasonRes.status).toBe(400);
    expect(((await noReasonRes.json()) as { error: { code: string } }).error.code).toBe(
      'REASON_REQUIRED'
    );

    // Valid void by owner
    const voidRes = await ctx.app.request(`/api/v1/orders/${ctx.paidOrderId}/void`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Salah input item oleh kasir' }),
    });
    expect(voidRes.status).toBe(200);
    const voidBody = (await voidRes.json()) as {
      order: { status: string; stockRestored: boolean };
    };
    expect(voidBody.order.status).toBe('void');
    expect(voidBody.order.stockRestored).toBe(true);
    expect(ctx.events.some((e) => e.type === 'order.updated')).toBe(true);

    // Stock movement void_return (+40g coffee bean) was inserted
    const movements = await ctx.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.ingredientId, ctx.coffeeBeanId));
    const totalBeanStock = movements.reduce((s, m) => s + m.qty, 0);
    expect(totalBeanStock).toBe(1000); // 1000 - 40 + 40

    // Double void rejected with 422 INVALID_TRANSITION
    const dupRes = await ctx.app.request(`/api/v1/orders/${ctx.paidOrderId}/void`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Duplikat' }),
    });
    expect(dupRes.status).toBe(422);

    // Activity logs show order.void newest-first and support action filter
    const logRes = await ctx.app.request('/api/v1/activity-logs?action=order.void', {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(logRes.status).toBe(200);
    const logBody = (await logRes.json()) as {
      logs: Array<{ action: string; entityId: string; userName: string }>;
    };
    expect(logBody.logs).toHaveLength(1);
    expect(logBody.logs[0]?.entityId).toBe(ctx.paidOrderId);
    expect(logBody.logs[0]?.userName).toBe('Owner M4');
  });

  it('Batch 2: supports new staff PIN auth, PIN reset salt rotation, and synced shift cash movements & handover in A9 shift report', async () => {
    // 1. Register a POS device
    const regDevRes = await ctx.app.request('/api/v1/auth/devices', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Tablet Kasir Batch 2' }),
    });
    expect(regDevRes.status).toBe(201);
    const { deviceToken } = (await regDevRes.json()) as { deviceToken: string };

    // 2. Create a brand-new cashier via A12 endpoint with 6-digit PIN
    const createStaffRes = await ctx.app.request('/api/v1/users', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Dina Barista', role: 'cashier', pin: '654321' }),
    });
    expect(createStaffRes.status).toBe(201);
    const { user: newStaff } = (await createStaffRes.json()) as { user: { id: string } };

    // 3. New staff logs in via /api/v1/auth/pin and receives pinProofKey + pinProofSalt
    const pinLogin1 = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': deviceToken },
      body: JSON.stringify({ userId: newStaff.id, pin: '654321' }),
    });
    expect(pinLogin1.status).toBe(200);
    const pinData1 = (await pinLogin1.json()) as {
      user: { id: string; pinProofKey: string; pinProofSalt: string };
    };
    expect(pinData1.user.pinProofKey).toBeTruthy();
    expect(pinData1.user.pinProofSalt).toBeTruthy();

    // 4. Owner resets PIN -> salt rotates, old PIN rejected, new PIN accepted
    const resetRes = await ctx.app.request(`/api/v1/users/${newStaff.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin: '987654' }),
    });
    expect(resetRes.status).toBe(200);

    const oldPinRes = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': deviceToken },
      body: JSON.stringify({ userId: newStaff.id, pin: '654321' }),
    });
    expect(oldPinRes.status).toBe(401);

    const newPinRes = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': deviceToken },
      body: JSON.stringify({ userId: newStaff.id, pin: '987654' }),
    });
    expect(newPinRes.status).toBe(200);
    const pinData2 = (await newPinRes.json()) as {
      user: { id: string; pinProofKey: string; pinProofSalt: string };
    };
    expect(pinData2.user.pinProofSalt).not.toBe(pinData1.user.pinProofSalt);

    // 5. Sync shift.open -> shift.cashMovement (add in, add out, add+delete out) -> shift.close with handover
    const newShiftId = randomUUID();
    const mvInId = randomUUID();
    const mvOutId = randomUUID();
    const mvDelId = randomUUID();
    const proofKey = pinData2.user.pinProofKey;
    const occurredAt = '2026-06-11T04:00:00.000Z';

    const makeCmd = (seq: number, type: string, payload: Record<string, unknown>) => {
      const mutationId = randomUUID();
      return {
        mutationId,
        seq,
        type,
        actorUserId: newStaff.id,
        actorProof: signActorProof(proofKey, {
          mutationId,
          seq,
          type,
          actorUserId: newStaff.id,
          occurredAt,
          payload,
        }),
        occurredAt,
        payload,
      };
    };

    const pushRes = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          makeCmd(1, 'shift.open', { shiftId: newShiftId, openingCash: 200000 }),
          makeCmd(2, 'shift.cashMovement', {
            action: 'add',
            movementId: mvInId,
            shiftId: newShiftId,
            movementType: 'in',
            amount: 100000,
            reason: 'Tambah uang receh kembalian',
          }),
          makeCmd(3, 'shift.cashMovement', {
            action: 'add',
            movementId: mvOutId,
            shiftId: newShiftId,
            movementType: 'out',
            amount: 35000,
            reason: 'Beli es batu kristal',
          }),
          makeCmd(4, 'shift.cashMovement', {
            action: 'add',
            movementId: mvDelId,
            shiftId: newShiftId,
            movementType: 'out',
            amount: 15000,
            reason: 'Salah ketik',
          }),
          makeCmd(5, 'shift.cashMovement', {
            action: 'delete',
            movementId: mvDelId,
            shiftId: newShiftId,
          }),
          makeCmd(6, 'shift.close', {
            shiftId: newShiftId,
            closingCash: 265000,
            leftInDrawer: 100000,
            cashDrop: 165000,
            closeNote: 'Setor Brankas: Rp 165.000 | Ditinggal di Laci: Rp 100.000',
          }),
        ],
      }),
    });
    expect(pushRes.status).toBe(200);
    const pushBody = (await pushRes.json()) as {
      results: Array<{ status: string; error?: { code: string; message: string } }>;
    };
    expect(pushBody.results.every((r) => r.status === 'applied')).toBe(true);

    // 6. Verify A9 shift report computes expectedCash = openingCash + cashSales + cashIn - cashOut
    const shiftReportRes = await ctx.app.request(`/api/v1/reports/shifts/${newShiftId}`, {
      headers: { Authorization: `Bearer ${ctx.ownerToken}` },
    });
    expect(shiftReportRes.status).toBe(200);
    const shiftReport = (await shiftReportRes.json()) as {
      shift: { leftInDrawer: number | null; cashDrop: number | null; cashierName: string };
      cashInTotal: number;
      cashOutTotal: number;
      expectedCash: number;
      actualCash: number | null;
      cashVariance: number | null;
      cashMovements: Array<{ id: string; type: string; amount: number; reason: string }>;
    };
    expect(shiftReport.shift.cashierName).toBe('Dina Barista');
    expect(shiftReport.shift.leftInDrawer).toBe(100000);
    expect(shiftReport.shift.cashDrop).toBe(165000);
    expect(shiftReport.cashInTotal).toBe(100000);
    expect(shiftReport.cashOutTotal).toBe(35000);
    expect(shiftReport.expectedCash).toBe(265000);
    expect(shiftReport.actualCash).toBe(265000);
    expect(shiftReport.cashVariance).toBe(0);
    expect(shiftReport.cashMovements).toHaveLength(2);
  });
});
