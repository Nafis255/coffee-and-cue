import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  createPgliteMigrationExecutor,
  devices,
  ingredients,
  menuItems,
  orders,
  playTables,
  ratePlans,
  runVersionedMigrations,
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
import { generateReceiptToken, hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

async function loginAsOwner(app: ReturnType<typeof createApp>, email: string, password: string): Promise<string> {
  const res = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get('set-cookie') ?? '';
  const match = cookie.match(/cc_session=([^;]+)/);
  expect(match?.[1]).toBeTruthy();
  return `cc_session=${match![1]}`;
}

describe('Comprehensive Audit Batch 1 (Critical Integrity & Parity Fixes)', () => {
  it('preserves closed shift cash when voided later, handles same-shift void cleanly, and deducts cross-shift cash refund', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const cashierProofKey = 'b1-cashier-key';
      const ownerProofKey = 'b1-owner-key';
      const deviceId = randomUUID();
      const deviceToken = 'cc_b1_dev_shift_01';
      const menuId = randomUUID();

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner B1',
          role: 'owner',
          email: 'owner@b1.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          pinVerifier: hashSecretScrypt('1111'),
          pinProofKey: ownerProofKey,
          pinProofSalt: 'b1-owner-salt',
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir B1',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('2222'),
          pinProofKey: cashierProofKey,
          pinProofSalt: 'b1-cashier-salt',
          active: true,
        },
      ]);
      await db.insert(devices).values({
        id: deviceId,
        name: 'POS B1',
        tokenHash: hashToken(deviceToken),
        lastSeq: 0,
        createdBy: ownerId,
      });
      await db.insert(menuItems).values({
        id: menuId,
        category: 'Kopi Signature',
        name: 'Kopi Uji',
        price: 50_000,
        taxCategory: 'fnb',
        active: true,
        version: 1,
      });

      let now = new Date('2026-12-30T04:00:00.000Z'); // 12:00 WITA
      const app = createApp({ db, demoMode: false, now: () => now });
      const ownerCookie = await loginAsOwner(app, 'owner@b1.local', 'OwnerPass2026!');

      let seq = 0;
      const push = async (
        type: string,
        payload: Record<string, unknown>,
        opts?: { actorId?: string; actorKey?: string; approverId?: string; approverKey?: string }
      ) => {
        seq += 1;
        const mutationId = randomUUID();
        const occurredAt = now.toISOString();
        const actorUserId = opts?.actorId ?? cashierId;
        const actorKey = opts?.actorKey ?? cashierProofKey;
        const actorProof = signActorProof(actorKey, {
          mutationId,
          seq,
          type,
          actorUserId,
          occurredAt,
          payload,
        });
        const approverProof =
          opts?.approverId && opts?.approverKey
            ? signActorProof(opts.approverKey, {
                mutationId,
                seq,
                type,
                actorUserId: opts.approverId,
                occurredAt,
                payload,
              })
            : undefined;
        const res = await app.request('/api/v1/sync/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Token': deviceToken,
            'X-Device-Time': occurredAt,
          },
          body: JSON.stringify({
            commands: [
              {
                mutationId,
                seq,
                type,
                actorUserId,
                actorProof,
                ...(opts?.approverId ? { approverUserId: opts.approverId, approverProof } : {}),
                occurredAt,
                payload,
              },
            ],
          }),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { results: Array<{ status: string; error?: unknown }> };
        expect(body.results[0]?.status, JSON.stringify(body.results[0])).toBe('applied');
      };

      // Open Shift 1 with Rp 200.000
      const shift1Id = randomUUID();
      await push('shift.open', { shiftId: shift1Id, openingCash: 200_000 });

      // Order 1: paid cash Rp 57.750 (50k + 5% service + 10% PBJT), then voided in SAME shift
      const ord1Id = randomUUID();
      await push('order.create', {
        orderId: ord1Id,
        shiftId: shift1Id,
        type: 'takeaway',
        receiptToken: generateReceiptToken(),
        items: [{ id: randomUUID(), menuItemId: menuId, qty: 1, unitPrice: 50_000 }],
      });
      await push('order.pay', {
        orderId: ord1Id,
        shiftId: shift1Id,
        payments: [{ id: randomUUID(), method: 'cash', amount: 57_750, tendered: 60_000 }],
      });
      await push(
        'order.void',
        { orderId: ord1Id, reason: 'Salah pesanan same-shift' },
        { approverId: ownerId, approverKey: ownerProofKey }
      );

      // Order 2: paid cash Rp 57.750 in Shift 1 (stays paid when Shift 1 closes)
      const ord2Id = randomUUID();
      await push('order.create', {
        orderId: ord2Id,
        shiftId: shift1Id,
        type: 'takeaway',
        receiptToken: generateReceiptToken(),
        items: [{ id: randomUUID(), menuItemId: menuId, qty: 1, unitPrice: 50_000 }],
      });
      await push('order.pay', {
        orderId: ord2Id,
        shiftId: shift1Id,
        payments: [{ id: randomUUID(), method: 'cash', amount: 57_750, tendered: 60_000 }],
      });

      // Close Shift 1 with exact cash: 200_000 + 57_750 = 257_750
      now = new Date('2026-12-30T06:00:00.000Z');
      await push('shift.close', { shiftId: shift1Id, closingCash: 257_750 });

      // Open Shift 2 with Rp 100.000, then void Order 2 during Shift 2!
      now = new Date('2026-12-30T07:00:00.000Z');
      const shift2Id = randomUUID();
      await push('shift.open', { shiftId: shift2Id, openingCash: 100_000 });
      now = new Date('2026-12-30T07:10:00.000Z');
      await push(
        'order.void',
        { orderId: ord2Id, reason: 'Refund lintas shift' },
        { approverId: ownerId, approverKey: ownerProofKey }
      );

      // Check Shift 1 report: Order 1 net 0, Order 2 STILL counted in Shift 1 because voided AFTER Shift 1 closed!
      const s1Res = await app.request(`/api/v1/reports/shifts/${shift1Id}`, {
        headers: { Cookie: ownerCookie },
      });
      expect(s1Res.status).toBe(200);
      const s1 = (await s1Res.json()) as {
        cashSales: number;
        cashVoidRefunds: number;
        expectedCash: number;
        cashVariance: number;
      };
      expect(s1.cashSales).toBe(57_750);
      expect(s1.cashVoidRefunds).toBe(0);
      expect(s1.expectedCash).toBe(257_750);
      expect(s1.cashVariance).toBe(0);

      // Check Shift 2 report: Cross-shift cash refund of Rp 57.750 subtracted from Shift 2 expected cash!
      const s2Res = await app.request(`/api/v1/reports/shifts/${shift2Id}`, {
        headers: { Cookie: ownerCookie },
      });
      expect(s2Res.status).toBe(200);
      const s2 = (await s2Res.json()) as {
        cashSales: number;
        cashVoidRefunds: number;
        expectedCash: number;
      };
      expect(s2.cashSales).toBe(0);
      expect(s2.cashVoidRefunds).toBe(57_750);
      expect(s2.expectedCash).toBe(100_000 - 57_750);
    } finally {
      await client.close();
    }
  });

  it('persists PATCH /ingredients avgCostPer1000, supports batch purchases, bulk settings diff, REST end transferred prepaid extension, and sync pull sessions', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const managerId = randomUUID();
      const managerOldKey = 'b1-mgr-old-key';
      const managerNewKey = 'b1-mgr-new-key';
      const cashierKey = 'b1-cashier-key-2';
      const deviceId = randomUUID();
      const deviceToken = 'cc_b1_dev_02';
      const ing1Id = randomUUID();
      const ing2Id = randomUUID();
      const t1Id = randomUUID();
      const t2Id = randomUUID();
      const rpId = randomUUID();

      const now = new Date('2026-12-30T05:00:00.000Z'); // 13:00 WITA
      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner B1',
          role: 'owner',
          email: 'owner2@b1.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir B1',
          role: 'cashier',
          pinProofKey: cashierKey,
          pinProofSalt: 's1',
          active: true,
        },
        {
          id: managerId,
          name: 'Ex Manager',
          role: 'manager',
          email: 'exmgr@b1.local',
          pinProofKey: managerNewKey,
          previousPinProofKey: managerOldKey,
          pinProofSalt: 's2',
          active: false,
          deactivatedAt: new Date(now.getTime() - 60 * 60 * 1000), // 1h ago
        },
      ]);
      await db.insert(devices).values({
        id: deviceId,
        name: 'POS B1-2',
        tokenHash: hashToken(deviceToken),
        lastSeq: 0,
        createdBy: ownerId,
      });
      await db.insert(ingredients).values([
        { id: ing1Id, name: 'Gelas Cup', baseUnit: 'pcs', avgCostPer1000: 1_000_000, minStock: 50 },
        { id: ing2Id, name: 'Susu UHT', baseUnit: 'ml', avgCostPer1000: 20_000, minStock: 1000 },
      ]);
      await db.insert(playTables).values([
        { id: t1Id, code: 'B1', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
        { id: t2Id, code: 'B2', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
      ]);
      await db.insert(ratePlans).values({
        id: rpId,
        name: 'Regular All Day',
        tableType: 'regular',
        dayType: 'all',
        startTime: '10:00',
        endTime: '02:00',
        pricePerHour: 45_000,
        version: 1,
      });

      const app = createApp({ db, demoMode: false, now: () => now });
      const ownerCookie = await loginAsOwner(app, 'owner2@b1.local', 'OwnerPass2026!');

      // 1. PATCH /ingredients/:id now persists avgCostPer1000
      const patchIngRes = await app.request(`/api/v1/ingredients/${ing1Id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ avgCostPer1000: 1_250_000 }),
      });
      expect(patchIngRes.status).toBe(200);
      const [ing1Row] = await db.select().from(ingredients).where(eq(ingredients.id, ing1Id));
      expect(ing1Row?.avgCostPer1000).toBe(1_250_000);

      // 2. POST /stock/purchases/batch records multi-item invoice atomically
      const batchRes = await app.request('/api/v1/stock/purchases/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          note: 'Nota #INV-99',
          items: [
            { ingredientId: ing1Id, qty: 100, totalCost: 150_000 },
            { ingredientId: ing2Id, qty: 2000, totalCost: 44_000 },
          ],
        }),
      });
      expect(batchRes.status).toBe(201);
      const batchBody = (await batchRes.json()) as { items: unknown[]; totalInvoiceCost: number };
      expect(batchBody.items).toHaveLength(2);
      expect(batchBody.totalInvoiceCost).toBe(194_000);

      // 3. PUT /settings/bulk skips unchanged entries & validates bad open_time
      const badBulk = await app.request('/api/v1/settings/bulk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ entries: [{ key: 'open_time', value: 'bad-time' }] }),
      });
      expect(badBulk.status).toBe(400);

      await db.insert(settings).values({ key: 'open_time', value: '10:00' as unknown as Record<string, unknown>, version: 1 });
      const bulk1 = await app.request('/api/v1/settings/bulk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          entries: [
            { key: 'open_time', value: '10:00' }, // unchanged
            { key: 'outlet_phone', value: '+62 811-4402-880' }, // changed
            { key: 'qris_image_url', value: null }, // empty optional -> no NOT NULL crash & skipped
            { key: 'qris_emv_payload', value: null }, // empty optional -> no NOT NULL crash & skipped
          ],
        }),
      });
      expect(bulk1.status).toBe(200);
      const bulk1Data = (await bulk1.json()) as { updatedCount: number; updatedKeys: string[] };
      expect(bulk1Data.updatedCount).toBe(1);
      expect(bulk1Data.updatedKeys).toEqual(['outlet_phone']);

      // Re-saving same values + clearing outlet_phone works cleanly without NOT NULL errors
      const bulk2 = await app.request('/api/v1/settings/bulk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          entries: [
            { key: 'open_time', value: '10:00' },
            { key: 'outlet_phone', value: '+62 811-4402-880' },
            { key: 'qris_image_url', value: null },
            { key: 'qris_emv_payload', value: null },
          ],
        }),
      });
      expect(bulk2.status).toBe(200);
      const bulk2Data = (await bulk2.json()) as { updatedCount: number };
      expect(bulk2Data.updatedCount).toBe(0);

      // 4. REST POST /tables/:id/end preserves extended transferred_prepaid charge
      const shiftId = randomUUID();
      const ordId = randomUUID();
      const fromSessId = randomUUID();
      const toSessId = randomUUID();
      await db.insert(shifts).values({
        id: shiftId,
        userId: cashierId,
        deviceId,
        openedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
        openingCash: 0,
      });
      await db.insert(orders).values({
        id: ordId,
        shiftId,
        deviceId,
        type: 'table_play',
        status: 'open',
        subtotal: 90_000,
        discount: 0,
        service: 4_500,
        tax: 9_450,
        total: 103_950,
        taxBreakdown: [],
        receiptToken: generateReceiptToken(),
        createdAt: new Date(now.getTime() - 90 * 60 * 1000),
      });
      await db.insert(tableSessions).values([
        {
          id: fromSessId,
          tableId: t1Id,
          orderId: ordId,
          taxCategory: 'hiburan',
          startedAt: new Date(now.getTime() - 90 * 60 * 1000),
          endedAt: new Date(now.getTime() - 60 * 60 * 1000),
          plannedMinutes: 60,
          amount: 45_000,
          rateBreakdown: [{ planName: 'Regular All Day', minutes: 60, amount: 45_000 }],
        },
        {
          id: toSessId,
          tableId: t2Id,
          orderId: ordId,
          taxCategory: 'hiburan',
          startedAt: new Date(now.getTime() - 60 * 60 * 1000),
          endedAt: null,
          plannedMinutes: 90,
          amount: 45_000, // Extended after transfer!
          rateBreakdown: [
            { note: 'transferred_prepaid', fromSessionId: fromSessId },
            { planName: 'Regular All Day', minutes: 60, amount: 45_000 },
          ],
        },
      ]);

      const endRes = await app.request(`/api/v1/tables/${t2Id}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({}),
      });
      expect(endRes.status).toBe(200);
      const endBody = (await endRes.json()) as { amount: number };
      expect(endBody.amount).toBe(45_000);

      // 5. /sync/pull includes ended sessions inside openOrders[].sessions
      const pullRes = await app.request('/api/v1/sync/pull?cursor=0', {
        headers: { 'X-Device-Token': deviceToken },
      });
      expect(pullRes.status).toBe(200);
      const pullBody = (await pullRes.json()) as {
        openOrders: Array<{ id: string; sessions: Array<{ id: string; endedAt: string | null }> }>;
      };
      const pulledOrd = pullBody.openOrders.find((o) => o.id === ordId);
      expect(pulledOrd?.sessions).toHaveLength(2);
      expect(pulledOrd?.sessions.every((s) => s.endedAt !== null)).toBe(true);

      // 6. verifySyncApprover accepts previousPinProofKey during 24h deactivation grace
      const preDeactTime = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
      const mutId = randomUUID();
      const voidPayload = { orderId: ordId, reason: 'Disetujui sebelum nonaktif' };
      const actorProof = signActorProof(cashierKey, {
        mutationId: mutId,
        seq: 1,
        type: 'order.void',
        actorUserId: cashierId,
        occurredAt: preDeactTime,
        payload: voidPayload,
      });
      const approverProof = signActorProof(managerOldKey, {
        mutationId: mutId,
        seq: 1,
        type: 'order.void',
        actorUserId: managerId,
        occurredAt: preDeactTime,
        payload: voidPayload,
      });
      const pushRes = await app.request('/api/v1/sync/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Token': deviceToken,
          'X-Device-Time': now.toISOString(),
        },
        body: JSON.stringify({
          commands: [
            {
              mutationId: mutId,
              seq: 1,
              type: 'order.void',
              actorUserId: cashierId,
              actorProof,
              approverUserId: managerId,
              approverProof,
              occurredAt: preDeactTime,
              payload: voidPayload,
            },
          ],
        }),
      });
      expect(pushRes.status).toBe(200);
      const pushBody = (await pushRes.json()) as { results: Array<{ status: string }> };
      expect(pushBody.results[0]?.status).toBe('applied');

      // 7. Activity log grouped filters (`discount`, `stock.`) match actual events
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: ownerId,
        action: 'order.discount_approved',
        entity: 'order',
        entityId: ordId,
        payload: { discount: 15_000 },
        createdAt: now,
      });
      const discLogsRes = await app.request('/api/v1/activity-logs?action=discount', {
        headers: { Cookie: ownerCookie },
      });
      expect(discLogsRes.status).toBe(200);
      const discLogs = (await discLogsRes.json()) as { logs: Array<{ action: string }> };
      expect(discLogs.logs.some((l) => l.action === 'order.discount_approved')).toBe(true);

      const stockLogsRes = await app.request('/api/v1/activity-logs?action=stock.', {
        headers: { Cookie: ownerCookie },
      });
      expect(stockLogsRes.status).toBe(200);
      const stockLogs = (await stockLogsRes.json()) as { logs: Array<{ action: string }> };
      expect(stockLogs.logs.some((l) => l.action === 'ingredient.update')).toBe(true);
      expect(stockLogs.logs.some((l) => l.action === 'stock.purchase')).toBe(true);
    } finally {
      await client.close();
    }
  });
});
