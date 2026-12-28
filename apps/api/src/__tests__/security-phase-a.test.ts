import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@coffee-and-cue/db';
import { devices, playTables, settings, shifts, users } from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken } from '../crypto.js';
import { RealtimeEventBus } from '../realtime.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

interface SecFixture {
  db: AppDb;
  app: ReturnType<typeof createApp>;
  ownerId: string;
  managerId: string;
  noPinUserId: string;
  tableId: string;
  deviceToken: string;
  ownerCookie: string;
  managerCookie: string;
  ownerToken: string;
  realtimeBus: RealtimeEventBus;
}

async function setupSecFixture(opts?: {
  demoMode?: boolean;
  appUrl?: string;
  authIpRateLimitMax?: number;
}): Promise<SecFixture> {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const ownerId = randomUUID();
  const managerId = randomUUID();
  const noPinUserId = randomUUID();
  const deviceId = randomUUID();
  const deviceToken = 'cc_sec_test_device_token';
  const tableId = randomUUID();

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner Sec',
      role: 'owner',
      email: 'owner.sec@coffeecue.id',
      passwordHash: hashSecretScrypt('StrongPass2026!'),
      pinProofSalt: 'salt-o',
      pinVerifier: hashSecretScrypt('1122', 'salt-o'),
      pinProofKey: 'owner-pk',
      active: true,
    },
    {
      id: managerId,
      name: 'Manager Sec',
      role: 'manager',
      email: 'manager.sec@coffeecue.id',
      passwordHash: null, // Intentionally null to test DEMO_MODE=false fail-closed
      pinProofSalt: 'salt-m',
      pinVerifier: hashSecretScrypt('2233', 'salt-m'),
      pinProofKey: 'manager-pk',
      active: true,
    },
    {
      id: noPinUserId,
      name: 'No Pin Cashier',
      role: 'cashier',
      email: null,
      pinProofSalt: 'salt-np',
      pinVerifier: null, // Intentionally null to test SEC-04 fail-closed PIN
      pinProofKey: 'np-pk',
      active: true,
    },
  ]);

  await db.insert(devices).values({
    id: deviceId,
    name: 'POS Sec 01',
    tokenHash: hashToken(deviceToken),
    lastSeq: 0,
    createdBy: ownerId,
  });

  await db.insert(playTables).values({
    id: tableId,
    code: 'S1',
    type: 'regular',
    taxCategory: 'hiburan',
    active: true,
  });

  const realtimeBus = new RealtimeEventBus();
  const app = createApp({
    db,
    sessionSecret: 'sec-test-secret-key-32-chars-min',
    realtimeBus,
    demoMode: opts?.demoMode ?? true,
    appUrl: opts?.appUrl ?? 'https://app.coffeecue.id',
    authIpRateLimitMax: opts?.authIpRateLimitMax ?? 60,
  });

  const ownerLogin = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner.sec@coffeecue.id', password: 'StrongPass2026!' }),
  });
  const ownerCookie = (ownerLogin.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const ownerToken = ((await ownerLogin.json()) as { token: string }).token;

  let managerCookie = '';
  if (opts?.demoMode !== false) {
    const mgrLogin = await app.request('/api/v1/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'manager' }),
    });
    managerCookie = (mgrLogin.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  }

  return {
    db,
    app,
    ownerId,
    managerId,
    noPinUserId,
    tableId,
    deviceToken,
    ownerCookie,
    managerCookie,
    ownerToken,
    realtimeBus,
  };
}

