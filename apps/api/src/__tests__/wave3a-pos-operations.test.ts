import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  createPgliteMigrationExecutor,
  devices,
  menuItems,
  orderItems,
  orders,
  playTables,
  runVersionedMigrations,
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

describe('Wave 3 Batch 3A: Idle Auto-Lock Setting & Offline Split/Merge Bill', () => {
  it('validates pos_idle_lock_minutes (0..120) and executes transactional order.split + order.merge via /sync/push', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const cashierProofKey = 'w3a-cashier-proof-key';
      const deviceId = randomUUID();
      const deviceToken = 'cc_w3a_device_token_01';
      const shiftId = randomUUID();
      const menuDrinkId = randomUUID();
      const menuFoodId = randomUUID();
      const tableId = randomUUID();

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner W3A',
          role: 'owner',
          email: 'owner@w3a.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir W3A',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('1234'),
          pinProofKey: cashierProofKey,
          pinProofSalt: 'w3a-salt',
          active: true,
        },
      ]);

      await db.insert(devices).values({
        id: deviceId,
        name: 'POS Counter W3A',
        tokenHash: hashToken(deviceToken),
        lastSeq: 0,
        createdBy: ownerId,
      });

      await db.insert(menuItems).values([
        {
          id: menuDrinkId,
          category: 'Kopi Signature',
          name: 'Palm Sugar Latte',
          price: 28_000,
          taxCategory: 'fnb',
          active: true,
          version: 1,
        },
        {
          id: menuFoodId,
          category: 'Makanan',
          name: 'Nasi Goreng Spesial',
          price: 42_000,
          taxCategory: 'fnb',
          active: true,
          version: 1,
        },
      ]);

      await db.insert(playTables).values({
        id: tableId,
        code: 'M-01',
        type: 'regular',
        taxCategory: 'hiburan',
        active: true,
        version: 1,
      });

      const nowIso = '2026-06-12T06:00:00.000Z';
      await db.insert(shifts).values({
        id: shiftId,
        userId: cashierId,
        deviceId,
        openedAt: new Date(nowIso),
        openingCash: 200_000,
      });

      const app = createApp({
        db,
        sessionSecret: 'wave3a-pos-operations-secret-32-chars!!',
        demoMode: false,
        now: () => new Date(nowIso),
      });

      // 1. Validate pos_idle_lock_minutes bounds in PUT /api/v1/settings
      const loginRes = await app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@w3a.local', password: 'OwnerPass2026!' }),
      });
      const { token: ownerToken } = (await loginRes.json()) as { token: string };
      const adminHeaders = {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      };

      const badNegative = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ key: 'pos_idle_lock_minutes', value: -1 }),
      });
      expect(badNegative.status).toBe(400);

      const badTooLarge = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ key: 'pos_idle_lock_minutes', value: 121 }),
      });
      expect(badTooLarge.status).toBe(400);

      const goodLock = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ key: 'pos_idle_lock_minutes', value: 10 }),
      });
      expect(goodLock.status).toBe(200);

      // Helper to push signed POS sync commands
      let seq = 0;
      const pushCmd = async (type: string, payload: Record<string, unknown>) => {
        seq += 1;
        const mutationId = randomUUID();
        const actorProof = signActorProof(cashierProofKey, {
          mutationId,
          seq,
          type,
          actorUserId: cashierId,
          occurredAt: nowIso,
          payload,
        });
        const res = await app.request('/api/v1/sync/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Token': deviceToken,
            'X-Device-Time': nowIso,
          },
          body: JSON.stringify({
            commands: [
              {
                mutationId,
                seq,
                type,
                actorUserId: cashierId,
                actorProof,
                occurredAt: nowIso,
                payload,
              },
            ],
          }),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
          results: Array<{ status: string; error?: { code: string; message: string } }>;
        };
        return body.results[0]!;
      };

      // 2. Create source order with 2 items
      const orderA = randomUUID();
      const itemDrinkId = randomUUID();
      const itemFoodId = randomUUID();
      const createRes = await pushCmd('order.create', {
        orderId: orderA,
        shiftId,
        type: 'dine_in',
        dineInTable: '04',
        receiptToken: generateReceiptToken(),
        items: [
          { id: itemDrinkId, menuItemId: menuDrinkId, qty: 1, unitPrice: 28_000 },
          { id: itemFoodId, menuItemId: menuFoodId, qty: 1, unitPrice: 42_000 },
        ],
      });
      expect(createRes.status).toBe('applied');

      // 3. Reject splitting ALL items when order has no billiard session
      const badSplitAll = await pushCmd('order.split', {
        sourceOrderId: orderA,
        newOrderId: randomUUID(),
        newReceiptToken: generateReceiptToken(),
        itemIds: [itemDrinkId, itemFoodId],
      });
      expect(badSplitAll.status).toBe('rejected');
      expect(badSplitAll.error?.code).toBe('INVALID_TRANSITION');

      // 4. Split itemFoodId into new orderB
      const orderB = randomUUID();
      const splitRes = await pushCmd('order.split', {
        sourceOrderId: orderA,
        newOrderId: orderB,
        newReceiptToken: generateReceiptToken(),
        itemIds: [itemFoodId],
        newDineInTable: '04B',
      });
      expect(splitRes.status).toBe('applied');

      const [rowA] = await db.select().from(orders).where(eq(orders.id, orderA));
      const [rowB] = await db.select().from(orders).where(eq(orders.id, orderB));
      expect(rowA?.subtotal).toBe(28_000);
      expect(rowB?.subtotal).toBe(42_000);
      expect(rowB?.dineInTable).toBe('04B');
      expect(rowA?.total).toBeGreaterThan(28_000);
      expect(rowB?.total).toBeGreaterThan(42_000);

      // Attach a billiard table session to orderB to verify merge moves sessions too
      const sessionId = randomUUID();
      await db.insert(tableSessions).values({
        id: sessionId,
        tableId,
        orderId: orderB,
        taxCategory: 'hiburan',
        startedAt: new Date(nowIso),
        endedAt: new Date('2026-06-12T07:00:00.000Z'),
        amount: 60_000,
        rateBreakdown: [],
      });

      // 5. Merge orderB back into orderA
      const mergeRes = await pushCmd('order.merge', {
        sourceOrderId: orderB,
        targetOrderId: orderA,
      });
      expect(mergeRes.status).toBe('applied');

      const [mergedA] = await db.select().from(orders).where(eq(orders.id, orderA));
      const [closedB] = await db.select().from(orders).where(eq(orders.id, orderB));
      const itemsOnA = await db.select().from(orderItems).where(eq(orderItems.orderId, orderA));
      const sessionsOnA = await db
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.orderId, orderA));

      expect(mergedA?.status).toBe('open');
      expect(mergedA?.type).toBe('table_play');
      expect(mergedA?.subtotal).toBe(28_000 + 42_000 + 60_000);
      expect(itemsOnA).toHaveLength(2);
      expect(sessionsOnA).toHaveLength(1);
      expect(closedB?.status).toBe('void');
      expect(closedB?.total).toBe(0);

      // Audit logs captured both split & merge
      const logs = await db.select().from(activityLogs);
      expect(logs.some((l) => l.action === 'order.split')).toBe(true);
      expect(logs.some((l) => l.action === 'order.merge')).toBe(true);

      // 6. Verify /sync/pull returns authoritative activeShift for the paired device
      const pullRes = await app.request('/api/v1/sync/pull?cursor=0', {
        headers: { 'X-Device-Token': deviceToken },
      });
      expect(pullRes.status).toBe(200);
      const pullBody = (await pullRes.json()) as {
        activeShift: { id: string; userId: string; userName: string; openingCash: number } | null;
      };
      expect(pullBody.activeShift?.id).toBe(shiftId);
      expect(pullBody.activeShift?.userId).toBe(cashierId);
      expect(pullBody.activeShift?.openingCash).toBe(200_000);
    } finally {
      await client.close();
    }
  });
});
