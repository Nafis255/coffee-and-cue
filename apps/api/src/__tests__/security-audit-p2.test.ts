import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from '@coffee-and-cue/db';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orders,
  playTables,
  ratePlans,
  settings,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { calculateSessionCharge } from '@coffee-and-cue/shared';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken, signActorProof } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

async function setupP2SecurityFixture() {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const nowRef = { current: new Date(2026, 5, 10, 14, 0, 0) };
  const app = createApp({
    db,
    sessionSecret: 'p2-security-regression-secret-key-32-chars',
    demoMode: false,
    now: () => nowRef.current,
  });

  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const cashierKey = 'p2-cashier-key';
  const device1Id = randomUUID();
  const device2Id = randomUUID();
  const device1Token = 'cc_p2_dev1';
  const device2Token = 'cc_p2_dev2';

  await db.insert(users).values([
    {
      id: ownerId,
      name: 'Owner P2',
      role: 'owner',
      email: 'owner@p2.local',
      passwordHash: hashSecretScrypt('OwnerPass2026!'),
      pinProofSalt: 's-own',
      pinProofKey: 'p2-owner-key',
      pinVerifier: hashSecretScrypt('1122', 's-own'),
      active: true,
    },
    {
      id: cashierId,
      name: 'Cashier P2',
      role: 'cashier',
      pinProofSalt: 's-cas',
      pinProofKey: cashierKey,
      pinVerifier: hashSecretScrypt('3344', 's-cas'),
      active: true,
    },
  ]);

  await db.insert(devices).values([
    { id: device1Id, name: 'POS 1', tokenHash: hashToken(device1Token), lastSeq: 0, createdBy: ownerId },
    { id: device2Id, name: 'POS 2', tokenHash: hashToken(device2Token), lastSeq: 0, createdBy: ownerId },
  ]);

  const menuId = randomUUID();
  const ingId = randomUUID();
  const regTableId = randomUUID();
  const vipTableId = randomUUID();
  const regTable2Id = randomUUID();
  await db.insert(menuItems).values({
    id: menuId,
    category: 'Kopi Signature',
    name: 'Latte P2',
    price: 30_000,
    taxCategory: 'fnb',
    active: true,
    version: 1,
  });
  await db.insert(ingredients).values({
    id: ingId,
    name: 'Kopi Biji',
    baseUnit: 'g',
    avgCostPer1000: 100_000,
    minStock: 100,
  });
  await db.insert(playTables).values([
    { id: regTableId, code: 'R1', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
    { id: regTable2Id, code: 'R2', type: 'regular', taxCategory: 'hiburan', active: true, version: 1 },
    { id: vipTableId, code: 'V1', type: 'vip', taxCategory: 'hiburan', active: true, version: 1 },
  ]);
  await db.insert(ratePlans).values([
    {
      id: randomUUID(),
      name: 'Reg All',
      tableType: 'regular',
      dayType: 'weekday',
      startTime: '10:00',
      endTime: '02:00',
      pricePerHour: 40_000,
      version: 1,
    },
    {
      id: randomUUID(),
      name: 'VIP All',
      tableType: 'vip',
      dayType: 'weekday',
      startTime: '10:00',
      endTime: '02:00',
      pricePerHour: 80_000,
      version: 1,
    },
  ]);
  await db.insert(settings).values([
    { key: 'service_bps', value: 0, version: 1 },
    { key: 'tax_bps_fnb', value: 0, version: 1 },
    { key: 'tax_bps_hiburan', value: 0, version: 1 },
  ]);

  const shift1Id = randomUUID();
  await db.insert(shifts).values({
    id: shift1Id,
    userId: cashierId,
    deviceId: device1Id,
    openedAt: new Date(2026, 5, 10, 10, 0, 0),
    openingCash: 200_000,
  });

  const loginRes = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@p2.local', password: 'OwnerPass2026!' }),
  });
  const ownerToken = ((await loginRes.json()) as { token: string }).token;

  return {
    db,
    app,
    nowRef,
    ownerId,
    ownerToken,
    cashierId,
    cashierKey,
    device1Id,
    device2Id,
    device1Token,
    device2Token,
    menuId,
    ingId,
    regTableId,
    regTable2Id,
    vipTableId,
    shift1Id,
  };
}

