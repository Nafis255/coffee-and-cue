import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  createPgliteMigrationExecutor,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  playTables,
  recipeLines,
  runVersionedMigrations,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { formatOrderCode, formatRp } from '@coffee-and-cue/shared';
import { createApp } from '../app.js';
import { generateReceiptToken, hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
import { RealtimeEventBus } from '../realtime.js';
import { handleSyncPull, handleSyncPush, type AppDb } from '../sync-engine.js';

async function loginAsOwner(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string
): Promise<string> {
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

describe('Comprehensive Audit Batch 3 (SSE, Table Report Parity, Stock Status Pull, Cost Alignment & Canonical Formatters)', () => {
  it('formats Rp and canonical orderCode consistently across shared, API orders, and POS', () => {
    expect(formatRp(28000)).toBe('Rp 28.000');
    expect(formatRp(-5000)).toBe('-Rp 5.000');
    expect(formatOrderCode('00000008-0000-4000-8000-0000000012ab')).toBe('0012AB');
    expect(formatOrderCode('a1b2c3d4-e5f6-4789-8012-abcdef123456')).toBe('A1B2C3D4');
  });

  it('emits SSE on recipe update & table delete, preserves archived tables without cross-day double counting, exposes menuStockStatus, and aligns order_items.unitCost at payment', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const deviceId = randomUUID();
      const shiftId = randomUUID();
      const activeTableId = randomUUID();
      const archivedTableId = randomUUID();
      const deleteTableId = randomUUID();
      const ingOutId = randomUUID();
      const ingLowId = randomUUID();
      const ingOkId = randomUUID();
      const menuOutId = randomUUID();
      const menuLowId = randomUUID();
      const menuOkId = randomUUID();
      const seedLikeOrderId = '00000008-0000-4000-8000-00000000abcd';
      const crossDayOrderId = randomUUID();

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner B3',
          role: 'owner',
          email: 'owner@b3.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          pinVerifier: hashSecretScrypt('1111'),
          pinProofKey: 'b3-owner-key',
          pinProofSalt: 'b3-owner-salt',
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir B3',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('2222'),
          pinProofKey: 'b3-cashier-key',
          pinProofSalt: 'b3-cashier-salt',
          active: true,
        },
      ]);

      await db.insert(devices).values({
        id: deviceId,
        name: 'POS B3',
        tokenHash: hashToken('cc_b3_dev_01'),
        lastSeq: 0,
        createdBy: ownerId,
      });

      await db.insert(shifts).values({
        id: shiftId,
        userId: cashierId,
        deviceId,
        openedAt: new Date('2026-12-29T18:00:00.000Z'),
        openingCash: 500_000,
      });

      await db.insert(playTables).values([
        { id: activeTableId, code: 'B1', type: 'regular', active: true },
        {
          id: archivedTableId,
          code: 'B9',
          type: 'regular',
          active: false,
          deletedAt: new Date('2026-12-30T05:00:00.000Z'),
        },
        { id: deleteTableId, code: 'B8', type: 'regular', active: true },
      ]);

      await db.insert(ingredients).values([
        { id: ingOutId, name: 'Matcha Habis', baseUnit: 'g', avgCostPer1000: 1_000_000, minStock: 100 },
        { id: ingLowId, name: 'Susu Menipis', baseUnit: 'ml', avgCostPer1000: 20_000, minStock: 500 },
        { id: ingOkId, name: 'Kopi Aman', baseUnit: 'g', avgCostPer1000: 200_000, minStock: 200 },
      ]);

      await db.insert(stockMovements).values([
        {
          id: randomUUID(),
          ingredientId: ingOutId,
          userId: ownerId,
          type: 'purchase',
          qty: 5, // < 10g needed -> 'out'
          unitCostPer1000: 1_000_000,
          createdAt: new Date('2026-12-29T06:00:00.000Z'),
        },
        {
          id: randomUUID(),
          ingredientId: ingLowId,
          userId: ownerId,
          type: 'purchase',
          qty: 300, // >= 150ml needed, <= 500 minStock -> 'low'
          unitCostPer1000: 20_000,
          createdAt: new Date('2026-12-29T06:00:00.000Z'),
        },
        {
          id: randomUUID(),
          ingredientId: ingOkId,
          userId: ownerId,
          type: 'purchase',
          qty: 2000, // > minStock -> 'ok'
          unitCostPer1000: 200_000,
          createdAt: new Date('2026-12-29T06:00:00.000Z'),
        },
      ]);

      await db.insert(menuItems).values([
        { id: menuOutId, category: 'Non-Kopi', name: 'Matcha Latte', price: 37_000, active: true },
        { id: menuLowId, category: 'Kopi Signature', name: 'Milk Coffee', price: 28_000, active: true },
        { id: menuOkId, category: 'Kopi Signature', name: 'Black Espresso', price: 22_000, active: true },
      ]);

      await db.insert(recipeLines).values([
        { id: randomUUID(), menuItemId: menuOutId, ingredientId: ingOutId, qty: 10 },
        { id: randomUUID(), menuItemId: menuLowId, ingredientId: ingLowId, qty: 150 },
        { id: randomUUID(), menuItemId: menuOkId, ingredientId: ingOkId, qty: 18 },
      ]);

      // Archived table session on 2026-12-30 (14:00-15:00 WITA = 06:00-07:00Z)
      await db.insert(orders).values([
        {
          id: seedLikeOrderId,
          shiftId,
          deviceId,
          type: 'table_play',
          status: 'paid',
          subtotal: 60_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 60_000,
          taxBreakdown: [],
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-30T06:00:00.000Z'),
          paidAt: new Date('2026-12-30T07:00:00.000Z'),
        },
        // Cross-06:00-WITA session: created 2026-12-29 operational day (05:30 WITA on Dec 30 = 2026-12-29T21:30Z),
        // ended 06:30 WITA on Dec 30 (= 2026-12-29T22:30Z -> inside Dec 30 operational day!).
        // Revenue (50_000) must belong ONLY to 2026-12-29, NOT double-counted in 2026-12-30!
        {
          id: crossDayOrderId,
          shiftId,
          deviceId,
          type: 'table_play',
          status: 'paid',
          subtotal: 50_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 50_000,
          taxBreakdown: [],
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-29T21:30:00.000Z'),
          paidAt: new Date('2026-12-29T22:30:00.000Z'),
        },
      ]);

      await db.insert(tableSessions).values([
        {
          id: randomUUID(),
          tableId: archivedTableId,
          orderId: seedLikeOrderId,
          taxCategory: 'hiburan',
          startedAt: new Date('2026-12-30T06:00:00.000Z'),
          endedAt: new Date('2026-12-30T07:00:00.000Z'),
          amount: 60_000,
          rateBreakdown: [],
        },
        {
          id: randomUUID(),
          tableId: activeTableId,
          orderId: crossDayOrderId,
          taxCategory: 'hiburan',
          startedAt: new Date('2026-12-29T21:30:00.000Z'),
          endedAt: new Date('2026-12-29T22:30:00.000Z'),
          amount: 50_000,
          rateBreakdown: [],
        },
      ]);

      const realtimeBus = new RealtimeEventBus();
      const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
      realtimeBus.subscribe((ev) => {
        events.push({ type: ev.type, payload: ev.payload });
      });

      const now = new Date('2026-12-30T08:00:00.000Z');
      const app = createApp({ db, demoMode: false, realtimeBus, now: () => now });
      const cookie = await loginAsOwner(app, 'owner@b3.local', 'OwnerPass2026!');

      // 1. PUT /menu-items/:id/recipe emits master.changed
      const recipeRes = await app.request(`/api/v1/menu-items/${menuOkId}/recipe`, {
        method: 'PUT',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: [{ ingredientId: ingOkId, qty: 20 }] }),
      });
      expect(recipeRes.status).toBe(200);
      expect(events.some((e) => e.type === 'master.changed' && e.payload.entity === 'recipe')).toBe(
        true
      );

      // 2. DELETE /tables/:id emits both master.changed and table.updated (status: deleted)
      const delTableRes = await app.request(`/api/v1/tables/${deleteTableId}`, {
        method: 'DELETE',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      });
      expect(delTableRes.status).toBe(200);
      expect(
        events.some(
          (e) =>
            e.type === 'table.updated' &&
            e.payload.tableId === deleteTableId &&
            e.payload.status === 'deleted'
        )
      ).toBe(true);

      // 3. GET /reports/tables includes soft-deleted table B9 and does not double-count cross-day session
      const tablesDec30Res = await app.request('/api/v1/reports/tables?from=2026-12-30&to=2026-12-30', {
        headers: { Cookie: cookie },
      });
      expect(tablesDec30Res.status).toBe(200);
      const tablesDec30 = (await tablesDec30Res.json()) as {
        tables: Array<{ tableId: string; code: string; totalMinutes: number; revenue: number }>;
      };
      const archivedRow = tablesDec30.tables.find((t) => t.tableId === archivedTableId);
      expect(archivedRow?.code).toBe('B9 (Arsip)');
      expect(archivedRow?.revenue).toBe(60_000);
      const b1Dec30 = tablesDec30.tables.find((t) => t.tableId === activeTableId);
      expect(b1Dec30?.totalMinutes).toBe(30); // clipped to [06:00, 06:30) WITA
      expect(b1Dec30?.revenue).toBe(0); // order was created on 2026-12-29 op day -> 0 on Dec 30

      const tablesDec29Res = await app.request('/api/v1/reports/tables?from=2026-12-29&to=2026-12-29', {
        headers: { Cookie: cookie },
      });
      const tablesDec29 = (await tablesDec29Res.json()) as {
        tables: Array<{ tableId: string; totalMinutes: number; revenue: number }>;
      };
      const b1Dec29 = tablesDec29.tables.find((t) => t.tableId === activeTableId);
      expect(b1Dec29?.totalMinutes).toBe(30);
      expect(b1Dec29?.revenue).toBe(50_000);

      // 4. Canonical orderCode on /orders and /orders/:id
      const orderDetailRes = await app.request(`/api/v1/orders/${seedLikeOrderId}`, {
        headers: { Cookie: cookie },
      });
      expect(orderDetailRes.status).toBe(200);
      const orderDetail = (await orderDetailRes.json()) as { order: { orderCode: string } };
      expect(orderDetail.order.orderCode).toBe('00ABCD');

      // 5. handleSyncPull returns lightweight menuStockStatus
      const pull = await handleSyncPull(db, 0, 500, deviceId);
      expect(pull.menuStockStatus?.[menuOutId]).toBe('out');
      expect(pull.menuStockStatus?.[menuLowId]).toBe('low');
      expect(pull.menuStockStatus?.[menuOkId]).toBeUndefined();

      // 6. order.pay aligns order_items.unitCost with latest avgCostPer1000 deducted at payment
      const dynamicOrderId = randomUUID();
      const dynamicItemId = randomUUID();
      const createAt = '2026-12-30T07:50:00.000Z';
      const createPayload = {
        orderId: dynamicOrderId,
        shiftId,
        type: 'takeaway',
        items: [{ id: dynamicItemId, menuItemId: menuOkId, qty: 1 }],
      };
      const createMutId = randomUUID();
      const [deviceForCreate] = await db
        .select()
        .from(devices)
        .where(eq(devices.id, deviceId))
        .limit(1);
      const pushCreate = await handleSyncPush(db, {
        device: deviceForCreate!,
        deviceTime: now,
        now,
        commands: [
          {
            mutationId: createMutId,
            seq: 1,
            type: 'order.create',
            actorUserId: cashierId,
            actorProof: signActorProof('b3-cashier-key', {
              mutationId: createMutId,
              seq: 1,
              type: 'order.create',
              actorUserId: cashierId,
              occurredAt: createAt,
              payload: createPayload,
            }),
            occurredAt: createAt,
            payload: createPayload,
          },
        ],
      });
      expect(pushCreate.results[0]?.status).toBe('applied');

      // Ingredient HPP rises from 200_000/kg -> 350_000/kg before payment (20g recipe: 4_000 -> 7_000)
      await db
        .update(ingredients)
        .set({ avgCostPer1000: 350_000 })
        .where(eq(ingredients.id, ingOkId));

      const [openOrder] = await db
        .select({ total: orders.total })
        .from(orders)
        .where(eq(orders.id, dynamicOrderId))
        .limit(1);
      const payAt = '2026-12-30T07:55:00.000Z';
      const payPayload = {
        orderId: dynamicOrderId,
        shiftId,
        payments: [{ id: randomUUID(), method: 'cash', amount: openOrder!.total, tendered: openOrder!.total }],
      };
      const payMutId = randomUUID();
      const [deviceForPay] = await db
        .select()
        .from(devices)
        .where(eq(devices.id, deviceId))
        .limit(1);
      const pushPay = await handleSyncPush(db, {
        device: deviceForPay!,
        deviceTime: now,
        now,
        commands: [
          {
            mutationId: payMutId,
            seq: 2,
            type: 'order.pay',
            actorUserId: cashierId,
            actorProof: signActorProof('b3-cashier-key', {
              mutationId: payMutId,
              seq: 2,
              type: 'order.pay',
              actorUserId: cashierId,
              occurredAt: payAt,
              payload: payPayload,
            }),
            occurredAt: payAt,
            payload: payPayload,
          },
        ],
      });
      expect(pushPay.results[0]?.status).toBe('applied');

      const [paidItem] = await db
        .select({ unitCost: orderItems.unitCost })
        .from(orderItems)
        .where(eq(orderItems.id, dynamicItemId))
        .limit(1);
      expect(paidItem?.unitCost).toBe(7_000);
    } finally {
      await client.close();
    }
  });
});
