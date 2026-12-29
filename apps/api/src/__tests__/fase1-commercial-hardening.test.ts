import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  bootstrapProductionDatabase,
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
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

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

describe('Fase 1 Commercial Hardening (OPS-01..03 & SEC-NEW-01..05)', () => {
  it('OPS-01: A12 settings keys save/read cleanly and drive sync-engine tax/service/discount math', async () => {
    const { db } = await createCleanDb();
    const ownerId = randomUUID();
    const cashierId = randomUUID();
    const deviceId = randomUUID();
    const menuId = randomUUID();
    const shiftId = randomUUID();
    const deviceToken = 'cc_ops01_device_token';
    const cashierProofKey = 'cashier-proof-ops01';

    await db.insert(users).values([
      {
        id: ownerId,
        name: 'Owner Ops1',
        role: 'owner',
        email: 'owner.ops1@coffeecue.id',
        passwordHash: hashSecretScrypt('OwnerPass2026!'),
        pinProofSalt: 's-o1',
        pinVerifier: hashSecretScrypt('1122', 's-o1'),
        pinProofKey: 'owner-pk-1',
        active: true,
      },
      {
        id: cashierId,
        name: 'Cashier Ops1',
        role: 'cashier',
        email: null,
        pinProofSalt: 's-c1',
        pinVerifier: hashSecretScrypt('3344', 's-c1'),
        pinProofKey: cashierProofKey,
        active: true,
      },
    ]);
    await db.insert(devices).values({
      id: deviceId,
      name: 'POS #1',
      tokenHash: hashToken(deviceToken),
      lastSeq: 0,
      createdBy: ownerId,
    });
    await db.insert(menuItems).values({
      id: menuId,
      category: 'Kopi Signature',
      name: 'Palm Latte',
      price: 100_000,
      taxCategory: 'fnb',
      active: true,
      version: 1,
    });
    await db.insert(shifts).values({
      id: shiftId,
      userId: cashierId,
      deviceId,
      openingCash: 100_000,
      openedAt: new Date('2026-12-28T03:00:00.000Z'),
    });

    const app = createApp({
      db,
      demoMode: false,
      appUrl: 'https://pos.coffeecue.id',
      now: () => new Date('2026-12-28T04:05:00.000Z'),
    });
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.ops1@coffeecue.id', password: 'OwnerPass2026!' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractSessionCookie(loginRes);

    // Save ALL A12 settings keys including previously blocked day_start_hour, session_minimum_minutes, session_round_up_minutes
    const a12Entries: Array<[string, unknown]> = [
      ['outlet_name', 'Coffee & Cue Commercial'],
      ['outlet_address', 'Jl. Penghibur No. 48'],
      ['receipt_width_mm', 80],
      ['service_bps', 800], // 8%
      ['tax_bps_fnb', 1200], // 12%
      ['tax_bps_hiburan', 1000],
      ['tax_bps_hiburan_khusus', 1500],
      ['cashier_max_discount_bps', 500], // 5% cashier max discount
      ['cash_variance_note_threshold', 15_000],
      ['open_time', '09:00'],
      ['close_time', '01:00'],
      ['day_start_hour', 6],
      ['session_minimum_minutes', 60],
      ['session_round_up_minutes', 15],
      ['holidays', ['2026-12-25']],
    ];
    for (const [key, value] of a12Entries) {
      const res = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ key, value }),
      });
      expect(res.status, `setting ${key} should be allowed`).toBe(200);
    }

    const getSettingsRes = await app.request('/api/v1/settings', {
      headers: { Cookie: cookie },
    });
    expect(getSettingsRes.status).toBe(200);
    const settingsBody = (await getSettingsRes.json()) as { settings: Record<string, unknown> };
    expect(settingsBody.settings.day_start_hour).toBe(6);
    expect(settingsBody.settings.session_minimum_minutes).toBe(60);
    expect(settingsBody.settings.session_round_up_minutes).toBe(15);

    // Push an order via /sync/push and verify dynamic 8% service + 12% PBJT F&B are applied!
    const orderId = randomUUID();
    const mut1 = randomUUID();
    const mut2 = randomUUID();
    const nowIso = '2026-12-28T04:00:00.000Z';
    const orderCreatePayload = {
      orderId,
      shiftId,
      type: 'dine_in',
      items: [{ id: randomUUID(), menuItemId: menuId, qty: 1 }],
    };
    const discountPayload = { orderId, discount: 7_000, reason: 'Promo' };
    const pushRes = await app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
        'X-Device-Time': nowIso,
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId: mut1,
            seq: 1,
            type: 'order.create',
            actorUserId: cashierId,
            actorProof: signActorProof(cashierProofKey, {
              mutationId: mut1,
              seq: 1,
              type: 'order.create',
              actorUserId: cashierId,
              occurredAt: nowIso,
              payload: orderCreatePayload,
            }),
            occurredAt: nowIso,
            payload: orderCreatePayload,
          },
          {
            // 7% discount (Rp 7.000) exceeds configured cashier_max_discount_bps = 500 (5% = Rp 5.000)
            mutationId: mut2,
            seq: 2,
            type: 'order.applyDiscount',
            actorUserId: cashierId,
            actorProof: signActorProof(cashierProofKey, {
              mutationId: mut2,
              seq: 2,
              type: 'order.applyDiscount',
              actorUserId: cashierId,
              occurredAt: nowIso,
              payload: discountPayload,
            }),
            occurredAt: nowIso,
            payload: discountPayload,
          },
        ],
      }),
    });
    expect(pushRes.status).toBe(200);
    const pushJson = (await pushRes.json()) as {
      results: Array<{ status: string; error?: { code: string } }>;
    };
    expect(pushJson.results[0]?.status).toBe('applied');
    expect(pushJson.results[1]?.status).toBe('rejected');
    expect(pushJson.results[1]?.error?.code).toBe('DISCOUNT_NEEDS_APPROVAL');

    const [createdOrder] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(createdOrder?.subtotal).toBe(100_000);
    expect(createdOrder?.service).toBe(8_000); // 8% of 100,000
    expect(createdOrder?.tax).toBe(12_960); // 12% of (100,000 + 8,000)
    expect(createdOrder?.total).toBe(120_960);
  });

  it('OPS-02: bootstrapProductionDatabase seeds settings + initial owner idempotently for DEMO_MODE=false', async () => {
    const { db } = await createCleanDb();
    const first = await bootstrapProductionDatabase(db, {
      ownerEmail: 'bos@coffeecue.id',
      ownerPassword: 'CommercialPassword2026!',
      ownerName: 'Bos Makassar',
      ownerPin: '7788',
    });
    expect(first.settingsSeeded).toBe(true);
    expect(first.ownerCreated).toBe(true);
    expect(first.ownerEmail).toBe('bos@coffeecue.id');

    const second = await bootstrapProductionDatabase(db, {
      ownerEmail: 'other@coffeecue.id',
      ownerPassword: 'AnotherPassword2026!',
    });
    expect(second.settingsSeeded).toBe(false);
    expect(second.ownerCreated).toBe(false);
    expect(second.usersExisting).toBe(1);

    const app = createApp({ db, demoMode: false, appUrl: 'https://pos.coffeecue.id' });
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bos@coffeecue.id', password: 'CommercialPassword2026!' }),
    });
    expect(loginRes.status).toBe(200);
  });

  it('OPS-03: POST /tables/:id/end preserves F&B items, discount, and locked package fee', async () => {
    const { db } = await createCleanDb();
    const ownerId = randomUUID();
    const deviceId = randomUUID();
    const tableId = randomUUID();
    const shiftId = randomUUID();
    const orderId = randomUUID();
    const sessionId = randomUUID();
    const menuId = randomUUID();
    const deviceToken = 'cc_ops03_dev';

    await db.insert(users).values({
      id: ownerId,
      name: 'Owner Ops3',
      role: 'owner',
      email: 'owner.ops3@coffeecue.id',
      passwordHash: hashSecretScrypt('OwnerPass2026!'),
      pinProofSalt: 's3',
      pinVerifier: hashSecretScrypt('1122', 's3'),
      pinProofKey: 'pk3',
      active: true,
    });
    await db.insert(devices).values({
      id: deviceId,
      name: 'POS #3',
      tokenHash: hashToken(deviceToken),
      lastSeq: 0,
      createdBy: ownerId,
    });
    await db.insert(playTables).values({
      id: tableId,
      code: 'B-01',
      type: 'regular',
      taxCategory: 'hiburan',
      active: true,
      version: 1,
    });
    await db.insert(ratePlans).values({
      id: randomUUID(),
      name: 'All Day Reg',
      tableType: 'regular',
      dayType: 'all',
      startTime: '00:00',
      endTime: '23:59',
      pricePerHour: 60_000,
      version: 1,
    });
    await db.insert(menuItems).values({
      id: menuId,
      category: 'Kopi Signature',
      name: 'Americano',
      price: 30_000,
      taxCategory: 'fnb',
      active: true,
      version: 1,
    });
    await db.insert(shifts).values({
      id: shiftId,
      userId: ownerId,
      deviceId,
      openingCash: 100_000,
      openedAt: new Date('2026-12-28T03:00:00.000Z'),
    });
    await db.insert(orders).values({
      id: orderId,
      shiftId,
      deviceId,
      type: 'table_play',
      status: 'open',
      subtotal: 150_000,
      discount: 10_000,
      discountReason: 'Promo Member',
      service: 7_000,
      tax: 14_700,
      total: 161_700,
      taxBreakdown: [],
      receiptToken: 'OPS03TOKEN01',
      createdAt: new Date('2026-12-28T04:00:00.000Z'),
    });
    await db.insert(orderItems).values({
      id: randomUUID(),
      orderId,
      menuItemId: menuId,
      nameSnapshot: 'Americano',
      qty: 1,
      unitPrice: 30_000,
      unitCost: 8_000,
      taxCategory: 'fnb',
      status: 'active',
    });
    await db.insert(tableSessions).values({
      id: sessionId,
      tableId,
      orderId,
      taxCategory: 'hiburan',
      startedAt: new Date('2026-12-28T04:00:00.000Z'),
      plannedMinutes: 120,
      amount: 120_000, // Locked 2h package
      rateBreakdown: [{ label: 'All Day Reg', minutes: 120, amount: 120_000 }],
    });

    const app = createApp({
      db,
      demoMode: false,
      now: () => new Date('2026-12-28T04:20:00.000Z'), // Ended early at 20m -> package fee 120k stays locked
    });

    const endRes = await app.request(`/api/v1/tables/${tableId}/end`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
      },
    });
    expect(endRes.status).toBe(200);
    const endJson = (await endRes.json()) as { amount: number; orderTotal: number };
    expect(endJson.amount).toBe(120_000);

    const [updatedOrder] = await db.select().from(orders).where(eq(orders.id, orderId));
    // Subtotal MUST include both 120,000 billiard package AND 30,000 Americano F&B!
    expect(updatedOrder?.subtotal).toBe(150_000);
    expect(updatedOrder?.discount).toBe(10_000);
    expect(updatedOrder?.total).toBe(endJson.orderTotal);
  });

  it('SEC-NEW-01..05: XFF rightmost IP rate limit, CSRF Origin block, session invalidation, owner guard, PIN proofKey rotation, and /tables auth', async () => {
    const { db } = await createCleanDb();
    const ownerId = randomUUID();
    const inactiveOwnerId = randomUUID();
    const kitchenId = randomUUID();
    const staffId = randomUUID();
    const tableId = randomUUID();
    const deviceId = randomUUID();
    const deviceToken = 'cc_secnew_dev';

    await db.insert(users).values([
      {
        id: ownerId,
        name: 'Active Owner',
        role: 'owner',
        email: 'active.owner@coffeecue.id',
        passwordHash: hashSecretScrypt('OldPassword2026!'),
        pinProofSalt: 's-ao',
        pinVerifier: hashSecretScrypt('1122', 's-ao'),
        pinProofKey: 'ao-pk',
        active: true,
      },
      {
        id: inactiveOwnerId,
        name: 'Former Owner',
        role: 'owner',
        email: 'former.owner@coffeecue.id',
        passwordHash: hashSecretScrypt('OldPassword2026!'),
        active: false,
      },
      {
        id: kitchenId,
        name: 'Kitchen Staff',
        role: 'kitchen',
        email: null,
        pinProofSalt: 's-k',
        pinVerifier: hashSecretScrypt('5566', 's-k'),
        pinProofKey: 'k-pk',
        active: true,
      },
      {
        id: staffId,
        name: 'Cashier Staff',
        role: 'cashier',
        email: null,
        pinProofSalt: 's-st',
        pinVerifier: hashSecretScrypt('3344', 's-st'),
        pinProofKey: 'original-proof-key',
        active: true,
      },
    ]);
    await db.insert(devices).values({
      id: deviceId,
      name: 'POS SecNew',
      tokenHash: hashToken(deviceToken),
      lastSeq: 0,
      createdBy: ownerId,
    });
    await db.insert(playTables).values({
      id: tableId,
      code: 'B-99',
      type: 'regular',
      taxCategory: 'hiburan',
      active: true,
      version: 1,
    });
    await db.insert(settings).values({
      key: 'internal_secret_key',
      value: 'must-not-leak',
      version: 5,
    });

    const app = createApp({
      db,
      demoMode: false,
      appUrl: 'https://pos.coffeecue.id',
      authIpRateLimitMax: 2,
      trustProxy: true,
    });

    // SEC-NEW-05a: GET /api/v1/tables requires auth
    expect((await app.request('/api/v1/tables')).status).toBe(401);
    expect(
      (await app.request('/api/v1/tables', { headers: { 'X-Device-Token': deviceToken } })).status
    ).toBe(200);

    // SEC-NEW-05c: /sync/pull filters non-allowlisted settings
    const pullRes = await app.request('/api/v1/sync/pull?cursor=0', {
      headers: { 'X-Device-Token': deviceToken },
    });
    expect(pullRes.status).toBe(200);
    const pullJson = (await pullRes.json()) as { changes: { settings: Array<{ key: string }> } };
    expect(pullJson.changes.settings.some((s) => s.key === 'internal_secret_key')).toBe(false);

    // SEC-NEW-05b: kitchen role cannot operate billiard tables
    const kitchenPinRes = await app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '10.0.0.1',
        'X-Device-Token': deviceToken,
      },
      body: JSON.stringify({ userId: kitchenId, pin: '5566' }),
    });
    expect(kitchenPinRes.status).toBe(200);
    const kitchenToken = ((await kitchenPinRes.json()) as { token: string }).token;
    const kitchenTableRes = await app.request(`/api/v1/tables/${tableId}/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kitchenToken}`,
      },
    });
    expect(kitchenTableRes.status).toBe(403);

    // Login active owner
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.2' },
      body: JSON.stringify({ email: 'active.owner@coffeecue.id', password: 'OldPassword2026!' }),
    });
    expect(loginRes.status).toBe(200);
    const oldCookie = extractSessionCookie(loginRes);

    // SEC-NEW-03: Cookie-authenticated POST from foreign Origin is rejected 403
    const csrfRes = await app.request('/api/v1/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/plain',
        Cookie: oldCookie,
        Origin: 'https://attacker.example',
      },
      body: JSON.stringify({ key: 'outlet_name', value: 'Hacked' }),
    });
    expect(csrfRes.status).toBe(403);

    // SEC-NEW-04a: Last ACTIVE owner cannot demote self even when an INACTIVE owner row exists
    const demoteRes = await app.request(`/api/v1/users/${ownerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: oldCookie,
        Origin: 'https://pos.coffeecue.id',
      },
      body: JSON.stringify({ role: 'cashier' }),
    });
    expect(demoteRes.status).toBe(422);

    // SEC-NEW-04b: Resetting staff PIN rotates pinProofKey AND writes user.update audit log
    const resetPinRes = await app.request(`/api/v1/users/${staffId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: oldCookie,
        Origin: 'https://pos.coffeecue.id',
      },
      body: JSON.stringify({ pin: '9988' }),
    });
    expect(resetPinRes.status).toBe(200);
    const [updatedStaff] = await db.select().from(users).where(eq(users.id, staffId));
    expect(updatedStaff?.pinProofKey).not.toBe('original-proof-key');
    const auditRows = await db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.entityId, staffId));
    expect(auditRows.some((a) => a.action === 'user.update')).toBe(true);

    // SEC-NEW-04c: Changing password invalidates old session cookie & issues fresh valid cookie
    const changePwRes = await app.request('/api/v1/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: oldCookie,
        Origin: 'https://pos.coffeecue.id',
        'X-Forwarded-For': '10.0.0.3',
      },
      body: JSON.stringify({
        currentPassword: 'OldPassword2026!',
        newPassword: 'NewPassword2026!',
      }),
    });
    expect(changePwRes.status).toBe(200);
    const refreshedCookie = extractSessionCookie(changePwRes);
    expect(refreshedCookie).not.toBe('');
    expect((await app.request('/api/v1/auth/me', { headers: { Cookie: oldCookie } })).status).toBe(401);
    expect(
      (await app.request('/api/v1/auth/me', { headers: { Cookie: refreshedCookie } })).status
    ).toBe(200);

    // Logout invalidates the refreshed cookie too
    const logoutRes = await app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: refreshedCookie,
        Origin: 'https://pos.coffeecue.id',
      },
    });
    expect(logoutRes.status).toBe(204);
    expect(
      (await app.request('/api/v1/auth/me', { headers: { Cookie: refreshedCookie } })).status
    ).toBe(401);

    // SEC-NEW-01: Spoofing leftmost X-Forwarded-For cannot bypass rate limiter (rightmost proxy IP counts)
    const r1 = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '1.1.1.1, 203.0.113.9' },
      body: JSON.stringify({ email: 'nobody@coffeecue.id', password: 'WrongPassword1!' }),
    });
    const r2 = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '2.2.2.2, 203.0.113.9' },
      body: JSON.stringify({ email: 'nobody@coffeecue.id', password: 'WrongPassword1!' }),
    });
    const r3 = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '3.3.3.3, 203.0.113.9' },
      body: JSON.stringify({ email: 'nobody@coffeecue.id', password: 'WrongPassword1!' }),
    });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);
  });
});
