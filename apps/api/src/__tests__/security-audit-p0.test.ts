import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from '@coffee-and-cue/db';
import { devices, users } from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signSessionToken } from '../crypto.js';
import { parseAppEnv } from '../env.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function setupP0SecurityFixture() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const ownerId = randomUUID();
  const managerId = randomUUID();
  const device1Id = randomUUID();
  const device2Id = randomUUID();
  const device1Token = 'cc_p0_device_token_01';
  const device2Token = 'cc_p0_device_token_02';
  const sessionSecret = 'p0-regression-test-secret-key-at-least-32-chars';

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner P0',
      role: 'owner',
      email: 'owner.p0@coffeecue.id',
      passwordHash: hashSecretScrypt('StrongOwnerPass2026!'),
      pinProofSalt: 'salt-owner-p0',
      pinVerifier: hashSecretScrypt('1122', 'salt-owner-p0'),
      pinProofKey: 'owner-proof-key-p0',
      active: true,
      sessionVersion: 1,
    },
    {
      id: managerId,
      name: 'Manager P0',
      role: 'manager',
      email: 'manager.p0@coffeecue.id',
      passwordHash: hashSecretScrypt('StrongMgrPass2026!'),
      pinProofSalt: 'salt-mgr-p0',
      pinVerifier: hashSecretScrypt('2233', 'salt-mgr-p0'),
      pinProofKey: 'mgr-proof-key-p0',
      active: true,
      sessionVersion: 1,
    },
  ]);

  await db.insert(devices).values([
    {
      id: device1Id,
      name: 'POS 01',
      tokenHash: hashToken(device1Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
    {
      id: device2Id,
      name: 'POS 02',
      tokenHash: hashToken(device2Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
  ]);

  const app = createApp({
    db,
    sessionSecret,
    demoMode: false,
    appUrl: 'https://app.coffeecue.id',
  });

  const loginRes = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner.p0@coffeecue.id', password: 'StrongOwnerPass2026!' }),
  });
  const ownerToken = ((await loginRes.json()) as { token: string }).token;

  return {
    db,
    app,
    ownerId,
    managerId,
    device1Token,
    device2Token,
    sessionSecret,
    ownerToken,
  };
}

describe('Security Audit Batch P0 Regressions (F-01, F-02, F-11, F-14)', () => {
  it('F-01: /auth/pin requires verified device token, blocks cross-device lockout bypass, and cannot access Admin APIs', async () => {
    const ctx = await setupP0SecurityFixture();

    // Missing or invalid device token must be rejected 401
    const noDevice = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: ctx.ownerId, pin: '1122' }),
    });
    expect(noDevice.status).toBe(401);

    const fakeDevice = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': 'unregistered-device' },
      body: JSON.stringify({ userId: ctx.ownerId, pin: '1122' }),
    });
    expect(fakeDevice.status).toBe(401);

    // Valid PIN on registered device succeeds, but minted token is pos_pin scoped and rejected on Admin APIs
    const okPin = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({ userId: ctx.ownerId, pin: '1122' }),
    });
    expect(okPin.status).toBe(200);
    const { token: pinToken } = (await okPin.json()) as { token: string };

    const adminUsersRes = await ctx.app.request('/api/v1/users', {
      headers: { Authorization: `Bearer ${pinToken}` },
    });
    expect(adminUsersRes.status).toBe(403);

    const adminSettingsRes = await ctx.app.request('/api/v1/settings', {
      headers: { Authorization: `Bearer ${pinToken}` },
    });
    expect(adminSettingsRes.status).toBe(403);

    // Rotating registered devices cannot bypass global 5-attempt lockout on target userId
    for (let i = 0; i < 4; i++) {
      const dev = i % 2 === 0 ? ctx.device1Token : ctx.device2Token;
      const failRes = await ctx.app.request('/api/v1/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Token': dev },
        body: JSON.stringify({ userId: ctx.managerId, pin: '9999' }),
      });
      expect(failRes.status).toBe(401);
    }

    const fifthAcrossOtherDevice = await ctx.app.request('/api/v1/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device2Token },
      body: JSON.stringify({ userId: ctx.managerId, pin: '9999' }),
    });
    expect(fifthAcrossOtherDevice.status).toBe(429);
  });

  it('F-02 & F-11: production env fails closed on DEMO_MODE, rejects placeholder SESSION_SECRET, and requires numeric sv claim', async () => {
    const validProdSecret = '9f3c7e1a5b8d2f4a6c0e8b1d3f5a7c9e2b4d6f8a0c1e3b5d';

    // Default DEMO_MODE in production must be false
    const prodDefaults = parseAppEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://coffeecue:pass@postgres:5432/coffeecue',
      SESSION_SECRET: validProdSecret,
    });
    expect(prodDefaults.DEMO_MODE).toBe(false);

    // DEMO_MODE=true in production is rejected unless ALLOW_PRODUCTION_DEMO=true
    expect(() =>
      parseAppEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://coffeecue:pass@postgres:5432/coffeecue',
        SESSION_SECRET: validProdSecret,
        DEMO_MODE: 'true',
      })
    ).toThrow(/DEMO_MODE/);

    // .env.example placeholder and short (<32 char) secrets are rejected
    expect(() =>
      parseAppEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://coffeecue:pass@postgres:5432/coffeecue',
        SESSION_SECRET: 'change-me-to-a-strong-random-secret-32chars',
      })
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      parseAppEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://coffeecue:pass@postgres:5432/coffeecue',
        SESSION_SECRET: 'only-20-chars-long!!',
      })
    ).toThrow(/SESSION_SECRET/);

    // Session token omitting `sv` must be rejected 401
    const ctx = await setupP0SecurityFixture();
    const tokenWithoutSv = signSessionToken(ctx.sessionSecret, {
      userId: ctx.ownerId,
      role: 'owner',
      exp: Date.now() + 60_000,
    });
    const noSvRes = await ctx.app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${tokenWithoutSv}` },
    });
    expect(noSvRes.status).toBe(401);
  });

  it('F-14: PIN reset, role change, and deactivation bump sessionVersion and rotate proof keys on deactivation', async () => {
    const ctx = await setupP0SecurityFixture();

    const mgrLoginRes = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'manager.p0@coffeecue.id', password: 'StrongMgrPass2026!' }),
    });
    expect(mgrLoginRes.status).toBe(200);
    const mgrTokenBeforePinReset = ((await mgrLoginRes.json()) as { token: string }).token;

    // Reset manager PIN -> must invalidate existing session token
    const pinResetRes = await ctx.app.request(`/api/v1/users/${ctx.managerId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin: '7788' }),
    });
    expect(pinResetRes.status).toBe(200);

    const staleAfterPinReset = await ctx.app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${mgrTokenBeforePinReset}` },
    });
    expect(staleAfterPinReset.status).toBe(401);

    // Re-login manager, then demote role -> must invalidate session token
    const mgrLogin2 = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'manager.p0@coffeecue.id', password: 'StrongMgrPass2026!' }),
    });
    const mgrTokenBeforeRoleChange = ((await mgrLogin2.json()) as { token: string }).token;

    const roleChangeRes = await ctx.app.request(`/api/v1/users/${ctx.managerId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'cashier' }),
    });
    expect(roleChangeRes.status).toBe(200);

    const staleAfterRoleChange = await ctx.app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${mgrTokenBeforeRoleChange}` },
    });
    expect(staleAfterRoleChange.status).toBe(401);

    // Deactivation rotates pinProofKey & pinProofSalt immediately
    const [beforeDeactivate] = await ctx.db
      .select()
      .from(users)
      .where(eq(users.id, ctx.managerId))
      .limit(1);

    const deactivateRes = await ctx.app.request(`/api/v1/users/${ctx.managerId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ active: false }),
    });
    expect(deactivateRes.status).toBe(200);

    const [afterDeactivate] = await ctx.db
      .select()
      .from(users)
      .where(eq(users.id, ctx.managerId))
      .limit(1);

    expect(afterDeactivate?.pinProofKey).not.toBe(beforeDeactivate?.pinProofKey);
    expect(afterDeactivate?.pinProofSalt).not.toBe(beforeDeactivate?.pinProofSalt);
  });
});
