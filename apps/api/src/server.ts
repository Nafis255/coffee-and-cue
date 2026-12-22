import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import {
  connectPostgresDatabase,
  loadInitialMigrationSql,
  seedDemoDatabase,
} from '@coffee-and-cue/db';
import { createApp } from './app.js';
import { parseAppEnv } from './env.js';
import { createJobQueue } from './jobs.js';
import { logger } from './observability.js';
import { RealtimeEventBus } from './realtime.js';
import type { AppDb } from './sync-engine.js';

async function bootstrapLocalPglite(seedDays: number) {
  const client = new PGlite();
  const ddl = loadInitialMigrationSql();
  await client.exec(ddl);
  const db = drizzle(client, { schema }) as unknown as AppDb;
  const summary = await seedDemoDatabase(db as Parameters<typeof seedDemoDatabase>[0], seedDays);
  return {
    db,
    engine: 'pglite' as const,
    seededOrders: summary.orderCount,
    close: async () => {
      await client.close();
    },
  };
}

async function main() {
  const env = parseAppEnv();
  const realtimeBus = new RealtimeEventBus();

  const dbRuntime = env.DATABASE_URL
    ? await (async () => {
        const conn = await connectPostgresDatabase({
          connectionString: env.DATABASE_URL!,
          autoMigrate: true,
          autoSeedDemoDays: env.DEMO_MODE ? env.DEMO_SEED_DAYS : null,
        });
        return {
          db: conn.db as unknown as AppDb,
          engine: 'postgresql' as const,
          seededOrders: conn.seededSummary?.orderCount ?? 0,
          close: conn.close,
        };
      })()
    : await bootstrapLocalPglite(env.DEMO_SEED_DAYS);

  const jobQueue = createJobQueue({
    db: dbRuntime.db,
    redisUrl: env.REDIS_URL,
    realtimeBus,
    demoMode: env.DEMO_MODE,
    demoSeedDays: env.DEMO_SEED_DAYS,
  });

  const app = createApp({
    db: dbRuntime.db,
    sessionSecret: env.SESSION_SECRET,
    realtimeBus,
    jobQueue,
    demoMode: env.DEMO_MODE,
  });

  const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    logger.info(
      {
        port: info.port,
        dbEngine: dbRuntime.engine,
        redisQueue: jobQueue.status(),
        demoMode: env.DEMO_MODE,
        seededOrders: dbRuntime.seededOrders,
      },
      'api_server_listening'
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'api_server_shutting_down');
    server.close();
    await jobQueue.close();
    await dbRuntime.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[coffee-and-cue-api] failed to start:', err);
  process.exit(1);
});
