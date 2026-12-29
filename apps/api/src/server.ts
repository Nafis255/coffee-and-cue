import { serve } from '@hono/node-server';
import * as schema from '@coffee-and-cue/db';
import {
  bootstrapProductionDatabase,
  connectPostgresDatabase,
  createPgliteMigrationExecutor,
  runVersionedMigrations,
  seedDemoDatabase,
} from '@coffee-and-cue/db';
import { createApp } from './app.js';
import { parseAppEnv } from './env.js';
import { createJobQueue } from './jobs.js';
import { logger } from './observability.js';
import { RealtimeEventBus } from './realtime.js';
import type { AppDb } from './sync-engine.js';

async function bootstrapLocalPglite(seedDays: number) {
  const [{ PGlite }, { drizzle }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
  ]);
  const client = new PGlite();
  await runVersionedMigrations(createPgliteMigrationExecutor(client));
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
        if (!env.DEMO_MODE) {
          const boot = await bootstrapProductionDatabase(conn.db, {
            ownerEmail: env.INITIAL_OWNER_EMAIL,
            ownerPassword: env.INITIAL_OWNER_PASSWORD,
            ownerName: env.INITIAL_OWNER_NAME,
            ownerPin: env.INITIAL_OWNER_PIN,
          });
          if (boot.ownerCreated) {
            logger.info(
              { ownerEmail: boot.ownerEmail, settingsSeeded: boot.settingsSeeded },
              'production_owner_bootstrapped'
            );
          } else if (boot.usersExisting === 0) {
            logger.warn(
              'DEMO_MODE=false dan tabel users masih kosong. Set INITIAL_OWNER_EMAIL & INITIAL_OWNER_PASSWORD untuk membuat akun Pemilik awal.'
            );
          }
        }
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
    appUrl: env.APP_URL,
    trustProxy: env.TRUST_PROXY,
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
