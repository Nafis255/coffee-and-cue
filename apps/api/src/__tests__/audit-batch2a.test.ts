import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  createPgliteMigrationExecutor,
  devices,
  ingredients,
  menuItems,
  orders,
  playTables,
  recipeLines,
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
import { generateReceiptToken, hashSecretScrypt, hashToken } from '../crypto.js';
import { executeJobLogic } from '../jobs.js';
import type { AppDb } from '../sync-engine.js';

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

describe('Comprehensive Audit Batch 2A (Backend Parity & Search/Restore Fixes)', () => {
  it('honors dynamic day_start_hour in summary & dailyDigest and excludes merged orders from voidCount', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const deviceId = randomUUID();
      const shiftId = randomUUID();

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner B2A',
          role: 'owner',
          email: 'owner@b2a.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          pinVerifier: hashSecretScrypt('1111'),
          pinProofKey: 'b2a-owner-key',
          pinProofSalt: 'b2a-owner-salt',
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir B2A',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('2222'),
          pinProofKey: 'b2a-cashier-key',
          pinProofSalt: 'b2a-cashier-salt',
          active: true,
        },
      ]);
      await db.insert(devices).values({
        id: deviceId,
        name: 'POS B2A',
        tokenHash: hashToken('cc_b2a_dev_01'),
        lastSeq: 0,
        createdBy: ownerId,
      });
      await db.insert(shifts).values({
        id: shiftId,
        userId: cashierId,
        deviceId,
        openedAt: new Date('2026-12-29T20:00:00.000Z'),
        openingCash: 500_000,
      });

      // Configure operational day to start at 04:00 WITA (instead of default 06:00 WITA)
      await db.insert(settings).values({
        key: 'day_start_hour',
        value: 4,
      });

      // 05:00 WITA on 2026-12-30 (= 2026-12-29T21:00:00Z):
      // Under hardcoded 06:00 WITA this belonged to 2026-12-29; under day_start_hour=4 it belongs to 2026-12-30.
      await db.insert(orders).values([
        {
          id: randomUUID(),
          shiftId,
          deviceId,
          type: 'dine_in',
          dineInTable: 'M-01',
          status: 'paid',
          subtotal: 100_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 100_000,
          taxBreakdown: {},
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-29T21:00:00.000Z'),
          paidAt: new Date('2026-12-29T21:05:00.000Z'),
        },
        // Merged source order: voided automatically by merge -> must NOT inflate voidCount/voidAmount
        {
          id: randomUUID(),
          shiftId,
          deviceId,
          type: 'dine_in',
          dineInTable: 'M-02',
          status: 'void',
          subtotal: 50_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 50_000,
          taxBreakdown: {},
          voidReason: 'Digabung ke pesanan #ABCDEF',
          voidedAt: new Date('2026-12-30T05:00:00.000Z'),
          voidedBy: ownerId,
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-30T04:50:00.000Z'),
        },
        // Genuine voided order -> MUST be counted in voidCount/voidAmount
        {
          id: randomUUID(),
          shiftId,
          deviceId,
          type: 'takeaway',
          status: 'void',
          subtotal: 35_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 35_000,
          taxBreakdown: {},
          voidReason: 'Salah input menu',
          voidedAt: new Date('2026-12-30T05:10:00.000Z'),
          voidedBy: ownerId,
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-30T05:05:00.000Z'),
        },
      ]);

      const now = new Date('2026-12-31T04:00:00.000Z'); // 12:00 WITA on 2026-12-31
      const app = createApp({ db, demoMode: false, now: () => now });
      const ownerCookie = await loginAsOwner(app, 'owner@b2a.local', 'OwnerPass2026!');

      const summaryRes = await app.request(
        '/api/v1/reports/summary?from=2026-12-30&to=2026-12-30',
        { headers: { Cookie: ownerCookie } }
      );
      expect(summaryRes.status).toBe(200);
      const summary = (await summaryRes.json()) as {
        revenue: number;
        orderCount: number;
        voidCount: number;
        voidAmount: number;
      };
      expect(summary.orderCount).toBe(1);
      expect(summary.revenue).toBe(100_000);
      expect(summary.voidCount).toBe(1);
      expect(summary.voidAmount).toBe(35_000);

      const digest = await executeJobLogic(
        { db, demoMode: false, getNow: () => now },
        'report.dailyDigest'
      );
      expect(digest.operationalDay).toBe('2026-12-30');
      expect(digest.orderCount).toBe(1);
      expect(digest.revenue).toBe(100_000);
    } finally {
      await client.close();
    }
  });

  it('supports billiard table & #prefix order search, shift date filtering, and recipe cleanup on menu restore', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const cashierId = randomUUID();
      const deviceId = randomUUID();
      const oldShiftId = randomUUID();
      const recentShiftId = randomUUID();
      const tableId = randomUUID();
      const billiardOrderId = 'aaaaaaaa-0000-4000-8000-000000000001';
      const cafeOrderId = 'cccccccc-0000-4000-8000-000000000002';
      const activeIngId = randomUUID();
      const deletedIngId = randomUUID();
      const deletedMenuId = randomUUID();

      await db.insert(users).values([
        {
          id: ownerId,
          name: 'Owner B2A',
          role: 'owner',
          email: 'owner2@b2a.local',
          passwordHash: hashSecretScrypt('OwnerPass2026!'),
          pinVerifier: hashSecretScrypt('1111'),
          pinProofKey: 'b2a2-owner-key',
          pinProofSalt: 'b2a2-owner-salt',
          active: true,
        },
        {
          id: cashierId,
          name: 'Kasir B2A',
          role: 'cashier',
          pinVerifier: hashSecretScrypt('2222'),
          pinProofKey: 'b2a2-cashier-key',
          pinProofSalt: 'b2a2-cashier-salt',
          active: true,
        },
      ]);
      await db.insert(devices).values({
        id: deviceId,
        name: 'POS B2A-2',
        tokenHash: hashToken('cc_b2a_dev_02'),
        lastSeq: 0,
        createdBy: ownerId,
      });
      await db.insert(shifts).values([
        {
          id: oldShiftId,
          userId: cashierId,
          deviceId,
          openedAt: new Date('2026-12-20T04:00:00.000Z'),
          closedAt: new Date('2026-12-20T12:00:00.000Z'),
          openingCash: 500_000,
          closingCash: 500_000,
        },
        {
          id: recentShiftId,
          userId: cashierId,
          deviceId,
          openedAt: new Date('2026-12-30T04:00:00.000Z'),
          openingCash: 500_000,
        },
      ]);
      await db.insert(playTables).values({
        id: tableId,
        code: 'B1',
        type: 'regular',
        active: true,
        version: 1,
      });
      await db.insert(orders).values([
        {
          id: billiardOrderId,
          shiftId: recentShiftId,
          deviceId,
          type: 'table_play',
          status: 'paid',
          subtotal: 60_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 60_000,
          taxBreakdown: {},
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-30T06:00:00.000Z'),
          paidAt: new Date('2026-12-30T07:00:00.000Z'),
        },
        {
          id: cafeOrderId,
          shiftId: recentShiftId,
          deviceId,
          type: 'dine_in',
          dineInTable: 'M-03',
          status: 'paid',
          subtotal: 28_000,
          discount: 0,
          service: 0,
          tax: 0,
          total: 28_000,
          taxBreakdown: {},
          receiptToken: generateReceiptToken(),
          createdAt: new Date('2026-12-30T06:30:00.000Z'),
          paidAt: new Date('2026-12-30T06:35:00.000Z'),
        },
      ]);
      await db.insert(tableSessions).values({
        id: randomUUID(),
        tableId,
        orderId: billiardOrderId,
        taxCategory: 'hiburan',
        startedAt: new Date('2026-12-30T06:00:00.000Z'),
        endedAt: new Date('2026-12-30T07:00:00.000Z'),
        plannedMinutes: 60,
        amount: 60_000,
        rateBreakdown: [],
      });

      await db.insert(ingredients).values([
        {
          id: activeIngId,
          name: 'Espresso Blend',
          baseUnit: 'g',
          minStock: 500,
          avgCostPer1000: 250_000,
        },
        {
          id: deletedIngId,
          name: 'Sirup Lama (Terhapus)',
          baseUnit: 'ml',
          minStock: 200,
          avgCostPer1000: 90_000,
          deletedAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      ]);
      await db.insert(menuItems).values({
        id: deletedMenuId,
        category: 'Kopi Signature',
        name: 'Latte Lama',
        price: 32_000,
        taxCategory: 'fnb',
        active: false,
        deletedAt: new Date('2026-12-29T00:00:00.000Z'),
        version: 1,
      });
      await db.insert(recipeLines).values([
        { id: randomUUID(), menuItemId: deletedMenuId, ingredientId: activeIngId, qty: 18 },
        { id: randomUUID(), menuItemId: deletedMenuId, ingredientId: deletedIngId, qty: 20 },
      ]);

      const now = new Date('2026-12-30T10:00:00.000Z');
      const app = createApp({ db, demoMode: false, now: () => now });
      const ownerCookie = await loginAsOwner(app, 'owner2@b2a.local', 'OwnerPass2026!');

      // 1. Search by billiard table code B1
      const searchB1Res = await app.request('/api/v1/orders?search=B1', {
        headers: { Cookie: ownerCookie },
      });
      expect(searchB1Res.status).toBe(200);
      const searchB1 = (await searchB1Res.json()) as { orders: Array<{ id: string }> };
      expect(searchB1.orders.map((o) => o.id)).toEqual([billiardOrderId]);

      // 2. Search with leading '#' stripped cleanly
      const codePrefix = `#${billiardOrderId.slice(0, 6).toUpperCase()}`;
      const searchHashRes = await app.request(
        `/api/v1/orders?search=${encodeURIComponent(codePrefix)}`,
        { headers: { Cookie: ownerCookie } }
      );
      expect(searchHashRes.status).toBe(200);
      const searchHash = (await searchHashRes.json()) as { orders: Array<{ id: string }> };
      expect(searchHash.orders.map((o) => o.id)).toEqual([billiardOrderId]);

      // 3. Shift date range filter excludes the older shift from 2026-12-20
      const shiftsRes = await app.request(
        '/api/v1/reports/shifts?from=2026-12-29&to=2026-12-30',
        { headers: { Cookie: ownerCookie } }
      );
      expect(shiftsRes.status).toBe(200);
      const shiftsBody = (await shiftsRes.json()) as { shifts: Array<{ id: string }> };
      expect(shiftsBody.shifts.map((s) => s.id)).toEqual([recentShiftId]);

      // 4. Restoring a soft-deleted menu removes recipe lines referencing soft-deleted ingredients
      const restoreRes = await app.request(`/api/v1/menu-items/${deletedMenuId}/restore`, {
        method: 'POST',
        headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(restoreRes.status).toBe(200);
      const restoreBody = (await restoreRes.json()) as {
        menuItem: { id: string; deletedAt: string | null };
        removedDeletedIngredients: string[];
      };
      expect(restoreBody.menuItem.deletedAt).toBeNull();
      expect(restoreBody.removedDeletedIngredients).toEqual(['Sirup Lama (Terhapus)']);

      const remainingLines = await db
        .select()
        .from(recipeLines)
        .where(eq(recipeLines.menuItemId, deletedMenuId));
      expect(remainingLines).toHaveLength(1);
      expect(remainingLines[0]?.ingredientId).toBe(activeIngId);
    } finally {
      await client.close();
    }
  });
});
