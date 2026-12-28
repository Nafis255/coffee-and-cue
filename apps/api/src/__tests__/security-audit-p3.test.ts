import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from '@coffee-and-cue/db';
import { devices, menuItems, orders, ratePlans, shifts, users } from '@coffee-and-cue/db';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signActorProof, signSessionToken } from '../crypto.js';
import { csvEscape } from '../routes/reports.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function setupP3Fixture(opts?: {
  trustProxy?: boolean;
  authIpRateLimitMax?: number;
  ipRateLimitMax?: number;
}) {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const nowRef = { current: new Date('2026-12-28T06:00:00.000Z') };
  const sessionSecret = 'p3-security-regression-secret-key-32-chars';
  const app = createApp({
    db,
    sessionSecret,
    demoMode: false,
    appUrl: 'https://pos.coffeecue.id',
    now: () => nowRef.current,
    trustProxy: opts?.trustProxy ?? false,
    authIpRateLimitMax: opts?.authIpRateLimitMax ?? 60,
    ipRateLimitMax: opts?.ipRateLimitMax ?? 300,
  });

  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const ownerProofKey = 'p3-owner-proof-key';
  const cashierProofKey = 'p3-cashier-proof-key';
  const device1Id = randomUUID();
  const device2Id = randomUUID();
  const device1Token = 'cc_p3_dev1_token';
  const device2Token = 'cc_p3_dev2_token';
  const shiftId = randomUUID();
  const menuId = randomUUID();

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner P3',
      role: 'owner',
      email: 'owner@p3.local',
      passwordHash: hashSecretScrypt('OwnerPass2026!'),
      pinProofSalt: 's-p3-own',
      pinProofKey: ownerProofKey,
      pinVerifier: hashSecretScrypt('1122', 's-p3-own'),
      sessionVersion: 1,
      active: true,
    },
    {
      id: cashierId,
      name: 'Cashier P3',
      role: 'cashier',
      pinProofSalt: 's-p3-cas',
      pinProofKey: cashierProofKey,
      pinVerifier: hashSecretScrypt('3344', 's-p3-cas'),
      sessionVersion: 1,
      active: true,
    },
  ]);

  await db.insert(devices).values([
    {
      id: device1Id,
      name: 'POS P3 #1',
      tokenHash: hashToken(device1Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
    {
      id: device2Id,
      name: 'POS P3 #2',
      tokenHash: hashToken(device2Token),
      lastSeq: 0,
      createdBy: ownerId,
    },
  ]);

  await db.insert(shifts).values({
    id: shiftId,
    userId: cashierId,
    deviceId: device1Id,
    openedAt: new Date('2026-12-28T03:00:00.000Z'),
    openingCash: 200_000,
  });

  await db.insert(menuItems).values({
    id: menuId,
    category: 'Kopi Signature',
    name: '=CMD("calc") Latte',
    price: 35_000,
    taxCategory: 'fnb',
    active: true,
  });

  await db.insert(ratePlans).values({
    id: randomUUID(),
    name: 'Regular All Day',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 45_000,
  });

  return {
    db,
    app,
    nowRef,
    sessionSecret,
    ownerId,
    cashierId,
    ownerProofKey,
    cashierProofKey,
    device1Id,
    device2Id,
    device1Token,
    device2Token,
    shiftId,
    menuId,
  };
}

describe('Security Audit Batch P3 Regressions (F-22..F-29 & NV-01)', () => {
  it('F-22 & F-23: guards /auth/logout against stale/pos_pin tokens, rate-limits logout, and protects GET /rate-plans', async () => {
    const ctx = await setupP3Fixture({ authIpRateLimitMax: 4 });

    // F-23: GET /api/v1/rate-plans requires device or admin auth
    expect((await ctx.app.request('/api/v1/rate-plans')).status).toBe(401);
    expect(
      (
        await ctx.app.request('/api/v1/rate-plans', {
          headers: { 'X-Device-Token': ctx.device1Token },
        })
      ).status
    ).toBe(200);

    // Login owner -> receives valid session (sv=1)
    const loginRes = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://pos.coffeecue.id',
      },
      body: JSON.stringify({ email: 'owner@p3.local', password: 'OwnerPass2026!' }),
    });
    expect(loginRes.status).toBe(200);
    const { token: validToken } = (await loginRes.json()) as { token: string };

    // F-22a: Replayed/stale session token (sv=0) or pos_pin-scoped token MUST NOT bump sessionVersion
    const staleToken = signSessionToken(ctx.sessionSecret, {
      userId: ctx.ownerId,
      role: 'owner',
      exp: ctx.nowRef.current.getTime() + 60_000,
      sv: 0,
    });
    const posPinToken = signSessionToken(ctx.sessionSecret, {
      userId: ctx.ownerId,
      role: 'owner',
      exp: ctx.nowRef.current.getTime() + 60_000,
      sv: 1,
      scope: 'pos_pin',
    });

    const staleLogout = await ctx.app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staleToken}`,
      },
    });
    expect(staleLogout.status).toBe(204);

    const pinLogout = await ctx.app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${posPinToken}`,
      },
    });
    expect(pinLogout.status).toBe(204);

    // Original valid session MUST still be valid (sessionVersion stayed 1)
    const meStillValid = await ctx.app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(meStillValid.status).toBe(200);

    // Valid logout revokes active session (3rd auth hit: login + staleLogout + pinLogout + validLogout = 4)
    const validLogout = await ctx.app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validToken}`,
      },
    });
    expect(validLogout.status).toBe(204);
    expect(
      (
        await ctx.app.request('/api/v1/auth/me', {
          headers: { Authorization: `Bearer ${validToken}` },
        })
      ).status
    ).toBe(401);

    // F-22b: Next /auth/logout exceeds authIpRateLimitMax (4) -> 429 RATE_LIMITED
    const rateLimitedLogout = await ctx.app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(rateLimitedLogout.status).toBe(429);
  });

  it('F-24 & F-25: enforces strict CSRF (Origin/Sec-Fetch-Site/Referer/Content-Type) and handles malformed cookies safely', async () => {
    const ctx = await setupP3Fixture({ authIpRateLimitMax: 3 });

    // F-24a: Foreign Origin blocked even on unauthenticated /auth/login (login-CSRF)
    const foreignLogin = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ email: 'owner@p3.local', password: 'OwnerPass2026!' }),
    });
    expect(foreignLogin.status).toBe(403);

    // F-24b: Cross-site Sec-Fetch-Site blocked when Origin absent
    const crossSiteLogin = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify({ email: 'owner@p3.local', password: 'OwnerPass2026!' }),
    });
    expect(crossSiteLogin.status).toBe(403);

    // F-24c: Foreign Referer blocked when Origin absent
    const foreignReferer = await ctx.app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://evil.example/attack',
      },
    });
    expect(foreignReferer.status).toBe(403);

    // F-25a: Rate limiter runs BEFORE CSRF & cookie parsing -> 4th auth hit returns 429 even with malformed cookie
    const malformedAfterLimit = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'cc_session=%E0%A4%A',
      },
      body: JSON.stringify({ email: 'owner@p3.local', password: 'OwnerPass2026!' }),
    });
    expect(malformedAfterLimit.status).toBe(429);

    // Fresh fixture for non-JSON Content-Type & malformed cookie 401 (never 500)
    const ctx2 = await setupP3Fixture();
    const formPost = await ctx2.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=owner@p3.local&password=OwnerPass2026!',
    });
    expect(formPost.status).toBe(415);

    const malformedCookieMe = await ctx2.app.request('/api/v1/auth/me', {
      headers: { Cookie: 'cc_session=%E0%A4%A' },
    });
    expect(malformedCookieMe.status).toBe(401);
  });

  it('F-27: binds device.discard proof to real device.id + single-use server nonce and rejects literal current', async () => {
    const ctx = await setupP3Fixture();

    const chRes = await ctx.app.request('/api/v1/auth/devices/current/discard-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({}),
    });
    expect(chRes.status).toBe(200);
    const { deviceId, nonce } = (await chRes.json()) as { deviceId: string; nonce: string };
    expect(deviceId).toBe(ctx.device1Id);
    expect(nonce.length).toBeGreaterThanOrEqual(32);

    // Reject literal 'current' path param
    const currentProof = signActorProof(ctx.ownerProofKey, {
      mutationId: 'current',
      seq: 2,
      type: 'device.discard',
      actorUserId: ctx.ownerId,
      payload: { deviceId: 'current', nonce },
    });
    const literalCurrentRes = await ctx.app.request('/api/v1/auth/devices/current/discard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({
        discardedCount: 2,
        approverUserId: ctx.ownerId,
        approverProof: currentProof,
        nonce,
      }),
    });
    expect(literalCurrentRes.status).toBe(403);

    // Cross-device nonce misuse (device 2 tries to use device 1's nonce) fails 403 AND consumes nonce
    const crossProof = signActorProof(ctx.ownerProofKey, {
      mutationId: ctx.device2Id,
      seq: 2,
      type: 'device.discard',
      actorUserId: ctx.ownerId,
      payload: { deviceId: ctx.device2Id, nonce },
    });
    const crossRes = await ctx.app.request(`/api/v1/auth/devices/${ctx.device2Id}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device2Token },
      body: JSON.stringify({
        discardedCount: 2,
        approverUserId: ctx.ownerId,
        approverProof: crossProof,
        nonce,
      }),
    });
    expect(crossRes.status).toBe(403);

    // Even device 1 cannot replay the consumed nonce
    const replayProof = signActorProof(ctx.ownerProofKey, {
      mutationId: ctx.device1Id,
      seq: 2,
      type: 'device.discard',
      actorUserId: ctx.ownerId,
      payload: { deviceId: ctx.device1Id, nonce },
    });
    const replayRes = await ctx.app.request(`/api/v1/auth/devices/${ctx.device1Id}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({
        discardedCount: 2,
        approverUserId: ctx.ownerId,
        approverProof: replayProof,
        nonce,
      }),
    });
    expect(replayRes.status).toBe(403);

    // Fresh challenge + matching device.id succeeds
    const ch2Res = await ctx.app.request('/api/v1/auth/devices/current/discard-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({}),
    });
    const ch2 = (await ch2Res.json()) as { deviceId: string; nonce: string };
    const validProof = signActorProof(ctx.ownerProofKey, {
      mutationId: ch2.deviceId,
      seq: 1,
      type: 'device.discard',
      actorUserId: ctx.ownerId,
      payload: { deviceId: ch2.deviceId, nonce: ch2.nonce },
    });
    const okRes = await ctx.app.request(`/api/v1/auth/devices/${ch2.deviceId}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': ctx.device1Token },
      body: JSON.stringify({
        discardedCount: 1,
        approverUserId: ctx.ownerId,
        approverProof: validProof,
        nonce: ch2.nonce,
      }),
    });
    expect(okRes.status).toBe(200);
  });

  it('F-28 & F-29: neutralizes CSV formulas while preserving negative numbers, enforces >=24-char receiptToken & paid-only public receipt', async () => {
    // F-28: Unit check csvEscape
    expect(csvEscape('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(csvEscape('+cmd|\' /C calc\'!A0')).toBe("'+cmd|' /C calc'!A0");
    expect(csvEscape('-1+1')).toBe("'-1+1");
    expect(csvEscape('@SUM(1+1)')).toBe("'@SUM(1+1)");
    expect(csvEscape('\t=1+1')).toBe("'\t=1+1");
    expect(csvEscape('  =1+1')).toBe("'  =1+1");
    expect(csvEscape(-15000)).toBe('-15000');
    expect(csvEscape(0)).toBe('0');
    expect(csvEscape('Normal Coffee')).toBe('Normal Coffee');

    const ctx = await setupP3Fixture();
    const occurredAt = ctx.nowRef.current.toISOString();

    // F-29a: Sync rejects short/weak receiptToken (< 24 chars)
    const weakOrderId = randomUUID();
    const weakPayload = {
      orderId: weakOrderId,
      shiftId: ctx.shiftId,
      type: 'dine_in',
      receiptToken: 'short123',
      items: [{ id: randomUUID(), menuItemId: ctx.menuId, qty: 1 }],
    };
    const mWeak = randomUUID();
    const weakRes = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId: mWeak,
            seq: 1,
            type: 'order.create',
            actorUserId: ctx.cashierId,
            actorProof: signActorProof(ctx.cashierProofKey, {
              mutationId: mWeak,
              seq: 1,
              type: 'order.create',
              actorUserId: ctx.cashierId,
              occurredAt,
              payload: weakPayload,
            }),
            occurredAt,
            payload: weakPayload,
          },
        ],
      }),
    });
    const weakJson = (await weakRes.json()) as {
      results: Array<{ status: string; error?: { code: string } }>;
    };
    expect(weakJson.results[0]?.status).toBe('rejected');
    expect(weakJson.results[0]?.error?.code).toBe('VALIDATION_FAILED');

    // F-29b: Omitted receiptToken auto-generates >= 24-char URL-safe token; open order stays 404 on public receipt
    const okOrderId = randomUUID();
    const okPayload = {
      orderId: okOrderId,
      shiftId: ctx.shiftId,
      type: 'dine_in',
      items: [{ id: randomUUID(), menuItemId: ctx.menuId, qty: 1 }],
    };
    const mOk = randomUUID();
    const okCreateRes = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId: mOk,
            seq: 2,
            type: 'order.create',
            actorUserId: ctx.cashierId,
            actorProof: signActorProof(ctx.cashierProofKey, {
              mutationId: mOk,
              seq: 2,
              type: 'order.create',
              actorUserId: ctx.cashierId,
              occurredAt,
              payload: okPayload,
            }),
            occurredAt,
            payload: okPayload,
          },
        ],
      }),
    });
    const okCreateJson = (await okCreateRes.json()) as {
      results: Array<{ status: string; result?: { receiptToken: string; total: number } }>;
    };
    expect(okCreateJson.results[0]?.status).toBe('applied');
    const generatedToken = okCreateJson.results[0]?.result?.receiptToken ?? '';
    expect(generatedToken).toMatch(/^[A-Za-z0-9_-]{24}$/);

    // Unpaid order -> 404 on public receipt
    expect((await ctx.app.request(`/api/v1/public/receipts/${generatedToken}`)).status).toBe(404);

    // Mark order paid -> 200 on public receipt; check real CSV export neutralizes formula menu name
    await ctx.db
      .update(orders)
      .set({ status: 'paid', paidAt: ctx.nowRef.current })
      .where(eq(orders.id, okOrderId));
    expect((await ctx.app.request(`/api/v1/public/receipts/${generatedToken}`)).status).toBe(200);

    const ownerLoginRes = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@p3.local', password: 'OwnerPass2026!' }),
    });
    const { token: ownerJwt } = (await ownerLoginRes.json()) as { token: string };
    const csvRes = await ctx.app.request(
      '/api/v1/reports/menu?from=2026-12-28&to=2026-12-28&format=csv',
      { headers: { Authorization: `Bearer ${ownerJwt}` } }
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain(`"'=CMD(""calc"") Latte"`);

    // Mark order void -> 404 again on public receipt
    await ctx.db
      .update(orders)
      .set({ status: 'void', voidReason: 'Dibatalkan uji P3', voidedAt: ctx.nowRef.current })
      .where(eq(orders.id, okOrderId));
    expect((await ctx.app.request(`/api/v1/public/receipts/${generatedToken}`)).status).toBe(404);
  });

  it('NV-01: ignores spoofed X-Forwarded-For when trustProxy=false and uses rightmost XFF when trustProxy=true', async () => {
    const noProxy = await setupP3Fixture({ trustProxy: false, authIpRateLimitMax: 2 });
    const req1 = await noProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.1' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    const req2 = await noProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.2' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    const req3 = await noProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.3' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    expect(req1.status).toBe(401);
    expect(req2.status).toBe(401);
    // Rotating spoofed XFF headers could NOT bypass the rate limiter when trustProxy=false
    expect(req3.status).toBe(429);

    const withProxy = await setupP3Fixture({ trustProxy: true, authIpRateLimitMax: 1 });
    const p1 = await withProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.1, 203.0.113.10' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    const p2 = await withProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.2, 203.0.113.11' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    const p3 = await withProxy.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.3, 203.0.113.10' },
      body: JSON.stringify({ email: 'nobody@p3.local', password: 'WrongPassword1!' }),
    });
    expect(p1.status).toBe(401);
    expect(p2.status).toBe(401); // Distinct rightmost proxy IP gets its own bucket
    expect(p3.status).toBe(429); // Same rightmost proxy IP (203.0.113.10) is throttled
  });
});
