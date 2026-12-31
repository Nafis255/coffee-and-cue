import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  createPgliteMigrationExecutor,
  ingredients,
  menuItems,
  runVersionedMigrations,
  stockMovements,
  users,
} from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt } from '../crypto.js';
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

describe('Comprehensive Audit Batch 2B (Admin Deleted Menus, Movement Type Filter & Activity Log Groups/CSV)', () => {
  it('supports includeDeleted menu listing, stock movement type filter, and grouped activity logs with readable CSV', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const activeMenuId = randomUUID();
      const deletedMenuId = randomUUID();
      const ingId = randomUUID();
      const sampleOrderId = randomUUID();

      await db.insert(users).values({
        id: ownerId,
        name: 'Owner B2B',
        role: 'owner',
        email: 'owner@b2b.local',
        passwordHash: hashSecretScrypt('OwnerPass2026!'),
        pinVerifier: hashSecretScrypt('1111'),
        pinProofKey: 'b2b-owner-key',
        pinProofSalt: 'b2b-owner-salt',
        active: true,
      });

      await db.insert(menuItems).values([
        {
          id: activeMenuId,
          name: 'Espresso Aktif',
          category: 'coffee',
          price: 25_000,
          active: true,
        },
        {
          id: deletedMenuId,
          name: 'Menu Terarsip',
          category: 'coffee',
          price: 30_000,
          active: false,
          deletedAt: new Date('2026-12-28T10:00:00.000Z'),
        },
      ]);

      await db.insert(ingredients).values({
        id: ingId,
        name: 'Biji Kopi B2B',
        baseUnit: 'g',
        avgCostPer1000: 150_000,
        minStock: 200,
      });

      await db.insert(stockMovements).values([
        {
          id: randomUUID(),
          ingredientId: ingId,
          userId: ownerId,
          type: 'purchase',
          qty: 2000,
          unitCostPer1000: 150_000,
          note: 'Pembelian supplier A',
          createdAt: new Date('2026-12-29T08:00:00.000Z'),
        },
        {
          id: randomUUID(),
          ingredientId: ingId,
          userId: ownerId,
          type: 'waste',
          qty: -500,
          unitCostPer1000: 150_000,
          note: 'Tumpah saat sangrai',
          createdAt: new Date('2026-12-29T09:00:00.000Z'),
        },
      ]);

      await db.insert(activityLogs).values([
        {
          id: randomUUID(),
          userId: ownerId,
          action: 'order.void',
          entity: 'order',
          entityId: sampleOrderId,
          payload: {
            orderId: sampleOrderId,
            reason: 'Salah meja',
            discount_bps: 1500,
            photo: 'data:image/webp;base64,AAAA',
          },
          createdAt: new Date('2026-12-30T08:00:00.000Z'),
        },
        {
          id: randomUUID(),
          userId: ownerId,
          action: 'table.update',
          entity: 'table',
          entityId: randomUUID(),
          payload: { name: 'Meja B1' },
          createdAt: new Date('2026-12-30T09:00:00.000Z'),
        },
      ]);

      const app = createApp({ db, demoMode: false, now: () => new Date('2026-12-30T10:00:00.000Z') });
      const cookie = await loginAsOwner(app, 'owner@b2b.local', 'OwnerPass2026!');

      // 1. Default GET /menu-items omits deleted; ?includeDeleted=true includes it
      const activeOnlyRes = await app.request('/api/v1/menu-items', {
        headers: { Cookie: cookie },
      });
      expect(activeOnlyRes.status).toBe(200);
      const activeOnlyData = (await activeOnlyRes.json()) as {
        menuItems: Array<{ id: string; deletedAt?: string | null }>;
      };
      expect(activeOnlyData.menuItems.map((m) => m.id)).toEqual([activeMenuId]);

      const allRes = await app.request('/api/v1/menu-items?includeDeleted=true', {
        headers: { Cookie: cookie },
      });
      expect(allRes.status).toBe(200);
      const allData = (await allRes.json()) as {
        menuItems: Array<{ id: string; deletedAt?: string | null }>;
      };
      expect(allData.menuItems.map((m) => m.id).sort()).toEqual([activeMenuId, deletedMenuId].sort());
      const archived = allData.menuItems.find((m) => m.id === deletedMenuId);
      expect(archived?.deletedAt).toBeTruthy();

      // 2. Stock movements filtered by ?type=purchase
      const purchaseRes = await app.request('/api/v1/stock/movements?type=purchase', {
        headers: { Cookie: cookie },
      });
      expect(purchaseRes.status).toBe(200);
      const purchaseData = (await purchaseRes.json()) as {
        movements: Array<{ type: string; note: string | null }>;
      };
      expect(purchaseData.movements).toHaveLength(1);
      expect(purchaseData.movements[0]?.type).toBe('purchase');
      expect(purchaseData.movements[0]?.note).toBe('Pembelian supplier A');

      // 3. Activity logs business group filter & human-readable CSV export
      const groupRes = await app.request('/api/v1/activity-logs?action=group:void_discount', {
        headers: { Cookie: cookie },
      });
      expect(groupRes.status).toBe(200);
      const groupData = (await groupRes.json()) as {
        logs: Array<{ action: string }>;
      };
      expect(groupData.logs).toHaveLength(1);
      expect(groupData.logs[0]?.action).toBe('order.void');

      const csvRes = await app.request(
        '/api/v1/activity-logs?action=group:void_discount&format=csv',
        { headers: { Cookie: cookie } }
      );
      expect(csvRes.status).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText).toContain('Ringkasan');
      expect(csvText).toContain('discount_bps: 15.0%');
      expect(csvText).toContain('[gambar terunggah]');
      expect(csvText).not.toContain(sampleOrderId);
      expect(csvText).not.toContain('data:image/webp;base64');
    } finally {
      await client.close();
    }
  });
});
