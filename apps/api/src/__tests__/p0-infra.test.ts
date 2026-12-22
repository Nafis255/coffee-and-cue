import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import { loadInitialMigrationSql, resetDemoDatabase, seedDemoDatabase } from '@coffee-and-cue/db';
import { createApp } from '../app.js';
import { parseAppEnv } from '../env.js';
import { createJobQueue, JOB_RETRY_ATTEMPTS } from '../jobs.js';
import type { AppDb } from '../sync-engine.js';

describe('P0 Infrastructure: Env Validation, Demo Reset, Non-blocking Job Queue & DEMO_MODE Guard', () => {
  it('validates production environment variables strictly with Zod (TDD §10.2)', () => {
    // Missing DATABASE_URL & weak SESSION_SECRET in production must throw clear message
    expect(() =>
      parseAppEnv({
        NODE_ENV: 'production',
        SESSION_SECRET: 'change-me-in-production',
      })
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      parseAppEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://coffeecue:secret@postgres:5432/coffeecue',
        SESSION_SECRET: 'short',
      })
    ).toThrow(/SESSION_SECRET/);

    // Valid production config passes
    const validProd = parseAppEnv({
      NODE_ENV: 'production',
      PORT: '3001',
      DATABASE_URL: 'postgres://coffeecue:secret@postgres:5432/coffeecue',
      REDIS_URL: 'redis://redis:6379',
      SESSION_SECRET: 'super-secure-production-secret-32chars',
      DEMO_MODE: 'false',
    });
    expect(validProd.DEMO_MODE).toBe(false);
    expect(validProd.PORT).toBe(3001);

    // Local development works without DATABASE_URL (PGlite fallback)
    const devEnv = parseAppEnv({ NODE_ENV: 'development' });
    expect(devEnv.DATABASE_URL).toBeUndefined();
    expect(devEnv.DEMO_MODE).toBe(true);
  });

  it('runs resetDemoDatabase, BullMQ/fallback jobs, and enforces DEMO_MODE guard on /auth/demo', async () => {
    const client = new PGlite();
    await client.exec(loadInitialMigrationSql());
    const db = drizzle(client, { schema }) as unknown as AppDb;
    const initial = await seedDemoDatabase(
      db as Parameters<typeof seedDemoDatabase>[0],
      3
    );
    expect(initial.orderCount).toBeGreaterThan(0);

    // Verify TDD §8.2 retry policy constants
    expect(JOB_RETRY_ATTEMPTS['report.dailyDigest']).toBe(3);
    expect(JOB_RETRY_ATTEMPTS['export.generate']).toBe(2);
    expect(JOB_RETRY_ATTEMPTS['stock.lowStockCheck']).toBe(1);
    expect(JOB_RETRY_ATTEMPTS['demo.reset']).toBe(3);

    const queue = createJobQueue({
      db,
      demoMode: true,
      demoSeedDays: 2,
      getNow: () => new Date('2026-11-29T10:00:00+08:00'),
    });

    expect(queue.status()).toBe('local_fallback');

    const stockRes = await queue.runJobNow('stock.lowStockCheck');
    expect(typeof stockRes.lowStockCount).toBe('number');

    const digestRes = await queue.runJobNow('report.dailyDigest');
    expect(digestRes.operationalDay).toBe('2026-11-28');

    // Reset demo DB cleanly re-seeds deterministic dataset without FK errors
    const resetRes = await queue.runJobNow('demo.reset');
    expect(resetRes.reset).toBe(true);
    expect(Number(resetRes.orderCount)).toBeGreaterThan(0);

    // When demoMode=false, demo.reset refuses to wipe & POST /api/v1/auth/demo returns 403 FORBIDDEN
    const prodQueue = createJobQueue({ db, demoMode: false });
    const skippedReset = await prodQueue.runJobNow('demo.reset');
    expect(skippedReset.skipped).toBe(true);

    const prodApp = createApp({
      db,
      sessionSecret: 'prod-secret-at-least-16-chars',
      jobQueue: prodQueue,
      demoMode: false,
    });

    const healthRes = await prodApp.request('/api/v1/health');
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as { demoMode: boolean; redis: string };
    expect(healthBody.demoMode).toBe(false);
    expect(healthBody.redis).toBe('local_fallback');

    const demoAuthRes = await prodApp.request('/api/v1/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });
    expect(demoAuthRes.status).toBe(403);

    await client.close();
  }, 30_000);
});
