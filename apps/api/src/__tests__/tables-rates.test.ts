import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import { devices, settings, shifts, users } from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { hashToken } from '../crypto.js';
import { RealtimeEventBus, type RealtimeEvent } from '../realtime.js';
import type { AppDb } from '../sync-engine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DDL_SQL = readFileSync(
  resolve(__dirname, '../../../../packages/db/src/migrations/0000_initial.sql'),
  'utf-8'
);

interface M3Ctx {
  db: AppDb;
  app: ReturnType<typeof createApp>;
  nowRef: { current: Date };
  realtimeBus: RealtimeEventBus;
  events: RealtimeEvent[];
  managerToken: string;
}

async function setupM3Fixture(): Promise<M3Ctx> {
  const client = new PGlite();
  await client.exec(DDL_SQL);
  const db = drizzle(client, { schema }) as unknown as AppDb;

  const nowRef = { current: new Date(2026, 5, 10, 14, 0, 0) };
  const realtimeBus = new RealtimeEventBus();
  const events: RealtimeEvent[] = [];
  realtimeBus.subscribe((e) => events.push(e));

  const app = createApp({
    db,
    sessionSecret: 'test-m3-secret',
    now: () => nowRef.current,
    realtimeBus,
  });

  const managerId = randomUUID();
  await db.insert(users).values({
    id: managerId,
    name: 'Manager M3',
    role: 'manager',
    email: 'mgr@m3.local',
    active: true,
    version: 1,
  });

  const deviceId = randomUUID();
  await db.insert(devices).values({
    id: deviceId,
    name: 'POS M3',
    tokenHash: hashToken('m3-dev-token'),
    lastSeq: 0,
    createdBy: managerId,
  });

  await db.insert(shifts).values({
    id: randomUUID(),
    userId: managerId,
    deviceId,
    openedAt: new Date(2026, 5, 10, 10, 0, 0),
    openingCash: 500_000,
  });

  await db.insert(settings).values([
    { key: 'business_hours', value: { open: '10:00', close: '02:00' }, version: 1 },
    { key: 'rounding_minutes', value: 15, version: 1 },
    { key: 'minimum_minutes', value: 60, version: 1 },
  ]);

  const loginRes = await app.request('/api/v1/auth/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'manager' }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const managerToken = ((await loginRes.json()) as any).token as string;

  return { db, app, nowRef, realtimeBus, events, managerToken };
}

describe('M3 Tables, Rate Plans (Anti-Overlap) & Realtime Event Bus', () => {
  let ctx: M3Ctx;

  beforeEach(async () => {
    ctx = await setupM3Fixture();
  });

  it('rejects overlapping rate plans with 422 RATE_PLAN_INVALID and allows contiguous slots', async () => {
    const r1 = await ctx.app.request('/api/v1/rate-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({
        name: 'Regular Siang',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '10:00',
        endTime: '18:00',
        pricePerHour: 35_000,
      }),
    });
    expect(r1.status).toBe(201);

    // Overlap: 17:00-22:00 overlaps 10:00-18:00
    const rOverlap = await ctx.app.request('/api/v1/rate-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({
        name: 'Regular Overlap',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '17:00',
        endTime: '22:00',
        pricePerHour: 50_000,
      }),
    });
    expect(rOverlap.status).toBe(422);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const overlapBody = (await rOverlap.json()) as any;
    expect(overlapBody.error.code).toBe('RATE_PLAN_INVALID');

    // Contiguous: 18:00-02:00 succeeds
    const r2 = await ctx.app.request('/api/v1/rate-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({
        name: 'Regular Malam',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '18:00',
        endTime: '02:00',
        pricePerHour: 50_000,
      }),
    });
    expect(r2.status).toBe(201);
    expect(ctx.events.some((e) => e.type === 'master.changed')).toBe(true);
  });

  it('supports live start -> move -> end flow, blocks deleting busy table, and broadcasts realtime events', async () => {
    // Seed 2 tables + 1 all-day rate plan
    const t1Res = await ctx.app.request('/api/v1/tables', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ code: 'M01', type: 'regular' }),
    });
    const t2Res = await ctx.app.request('/api/v1/tables', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({ code: 'M02', type: 'regular' }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t1 = ((await t1Res.json()) as any).table;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t2 = ((await t2Res.json()) as any).table;

    await ctx.app.request('/api/v1/rate-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.managerToken}` },
      body: JSON.stringify({
        name: 'Regular Flat',
        tableType: 'regular',
        dayType: 'all',
        startTime: '10:00',
        endTime: '02:00',
        pricePerHour: 40_000,
      }),
    });

    // Start session on M01 at 14:00 (authenticated)
    const startRes = await ctx.app.request(`/api/v1/tables/${t1.id}/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.managerToken}`,
      },
    });
    expect(startRes.status).toBe(201);

    // Cannot delete busy table M01
    const delBusy = await ctx.app.request(`/api/v1/tables/${t1.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.managerToken}`,
      },
    });
    expect(delBusy.status).toBe(422);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await delBusy.json()) as any).error.code).toBe('TABLE_SESSION_RUNNING');

    // Advance 60 min -> check /tables/live (authenticated)
    ctx.nowRef.current = new Date(2026, 5, 10, 15, 0, 0);
    const liveRes = await ctx.app.request('/api/v1/tables/live', {
      headers: { Authorization: `Bearer ${ctx.managerToken}` },
    });
    expect(liveRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const liveBody = (await liveRes.json()) as any;
    const m01Live = liveBody.tables.find((t: { id: string }) => t.id === t1.id);
    expect(m01Live.status).toBe('occupied');
    expect(m01Live.activeSession.liveCharge.totalAmount).toBe(40_000);

    // Move M01 -> M02 at 15:00
    const moveRes = await ctx.app.request(`/api/v1/tables/${t1.id}/move`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.managerToken}`,
      },
      body: JSON.stringify({ toTableId: t2.id }),
    });
    expect(moveRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await moveRes.json()) as any).previousAmount).toBe(40_000);

    // Advance another 60 min -> end M02 at 16:00
    ctx.nowRef.current = new Date(2026, 5, 10, 16, 0, 0);
    const endRes = await ctx.app.request(`/api/v1/tables/${t2.id}/end`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.managerToken}`,
      },
    });
    expect(endRes.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const endBody = (await endRes.json()) as any;
    expect(endBody.amount).toBe(40_000);
    // 2 segments of 40,000 = subtotal 80,000 + 5% service (4,000) + 10% tax (8,400) = 92,400
    expect(endBody.orderTotal).toBe(92_400);

    // Realtime events fired
    expect(ctx.events.some((e) => e.type === 'table.updated')).toBe(true);
    expect(ctx.events.some((e) => e.type === 'order.updated')).toBe(true);
  });
});
