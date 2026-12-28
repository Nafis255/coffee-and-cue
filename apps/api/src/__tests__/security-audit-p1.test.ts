import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from '@coffee-and-cue/db';
import {
  devices,
  menuItems,
  orderItems,
  orders,
  playTables,
  ratePlans,
  settings,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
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

async function setupP1SecurityFixture() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  // Wednesday 2026-06-10 14:00:00 local time
  const nowRef = { current: new Date(2026, 5, 10, 14, 0, 0) };
  const app = createApp({
    db,
    sessionSecret: 'p1-security-regression-secret-key-32-chars',
    demoMode: false,
    now: () => nowRef.current,
  });

  const managerId = randomUUID();
  const inactiveMgrId = randomUUID();
  const cashier1Id = randomUUID();
  const cashier2Id = randomUUID();
  const kitchenId = randomUUID();
  const managerKey = 'p1-mgr-key';
  const inactiveMgrKey = 'p1-inactive-mgr-key';
  const cashier1Key = 'p1-cashier1-key';
  const cashier2Key = 'p1-cashier2-key';
  const kitchenKey = 'p1-kitchen-key';

  await db.insert(users).values([
    {
      id: managerId,
      name: 'Manajer Aktif',
      role: 'manager',
      email: 'mgr@p1.local',
      passwordHash: hashSecretScrypt('MgrPass2026!'),
      pinProofSalt: 's-mgr',
      pinProofKey: managerKey,
      pinVerifier: hashSecretScrypt('2233', 's-mgr'),
      active: true,
    },
    {
      id: inactiveMgrId,
      name: 'Manajer Nonaktif',
      role: 'manager',
      email: 'oldmgr@p1.local',
      passwordHash: hashSecretScrypt('OldMgrPass2026!'),
      pinProofSalt: 's-oldmgr',
      pinProofKey: inactiveMgrKey,
      pinVerifier: hashSecretScrypt('2299', 's-oldmgr'),
      active: false,
      deactivatedAt: new Date(2026, 5, 8, 10, 0, 0),
    },
    {
      id: cashier1Id,
      name: 'Kasir Satu',
      role: 'cashier',
      pinProofSalt: 's-c1',
      pinProofKey: cashier1Key,
      pinVerifier: hashSecretScrypt('3344', 's-c1'),
      active: true,
    },
    {
      id: cashier2Id,
      name: 'Kasir Dua',
      role: 'cashier',
      pinProofSalt: 's-c2',
      pinProofKey: cashier2Key,
      pinVerifier: hashSecretScrypt('4455', 's-c2'),
      active: true,
    },
    {
      id: kitchenId,
      name: 'Staf Dapur',
      role: 'kitchen',
      pinProofSalt: 's-kit',
      pinProofKey: kitchenKey,
      pinVerifier: hashSecretScrypt('5566', 's-kit'),
      active: true,
    },
  ]);

  const device1Id = randomUUID();
  const device2Id = randomUUID();
  const device1Token = 'cc_p1_dev1';
  const device2Token = 'cc_p1_dev2';
  await db.insert(devices).values([
    { id: device1Id, name: 'POS 1', tokenHash: hashToken(device1Token), lastSeq: 0, createdBy: managerId },
    { id: device2Id, name: 'POS 2', tokenHash: hashToken(device2Token), lastSeq: 0, createdBy: managerId },
  ]);

  const menuId = randomUUID();
  await db.insert(menuItems).values({
    id: menuId,
    category: 'Kopi Signature',
    name: 'Es Kopi Susu',
    price: 30_000,
    taxCategory: 'fnb',
    active: true,
    version: 1,
  });

  const tableId = randomUUID();
  await db.insert(playTables).values({
    id: tableId,
    code: 'B1',
    type: 'regular',
    taxCategory: 'hiburan',
    active: true,
    version: 1,
  });

  await db.insert(ratePlans).values({
    id: randomUUID(),
    name: 'Weekday All Day',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 40_000,
    version: 1,
  });

  await db.insert(settings).values([
    { key: 'service_bps', value: 0, version: 1 },
    { key: 'tax_bps_fnb', value: 0, version: 1 },
    { key: 'tax_bps_hiburan', value: 0, version: 1 },
    { key: 'cashier_max_discount_bps', value: 1000, version: 1 }, // 10%
    { key: 'session_minimum_minutes', value: 60, version: 1 },
    { key: 'session_round_up_minutes', value: 15, version: 1 },
  ]);

  const shift1Id = randomUUID();
  const closedShiftId = randomUUID();
  await db.insert(shifts).values([
    {
      id: shift1Id,
      userId: cashier1Id,
      deviceId: device1Id,
      openedAt: new Date(2026, 5, 10, 10, 0, 0),
      openingCash: 200_000,
    },
    {
      id: closedShiftId,
      userId: cashier1Id,
      deviceId: device1Id,
      openedAt: new Date(2026, 5, 9, 10, 0, 0),
      closedAt: new Date(2026, 5, 9, 22, 0, 0),
      openingCash: 200_000,
      closingCash: 500_000,
    },
  ]);

  let seq1 = 0;
  const pushCmd = async (opts: {
    type: string;
    payload: Record<string, unknown>;
    actorId?: string;
    actorKey?: string;
    approverId?: string;
    approverKey?: string;
    deviceToken?: string;
    occurredAt?: Date;
    skewAtCreationMs?: number;
    tamperPayloadAfterSign?: Record<string, unknown>;
  }) => {
    seq1 += 1;
    const mutationId = randomUUID();
    const actorUserId = opts.actorId ?? cashier1Id;
    const actorProofKey = opts.actorKey ?? cashier1Key;
    const occurredAtIso = (opts.occurredAt ?? nowRef.current).toISOString();
    const actorProof = signActorProof(actorProofKey, {
      mutationId,
      seq: seq1,
      type: opts.type,
      actorUserId,
      occurredAt: occurredAtIso,
      payload: opts.payload,
    });
    const approverProof =
      opts.approverId && opts.approverKey
        ? signActorProof(opts.approverKey, {
            mutationId,
            seq: seq1,
            type: opts.type,
            actorUserId: opts.approverId,
            occurredAt: occurredAtIso,
            payload: opts.payload,
          })
        : undefined;

    const res = await app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': opts.deviceToken ?? device1Token,
        'X-Device-Time': nowRef.current.toISOString(),
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId,
            seq: seq1,
            type: opts.type,
            actorUserId,
            actorProof,
            ...(opts.approverId ? { approverUserId: opts.approverId } : {}),
            ...(approverProof ? { approverProof } : {}),
            occurredAt: occurredAtIso,
            ...(opts.skewAtCreationMs !== undefined ? { skewAtCreationMs: opts.skewAtCreationMs } : {}),
            payload: opts.tamperPayloadAfterSign ?? opts.payload,
          },
        ],
      }),
    });
    const json = (await res.json()) as {
      results: Array<{ status: string; result?: Record<string, unknown>; error?: { code: string } }>;
    };
    return json.results[0]!;
  };

  return {
    db,
    app,
    nowRef,
    managerId,
    inactiveMgrId,
    cashier1Id,
    cashier2Id,
    kitchenId,
    managerKey,
    inactiveMgrKey,
    cashier1Key,
    cashier2Key,
    kitchenKey,
    device1Token,
    device2Token,
    menuId,
    tableId,
    shift1Id,
    closedShiftId,
    pushCmd,
  };
}