describe('Security Audit Batch P2 Regressions (F-12, F-16, F-18, F-20)', () => {
  it('F-12: enforces HTTP body limits (413), guards oversized arrays before Zod, and truncates Zod error issues', async () => {
    const ctx = await setupP2SecurityFixture();

    // Oversized auth body (>16KB) rejected 413
    const hugeAuthRes = await ctx.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(20 * 1024) }),
    });
    expect(hugeAuthRes.status).toBe(413);

    // Oversized recipe lines (>200) rejected cleanly before Zod array issue blowup
    const hugeRecipeRes = await ctx.app.request(`/api/v1/menu-items/${ctx.menuId}/recipe`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ lines: Array.from({ length: 201 }, () => ({})) }),
    });
    expect(hugeRecipeRes.status).toBe(400);

    // Zod validation issues are capped at 15 entries
    const badSyncRes = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
        'X-Device-Time': ctx.nowRef.current.toISOString(),
      },
      body: JSON.stringify({ commands: Array.from({ length: 10 }, () => ({})) }),
    });
    expect(badSyncRes.status).toBe(400);
    const badSyncJson = (await badSyncRes.json()) as {
      error: { details?: { issues?: unknown[]; truncated?: boolean } };
    };
    expect((badSyncJson.error.details?.issues ?? []).length).toBeLessThanOrEqual(15);
    expect(badSyncJson.error.details?.truncated).toBe(true);
  });

  it('F-16: caps session duration at 1440m in calculateSessionCharge and sync table.start/table.extend', async () => {
    const ctx = await setupP2SecurityFixture();

    // Direct calculateSessionCharge throws SESSION_DURATION_EXCEEDS_MAX above 24h
    expect(() =>
      calculateSessionCharge({
        tableType: 'regular',
        startedAt: new Date(2026, 5, 10, 12, 0, 0),
        endedAt: new Date(2026, 5, 12, 12, 0, 0),
        ratePlans: [],
      })
    ).toThrow(/SESSION_DURATION_EXCEEDS_MAX/);

    // Sync table.start with plannedMinutes > 1440 rejected
    const mutId = randomUUID();
    const occurredAt = ctx.nowRef.current.toISOString();
    const payload = {
      sessionId: randomUUID(),
      tableId: ctx.regTableId,
      orderId: randomUUID(),
      shiftId: ctx.shift1Id,
      plannedMinutes: 100_000,
    };
    const res = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId: mutId,
            seq: 1,
            type: 'table.start',
            actorUserId: ctx.cashierId,
            actorProof: signActorProof(ctx.cashierKey, {
              mutationId: mutId,
              seq: 1,
              type: 'table.start',
              actorUserId: ctx.cashierId,
              occurredAt,
              payload,
            }),
            occurredAt,
            payload,
          },
        ],
      }),
    });
    const json = (await res.json()) as { results: Array<{ status: string; error?: { code: string } }> };
    expect(json.results[0]?.status).toBe('rejected');
    expect(json.results[0]?.error?.code).toBe('VALIDATION_FAILED');
  });

  it('F-18 & F-20: blocks free Regular->VIP prepaid move, preserves paid order total on direct end, scopes device shift, and blocks owner self-demotion', async () => {
    const ctx = await setupP2SecurityFixture();

    // F-20: Device 2 has NO open shift -> direct POST /tables/:id/start must reject 422 SHIFT_NOT_OPEN instead of borrowing Device 1's shift
    const foreignStart = await ctx.app.request(`/api/v1/tables/${ctx.regTableId}/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device2Token,
      },
    });
    expect(foreignStart.status).toBe(422);

    // Device 1 starts table via direct API -> logs table.start activity
    const okStart = await ctx.app.request(`/api/v1/tables/${ctx.regTableId}/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
      },
    });
    expect(okStart.status).toBe(201);
    const startLogs = await ctx.db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.action, 'table.start'));
    expect(startLogs).toHaveLength(1);

    // End R1 session and verify paid order total stays immutable if direct /end runs on a prepaid paid order
    const sessionId = randomUUID();
    const orderId = randomUUID();
    const occurredAt = ctx.nowRef.current.toISOString();
    const startPayload = {
      sessionId,
      tableId: ctx.regTable2Id,
      orderId,
      shiftId: ctx.shift1Id,
      plannedMinutes: 60,
    };
    const m1 = randomUUID();
    const movePayload = {
      fromSessionId: sessionId,
      toSessionId: randomUUID(),
      toTableId: ctx.vipTableId,
    };
    const m2 = randomUUID();
    const syncRes = await ctx.app.request('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
        'X-Device-Time': occurredAt,
      },
      body: JSON.stringify({
        commands: [
          {
            mutationId: m1,
            seq: 1,
            type: 'table.start',
            actorUserId: ctx.cashierId,
            actorProof: signActorProof(ctx.cashierKey, {
              mutationId: m1,
              seq: 1,
              type: 'table.start',
              actorUserId: ctx.cashierId,
              occurredAt,
              payload: startPayload,
            }),
            occurredAt,
            payload: startPayload,
          },
          {
            // Cashier attempts free Regular -> VIP prepaid move without manager proof -> rejected 403
            mutationId: m2,
            seq: 2,
            type: 'table.move',
            actorUserId: ctx.cashierId,
            actorProof: signActorProof(ctx.cashierKey, {
              mutationId: m2,
              seq: 2,
              type: 'table.move',
              actorUserId: ctx.cashierId,
              occurredAt,
              payload: movePayload,
            }),
            occurredAt,
            payload: movePayload,
          },
        ],
      }),
    });
    const syncJson = (await syncRes.json()) as {
      results: Array<{ status: string; error?: { code: string } }>;
    };
    expect(syncJson.results[0]?.status).toBe('applied');
    expect(syncJson.results[1]?.status).toBe('rejected');
    expect(syncJson.results[1]?.error?.code).toBe('FORBIDDEN');

    // Mark prepaid order as paid, then end session via direct POST /tables/:id/end -> order.total must stay unchanged
    await ctx.db
      .update(orders)
      .set({ status: 'paid', total: 40_000, paidAt: ctx.nowRef.current })
      .where(eq(orders.id, orderId));
    const endDirect = await ctx.app.request(`/api/v1/tables/${ctx.regTable2Id}/end`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': ctx.device1Token,
      },
    });
    expect(endDirect.status).toBe(200);
    const [paidOrd] = await ctx.db.select().from(orders).where(eq(orders.id, orderId));
    expect(paidOrd?.total).toBe(40_000);
    const [endedSes] = await ctx.db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, sessionId));
    expect(endedSes?.endedAt).not.toBeNull();

    // F-20: Owner self-demotion must be rejected 422 even if another owner existed
    const selfDemote = await ctx.app.request(`/api/v1/users/${ctx.ownerId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ctx.ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'manager' }),
    });
    expect(selfDemote.status).toBe(422);
  });
});
