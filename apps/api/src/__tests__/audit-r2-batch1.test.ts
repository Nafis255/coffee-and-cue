import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import {
  createPgliteMigrationExecutor,
  devices,
  menuItems,
  orderItems,
  orders,
  playTables,
  ratePlans,
  runVersionedMigrations,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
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

describe('Round 2 Audit Batch 1 (Prepaid Active Sessions Pull, Device Seq Collision & Atomic Optimistic Locking)', () => {
  it('returns deviceLastSeq & activeSessionOrders for paid prepaid tables, handles (deviceId, seq) collision without 500, and enforces atomic 409 VERSION_CONFLICT', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const deviceId = randomUUID();
      const shiftId = randomUUID();
      const tableId = randomUUID();
      const planId = randomUUID();
      const menuId = randomUUID();
      const prepaidOrderId = randomUUID();
      const prepaidSessionId = randomUUID();
      const now = new Date('2027-01-02T08:00:00.000Z');

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner R2B1',
          role: 'owner',
          email: 'owner@r2b1.local',
          passwordHash: hashSecretScrypt('OwnerPass2027!'),
          pinVerifier: hashSecretScrypt('1111'),
          pinProofKey: 'r2b1-owner-key',
          pinProofSalt: 'r2b1-owner-salt',
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir R2B1',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('2222'),
          pinProofKey: 'r2b1-cashier-key',
          pinProofSalt: 'r2b1-cashier-salt',
          active: true,
        },
      ]);

      await db.insert(devices).values({
        id: deviceId,
        name: 'POS R2B1',
        tokenHash: hashToken('cc_r2b1_dev_01'),
        lastSeq: 0,
        createdBy: ownerId,
      });

      await db.insert(shifts).values({
        id: shiftId,
        userId: cashierId,
        deviceId,
        openedAt: new Date('2027-01-02T02:00:00.000Z'),
        openingCash: 300_000,
      });

      await db.insert(playTables).values({
        id: tableId,
        code: 'B1',
        type: 'regular',
        taxCategory: 'hiburan',
        active: true,
        version: 1,
      });

      await db.insert(ratePlans).values({
        id: planId,
        name: 'Reguler Siang',
        tableType: 'regular',
        dayType: 'all',
        startTime: '10:00',
        endTime: '02:00',
        pricePerHour: 50_000,
        version: 1,
      });

      await db.insert(menuItems).values({
        id: menuId,
        category: 'Kopi Signature',
        name: 'Kopi R2B1',
        price: 28_000,
        taxCategory: 'fnb',
        active: true,
        version: 1,
      });

      // Seed a PAID prepaid order whose billiard session is STILL running (endedAt: null)
      await db.insert(orders).values({
        id: prepaidOrderId,
        shiftId,
        deviceId,
        type: 'table_play',
        status: 'paid',
        subtotal: 50_000,
        discount: 0,
        service: 2_500,
        tax: 5_000,
        total: 57_500,
        taxBreakdown: [],
        receiptToken: 'r2b1PrepaidReceiptToken01',
        createdAt: new Date('2027-01-02T07:30:00.000Z'),
        paidAt: new Date('2027-01-02T07:31:00.000Z'),
      });
      await db.insert(tableSessions).values({
        id: prepaidSessionId,
        tableId,
        orderId: prepaidOrderId,
        startedAt: new Date('2027-01-02T07:30:00.000Z'),
        endedAt: null,
        plannedMinutes: 60,
        amount: 50_000,
        rateBreakdown: [{ planName: 'Reguler Siang', minutes: 60, amount: 50_000 }],
      });
      await db.insert(orderItems).values({
        id: randomUUID(),
        orderId: prepaidOrderId,
        menuItemId: menuId,
        nameSnapshot: 'Kopi R2B1',
        taxCategory: 'fnb',
        qty: 1,
        unitPrice: 28_000,
        unitCost: 8_000,
        status: 'active',
      });

      // 1. R2-CRIT-04: Push mutation seq=1, then attempt DIFFERENT mutationId with SAME seq=1
      const [dev1] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
      const firstOrderId = randomUUID();
      const firstMutId = randomUUID();
      const firstAt = '2027-01-02T07:55:00.000Z';
      const firstPayload = {
        orderId: firstOrderId,
        shiftId,
        type: 'takeaway',
        items: [{ id: randomUUID(), menuItemId: menuId, qty: 1 }],
      };
      const push1 = await handleSyncPush(db, {
        device: dev1!,
        deviceTime: now,
        now,
        commands: [
          {
            mutationId: firstMutId,
            seq: 1,
            type: 'order.create',
            actorUserId: cashierId,
            actorProof: signActorProof('r2b1-cashier-key', {
              mutationId: firstMutId,
              seq: 1,
              type: 'order.create',
              actorUserId: cashierId,
              occurredAt: firstAt,
              payload: firstPayload,
            }),
            occurredAt: firstAt,
            payload: firstPayload,
          },
        ],
      });
      expect(push1.results[0]?.status).toBe('applied');

      // Colliding seq=1 with a brand-new mutationId must NOT throw PG 23505 (500); must return rejected VERSION_CONFLICT
      const [dev2] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
      const collideMutId = randomUUID();
      const collideOrderId = randomUUID();
      const collidePayload = {
        orderId: collideOrderId,
        shiftId,
        type: 'takeaway',
        items: [{ id: randomUUID(), menuItemId: menuId, qty: 1 }],
      };
      const pushCollide = await handleSyncPush(db, {
        device: dev2!,
        deviceTime: now,
        now,
        commands: [
          {
            mutationId: collideMutId,
            seq: 1,
            type: 'order.create',
            actorUserId: cashierId,
            actorProof: signActorProof('r2b1-cashier-key', {
              mutationId: collideMutId,
              seq: 1,
              type: 'order.create',
              actorUserId: cashierId,
              occurredAt: firstAt,
              payload: collidePayload,
            }),
            occurredAt: firstAt,
            payload: collidePayload,
          },
        ],
      });
      expect(pushCollide.results[0]?.status).toBe('rejected');
      expect(pushCollide.results[0]?.error?.code).toBe('VERSION_CONFLICT');

      // 2. R2-CRIT-03 & R2-CRIT-04: handleSyncPull returns deviceLastSeq === 1 AND activeSessionOrders containing the paid prepaid order
      const pull = await handleSyncPull(db, 0, 500, deviceId);
      expect(pull.deviceLastSeq).toBe(1);
      expect(pull.openOrders.some((o) => o.id === prepaidOrderId)).toBe(false);
      const pulledPrepaid = pull.activeSessionOrders?.find((o) => o.id === prepaidOrderId);
      expect(pulledPrepaid).toBeDefined();
      expect(pulledPrepaid?.status).toBe('paid');
      expect(pulledPrepaid?.sessions.some((s) => s.id === prepaidSessionId && s.endedAt === null)).toBe(
        true
      );

      // 3. R2-CRIT-06 & R2-HIGH-10: Atomic 409 VERSION_CONFLICT on PATCH menu, table, rate-plan & idempotent settings/bulk
      const app = createApp({ db, demoMode: false, now: () => now });
      const cookie = await loginAsOwner(app, 'owner@r2b1.local', 'OwnerPass2027!');

      // Valid update bumps version from 1 -> higher
      const okMenu = await app.request(`/api/v1/menu-items/${menuId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: 30_000, version: 1 }),
      });
      expect(okMenu.status).toBe(200);
      // Stale version 1 must fail with 409 VERSION_CONFLICT
      const staleMenu = await app.request(`/api/v1/menu-items/${menuId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: 31_000, version: 1 }),
      });
      expect(staleMenu.status).toBe(409);

      const okTable = await app.request(`/api/v1/tables/${tableId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'B1A', version: 1 }),
      });
      expect(okTable.status).toBe(200);
      const staleTable = await app.request(`/api/v1/tables/${tableId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'B1B', version: 1 }),
      });
      expect(staleTable.status).toBe(409);

      const okPlan = await app.request(`/api/v1/rate-plans/${planId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pricePerHour: 55_000, version: 1 }),
      });
      expect(okPlan.status).toBe(200);
      const stalePlan = await app.request(`/api/v1/rate-plans/${planId}`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pricePerHour: 60_000, version: 1 }),
      });
      expect(stalePlan.status).toBe(409);

      const bulk1 = await app.request('/api/v1/settings/bulk', {
        method: 'PUT',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: [{ key: 'outlet_phone', value: '0811-2233-4455' }],
        }),
      });
      expect(bulk1.status).toBe(200);
    } finally {
      await client.close();
    }
  });
});
