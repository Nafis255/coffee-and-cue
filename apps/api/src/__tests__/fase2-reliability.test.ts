import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import { ingredients, menuItems, settings, users } from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashSecretScrypt } from '../crypto.js';
import { handleSyncPull, type AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function createCleanDb() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;
  return { client, db };
}

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = raw.match(/cc_session=[^;]+/);
  return match ? match[0] : '';
}

describe('Fase 2 Reliability (Stock FOR UPDATE, Lossless Sync Pull Pagination & Report Bounds)', () => {
  it('handleSyncPull never skips staggered versions across tables when one table saturates page limit', async () => {
    const { db } = await createCleanDb();

    // 5 menu items with versions 1..5, plus 1 user at version 10 and 1 setting at version 12
    const insertedMenuIds: string[] = [];
    for (let v = 1; v <= 5; v += 1) {
      const id = randomUUID();
      insertedMenuIds.push(id);
      await db.insert(menuItems).values({
        id,
        category: 'Kopi Signature',
        name: `Menu V${v}`,
        price: 25_000 + v * 1000,
        taxCategory: 'fnb',
        active: true,
        version: v,
      });
    }
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      name: 'User V10',
      role: 'cashier',
      email: null,
      active: true,
      version: 10,
    });
    await db.insert(settings).values({
      key: 'outlet_name',
      value: 'Coffee & Cue V12',
      version: 12,
    });

    const seenMenus = new Set<string>();
    const seenUsers = new Set<string>();
    const seenSettings = new Set<string>();

    let cursor = 0;
    let pages = 0;
    let hasMore = true;

    while (hasMore && pages < 10) {
      pages += 1;
      const page = await handleSyncPull(db, cursor, 2);
      for (const m of page.changes.menuItems) seenMenus.add(m.id);
      for (const u of page.changes.users) seenUsers.add(u.id);
      for (const s of page.changes.settings) seenSettings.add(s.key);
      expect(page.nextCursor).toBeGreaterThanOrEqual(cursor);
      cursor = page.nextCursor;
      hasMore = page.hasMore;
    }

    expect(hasMore).toBe(false);
    expect(seenMenus.size).toBe(5);
    for (const id of insertedMenuIds) {
      expect(seenMenus.has(id)).toBe(true);
    }
    expect(seenUsers.has(userId)).toBe(true);
    expect(seenSettings.has('outlet_name')).toBe(true);
    expect(cursor).toBe(12);
  });

  it('stock purchases/waste/opname run atomically with row-level lock and reports enforce <= 366-day window', async () => {
    const { db } = await createCleanDb();
    const ownerId = randomUUID();
    const ingId = randomUUID();

    await db.insert(users).values({
      id: ownerId,
      name: 'Owner Fase2',
      role: 'owner',
      email: 'owner.f2@coffeecue.id',
      passwordHash: hashSecretScrypt('Fase2Pass2026!'),
      active: true,
    });
    await db.insert(ingredients).values({
      id: ingId,
      name: 'Biji Kopi Toraja',
      baseUnit: 'g',
      avgCostPer1000: 200_000,
      minStock: 500,
    });

    const app = createApp({ db, demoMode: false, appUrl: 'https://pos.coffeecue.id' });
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.f2@coffeecue.id', password: 'Fase2Pass2026!' }),
    });
    const cookie = extractSessionCookie(loginRes);

    // Purchase 1000g @ 250,000 then waste 200g then opname to 750g
    const p1 = await app.request('/api/v1/stock/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ ingredientId: ingId, qty: 1000, totalCost: 250_000 }),
    });
    expect(p1.status).toBe(201);
    const p1Body = (await p1.json()) as { newBalance: number; newAvgCostPer1000: number };
    expect(p1Body.newBalance).toBe(1000);
    expect(p1Body.newAvgCostPer1000).toBe(250_000);

    const w1 = await app.request('/api/v1/stock/waste', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ ingredientId: ingId, qty: 200, note: 'Tumpah' }),
    });
    expect(w1.status).toBe(201);
    expect(((await w1.json()) as { newBalance: number }).newBalance).toBe(800);

    const op1 = await app.request('/api/v1/stock/opname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        counts: [{ ingredientId: ingId, physicalQty: 750 }],
        note: 'Opname tutup bulan',
      }),
    });
    expect(op1.status).toBe(201);
    const opJson = (await op1.json()) as { adjustments: Array<{ delta: number }> };
    expect(opJson.adjustments[0]?.delta).toBe(-50);

    // Report span > 366 days is rejected with 400 VALIDATION_FAILED
    const tooWide = await app.request(
      '/api/v1/reports/summary?from=2024-01-01&to=2026-12-31',
      { headers: { Cookie: cookie } }
    );
    expect(tooWide.status).toBe(400);

    // Report span <= 366 days succeeds with 200
    const validWide = await app.request(
      '/api/v1/reports/summary?from=2026-01-01&to=2026-12-28',
      { headers: { Cookie: cookie } }
    );
    expect(validWide.status).toBe(200);
  });
});