describe('Batch 3 — Phase A Commercial Security Hardening (SEC-01..SEC-06)', () => {
  let ctx: SecFixture;

  beforeEach(async () => {
    ctx = await setupSecFixture();
  });

  it('SEC-01 & SEC-03: blocks unauthenticated table actions, /tables/live, /events, enforces open shift & SSE cap', async () => {
    // Unauthenticated requests must be rejected with 401
    expect(
      (
        await ctx.app.request(`/api/v1/tables/${ctx.tableId}/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
      ).status
    ).toBe(401);
    expect(
      (
        await ctx.app.request(`/api/v1/tables/${ctx.tableId}/move`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ toTableId: randomUUID() }),
        })
      ).status
    ).toBe(401);
    expect(
      (
        await ctx.app.request(`/api/v1/tables/${ctx.tableId}/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
      ).status
    ).toBe(401);
    expect((await ctx.app.request('/api/v1/tables/live')).status).toBe(401);
    expect((await ctx.app.request('/api/v1/events')).status).toBe(401);

    // Authenticated start without an open shift MUST fail with 422 SHIFT_NOT_OPEN (no auto-create fallback)
    const noShiftRes = await ctx.app.request(`/api/v1/tables/${ctx.tableId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
    });
    expect(noShiftRes.status).toBe(422);
    expect(((await noShiftRes.json()) as { error: { code: string } }).error.code).toBe('SHIFT_NOT_OPEN');
    const shiftCount = await ctx.db.select().from(shifts);
    expect(shiftCount).toHaveLength(0);

    // Paired POS device receives cc_device_session cookie on /sync/pull and can access /tables/live
    const pullRes = await ctx.app.request('/api/v1/sync/pull?cursor=0', {
      headers: { 'X-Device-Token': ctx.deviceToken },
    });
    expect(pullRes.status).toBe(200);
    const devCookie = (pullRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    expect(devCookie).toContain('cc_device_session=');

    const liveByDevCookie = await ctx.app.request('/api/v1/tables/live', {
      headers: { Cookie: devCookie },
    });
    expect(liveByDevCookie.status).toBe(200);

    // SSE connection cap returns 429 RATE_LIMITED when >= 100 active subscribers
    const unsubs: Array<() => void> = [];
    for (let i = 0; i < 100; i++) {
      unsubs.push(ctx.realtimeBus.subscribe(() => {}));
    }
    try {
      const capRes = await ctx.app.request('/api/v1/events', {
        headers: { Cookie: ctx.ownerCookie },
      });
      expect(capRes.status).toBe(429);
    } finally {
      for (const u of unsubs) u();
    }
  });

  it('SEC-02: isolates Cookie auth per request without closure race conditions', async () => {
    const [ownerRes, mgrRes, anonRes] = await Promise.all([
      ctx.app.request('/api/v1/users', { headers: { Cookie: ctx.ownerCookie } }),
      ctx.app.request('/api/v1/users', { headers: { Cookie: ctx.managerCookie } }),
      ctx.app.request('/api/v1/users'),
    ]);
    expect(ownerRes.status).toBe(200);
    expect(mgrRes.status).toBe(403);
    expect(anonRes.status).toBe(401);
  });

  it('SEC-04: fails closed on null pinVerifier, hashes with scrypt, disables demo password fallback in prod, and supports change-password', async () => {
    // Null pinVerifier must reject with 401 (even with valid paired device token)
    const nullPinRes = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.deviceToken },
      body: JSON.stringify({ userId: ctx.noPinUserId, pin: '1234' }),
    });
    expect(nullPinRes.status).toBe(401);

    // Created staff PIN is stored with scrypt$ prefix
    const createRes = await ctx.app.request('/api/v1/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
      body: JSON.stringify({ name: 'Scrypt Staff', role: 'cashier', pin: '7890' }),
    });
    expect(createRes.status).toBe(201);
    const createdId = ((await createRes.json()) as { user: { id: string } }).user.id;
    const [dbUser] = await ctx.db.select().from(users).where(eq(users.id, createdId)).limit(1);
    expect(dbUser?.pinVerifier?.startsWith('scrypt$')).toBe(true);

    // DEMO_MODE=false blocks CoffeeCue2026! fallback when passwordHash is null
    const prodCtx = await setupSecFixture({ demoMode: false });
    const fallbackRes = await prodCtx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'manager.sec@coffeecue.id', password: 'CoffeeCue2026!' }),
    });
    expect(fallbackRes.status).toBe(401);

    // Owner changes password via /api/v1/auth/change-password
    const chgRes = await ctx.app.request('/api/v1/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
      body: JSON.stringify({ currentPassword: 'StrongPass2026!', newPassword: 'NewSecurePass2027!' }),
    });
    expect(chgRes.status).toBe(200);

    const oldLogin = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.sec@coffeecue.id', password: 'StrongPass2026!' }),
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner.sec@coffeecue.id', password: 'NewSecurePass2027!' }),
    });
    expect(newLogin.status).toBe(200);
  });

  it('SEC-05: enforces settings key allowlist and never leaks secret keys from GET /settings', async () => {
    // Seed a legacy secret row directly in settings table to ensure GET filters it out
    await ctx.db.insert(settings).values({
      key: 'user_password_hashes',
      value: { leaked: 'secret-hash' },
      version: 1,
    });

    const getSettingsRes = await ctx.app.request('/api/v1/settings', {
      headers: { Cookie: ctx.managerCookie },
    });
    expect(getSettingsRes.status).toBe(200);
    const settingsBody = (await getSettingsRes.json()) as { settings: Record<string, unknown> };
    expect(settingsBody.settings.user_password_hashes).toBeUndefined();

    const badPutRes = await ctx.app.request('/api/v1/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
      body: JSON.stringify({ key: 'user_password_hashes', value: { hacked: true } }),
    });
    expect(badPutRes.status).toBe(400);

    const goodPutRes = await ctx.app.request('/api/v1/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
      body: JSON.stringify({ key: 'outlet_name', value: 'Coffee & Cue Verified' }),
    });
    expect(goodPutRes.status).toBe(200);
  });

  it('SEC-06: validates /auth/me cookie auth, Secure cookie on HTTPS, CORS origin lock, imageUrl XSS filter & IP rate limit', async () => {
    // /auth/me via HttpOnly cookie only
    const meRes = await ctx.app.request('/api/v1/auth/me', {
      headers: { Cookie: ctx.ownerCookie },
    });
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { user: { role: string } }).user.role).toBe('owner');

    // Secure flag added when X-Forwarded-Proto: https
    const httpsLogin = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ email: 'owner.sec@coffeecue.id', password: 'StrongPass2026!' }),
    });
    expect(httpsLogin.headers.get('set-cookie')).toContain('Secure');

    // CORS allows APP_URL origin and blocks untrusted evil origin
    const goodCors = await ctx.app.request('/api/v1/health', {
      headers: { Origin: 'https://app.coffeecue.id' },
    });
    expect(goodCors.headers.get('access-control-allow-origin')).toBe('https://app.coffeecue.id');

    const badCors = await ctx.app.request('/api/v1/health', {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(badCors.headers.get('access-control-allow-origin')).not.toBe('https://evil.example.com');

    // Strict imageUrl validation rejects javascript: and data:image/svg+xml
    for (const badImg of [
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zy8+',
      'data:text/html;base64,PGh0bWw+',
    ]) {
      const badMenu = await ctx.app.request('/api/v1/menu-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
        body: JSON.stringify({
          category: 'Kopi Signature',
          name: 'XSS Menu',
          price: 25000,
          imageUrl: badImg,
        }),
      });
      expect(badMenu.status).toBe(400);
    }

    const okMenu = await ctx.app.request('/api/v1/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ctx.ownerCookie },
      body: JSON.stringify({
        category: 'Kopi Signature',
        name: 'Safe Image Menu',
        price: 25000,
        imageUrl: '/images/v2/hero-iced-palm-latte.jpg',
      }),
    });
    expect(okMenu.status).toBe(201);

    // Per-IP rate limiter returns 429 when limit exceeded
    const tightCtx = await setupSecFixture({ authIpRateLimitMax: 3 });
    for (let i = 0; i < 3; i++) {
      await tightCtx.app.request('/api/v1/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.55' },
        body: JSON.stringify({ userId: tightCtx.noPinUserId, pin: '1234' }),
      });
    }
    const blockedRes = await tightCtx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.55' },
      body: JSON.stringify({ userId: tightCtx.noPinUserId, pin: '1234' }),
    });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
  });
});