describe('Security Audit Batch P1 Regressions (F-05, F-06, F-07, F-08, F-09, F-10, F-21)', () => {
  it('F-05 & F-07: enforces server-authoritative unitPrice and blocks inflate->discount->voidItem bypass', async () => {
    const ctx = await setupP1SecurityFixture();
    const orderId = randomUUID();
    const item1 = randomUUID();
    const item2 = randomUUID();

    // F-05: Client attempts unitPrice: 0 on Rp 30.000 menu item -> server enforces 30.000
    const createRes = await ctx.pushCmd({
      type: 'order.create',
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        type: 'dine_in',
        items: [
          { id: item1, menuItemId: ctx.menuId, qty: 1, unitPrice: 0 },
          { id: item2, menuItemId: ctx.menuId, qty: 9, unitPrice: 30_000 },
        ],
      },
    });
    expect(createRes.status).toBe('applied');
    const [oi1] = await ctx.db.select().from(orderItems).where(eq(orderItems.id, item1));
    expect(oi1?.unitPrice).toBe(30_000);

    // F-07: Subtotal is Rp 300.000; cashier applies 10% (Rp 30.000) without manager approval
    const discRes = await ctx.pushCmd({
      type: 'order.applyDiscount',
      payload: { orderId, discount: 30_000, reason: 'Promo' },
    });
    expect(discRes.status).toBe('applied');

    // Cashier attempts to void the 9 dummy items so Rp 30.000 becomes 100% discount -> rejected!
    const voidBypass = await ctx.pushCmd({
      type: 'order.voidItem',
      payload: { orderId, orderItemId: item2, reason: 'Batal' },
    });
    expect(voidBypass.status).toBe('rejected');
    expect(voidBypass.error?.code).toBe('DISCOUNT_NEEDS_APPROVAL');
  });

  it('F-06: rejects tampered payloads on signed commands and rejects deactivated manager approvers', async () => {
    const ctx = await setupP1SecurityFixture();
    const orderId = randomUUID();

    await ctx.pushCmd({
      type: 'order.create',
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        type: 'takeaway',
        items: [{ id: randomUUID(), menuItemId: ctx.menuId, qty: 2 }],
      },
    });

    // Tampering discount payload after HMAC signing must fail actorProof check
    const tampered = await ctx.pushCmd({
      type: 'order.applyDiscount',
      payload: { orderId, discount: 5_000, reason: 'Small' },
      tamperPayloadAfterSign: { orderId, discount: 60_000, reason: 'Tampered' },
    });
    expect(tampered.status).toBe('rejected');
    expect(tampered.error?.code).toBe('FORBIDDEN');

    // Deactivated manager approver must be rejected for >10% discount
    const inactiveApproval = await ctx.pushCmd({
      type: 'order.applyDiscount',
      payload: { orderId, discount: 30_000, reason: 'VIP' },
      approverId: ctx.inactiveMgrId,
      approverKey: ctx.inactiveMgrKey,
    });
    expect(inactiveApproval.status).toBe('rejected');
    expect(inactiveApproval.error?.code).toBe('FORBIDDEN');

    // Active manager approver with payload-bound HMAC succeeds
    const validApproval = await ctx.pushCmd({
      type: 'order.applyDiscount',
      payload: { orderId, discount: 30_000, reason: 'VIP' },
      approverId: ctx.managerId,
      approverKey: ctx.managerKey,
    });
    expect(validApproval.status).toBe('applied');
  });

  it('F-08: blocks future/ancient timestamps, Rp 0 billiard endedAt===startedAt bypass, and expired deactivation grace', async () => {
    const ctx = await setupP1SecurityFixture();

    // Future occurredAt (+2 hours) rejected
    const futureRes = await ctx.pushCmd({
      type: 'order.create',
      occurredAt: new Date(ctx.nowRef.current.getTime() + 2 * 60 * 60 * 1000),
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });
    expect(futureRes.status).toBe('rejected');
    expect(futureRes.error?.code).toBe('VALIDATION_FAILED');

    // Excessive skewAtCreationMs (+48h) rejected
    const skewRes = await ctx.pushCmd({
      type: 'order.create',
      skewAtCreationMs: 48 * 60 * 60 * 1000,
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });
    expect(skewRes.status).toBe('rejected');
    expect(skewRes.error?.code).toBe('VALIDATION_FAILED');

    // Rp 0 billiard bypass: start at 13:00, attempt table.end with occurredAt === 13:00 while serverNow is 14:00
    const sessionId = randomUUID();
    const orderId = randomUUID();
    const startT = new Date(2026, 5, 10, 13, 0, 0);
    const startRes = await ctx.pushCmd({
      type: 'table.start',
      occurredAt: startT,
      payload: { sessionId, tableId: ctx.tableId, orderId, shiftId: ctx.shift1Id },
    });
    expect(startRes.status).toBe('applied');

    const endRes = await ctx.pushCmd({
      type: 'table.end',
      occurredAt: startT, // same timestamp as start!
      payload: { sessionId },
    });
    expect(endRes.status).toBe('applied');
    expect(Number(endRes.result?.amount ?? 0)).toBeGreaterThanOrEqual(40_000);

    // Deactivated user > 24h after deactivatedAt cannot backdate before deactivatedAt
    const staleDeactivated = await ctx.pushCmd({
      type: 'order.create',
      actorId: ctx.inactiveMgrId,
      actorKey: ctx.inactiveMgrKey,
      occurredAt: new Date(2026, 5, 8, 9, 0, 0),
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });
    expect(staleDeactivated.status).toBe('rejected');
    expect(staleDeactivated.error?.code).toBe('USER_INACTIVE');
  });

  it('F-09: blocks zero-permission kitchen role from executing POS sync commands', async () => {
    const ctx = await setupP1SecurityFixture();
    const res = await ctx.pushCmd({
      type: 'order.create',
      actorId: ctx.kitchenId,
      actorKey: ctx.kitchenKey,
      payload: { orderId: randomUUID(), shiftId: ctx.shift1Id, type: 'takeaway' },
    });
    expect(res.status).toBe('rejected');
    expect(res.error?.code).toBe('FORBIDDEN');
  });

  it('F-10: enforces shift ownership on shift.close/shift.cashMovement and open-shift ownership on order.pay', async () => {
    const ctx = await setupP1SecurityFixture();

    // Cashier 2 cannot close Cashier 1's shift without manager approverProof
    const unapprovedClose = await ctx.pushCmd({
      type: 'shift.close',
      actorId: ctx.cashier2Id,
      actorKey: ctx.cashier2Key,
      payload: { shiftId: ctx.shift1Id, closingCash: 200_000 },
    });
    expect(unapprovedClose.status).toBe('rejected');
    expect(unapprovedClose.error?.code).toBe('FORBIDDEN');

    // Foreign device cannot mutate Device 1's shift
    const foreignDeviceMv = await ctx.pushCmd({
      type: 'shift.cashMovement',
      deviceToken: ctx.device2Token,
      payload: {
        shiftId: ctx.shift1Id,
        movementId: randomUUID(),
        action: 'add',
        movementType: 'out',
        amount: 50_000,
        reason: 'Beli es',
      },
    });
    expect(foreignDeviceMv.status).toBe('rejected');
    expect(foreignDeviceMv.error?.code).toBe('FORBIDDEN');

    // order.pay cannot attach payment to already-closed historical shift
    const orderId = randomUUID();
    await ctx.pushCmd({
      type: 'order.create',
      payload: {
        orderId,
        shiftId: ctx.shift1Id,
        type: 'takeaway',
        items: [{ id: randomUUID(), menuItemId: ctx.menuId, qty: 1 }],
      },
    });
    const closedShiftPay = await ctx.pushCmd({
      type: 'order.pay',
      payload: {
        orderId,
        shiftId: ctx.closedShiftId,
        payments: [{ id: randomUUID(), method: 'cash', amount: 30_000 }],
      },
    });
    expect(closedShiftPay.status).toBe('rejected');
    expect(closedShiftPay.error?.code).toBe('SHIFT_NOT_OPEN');

    // Cashier 2 WITH valid manager approverProof CAN close Cashier 1's shift
    const approvedClose = await ctx.pushCmd({
      type: 'shift.close',
      actorId: ctx.cashier2Id,
      actorKey: ctx.cashier2Key,
      approverId: ctx.managerId,
      approverKey: ctx.managerKey,
      payload: { shiftId: ctx.shift1Id, closingCash: 200_000 },
    });
    expect(approvedClose.status).toBe('applied');
  });

  it('F-21: requires manager approval to void open orders with active items/sessions and closes running sessions', async () => {
    const ctx = await setupP1SecurityFixture();
    const sessionId = randomUUID();
    const orderId = randomUUID();

    await ctx.pushCmd({
      type: 'table.start',
      occurredAt: new Date(2026, 5, 10, 13, 30, 0),
      payload: { sessionId, tableId: ctx.tableId, orderId, shiftId: ctx.shift1Id },
    });

    // Cashier attempting to void open order with running billiard session without manager proof -> rejected
    const unapprovedVoid = await ctx.pushCmd({
      type: 'order.void',
      payload: { orderId, reason: 'Salah meja' },
    });
    expect(unapprovedVoid.status).toBe('rejected');
    expect(unapprovedVoid.error?.code).toBe('FORBIDDEN');

    // With valid manager approverProof -> voided AND attached running billiard session is closed
    const approvedVoid = await ctx.pushCmd({
      type: 'order.void',
      approverId: ctx.managerId,
      approverKey: ctx.managerKey,
      payload: { orderId, reason: 'Salah meja' },
    });
    expect(approvedVoid.status).toBe('applied');

    const [ord] = await ctx.db.select().from(orders).where(eq(orders.id, orderId));
    expect(ord?.status).toBe('void');
    const [ses] = await ctx.db.select().from(tableSessions).where(eq(tableSessions.id, sessionId));
    expect(ses?.endedAt).not.toBeNull();
    expect(ses?.amount).toBe(0);
  });
});
