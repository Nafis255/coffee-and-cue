import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { ingredients, orders, stockMovements } from '@coffee-and-cue/db';
import { resetDemoDatabase } from '@coffee-and-cue/db';
import type { AppDb } from './sync-engine.js';
import type { RealtimeEventBus } from './realtime.js';
import {
  getOperationalDayKey,
  loadOperationalDayOptions,
  operationalDayStart,
} from './routes/reports.js';
import { logger } from './observability.js';

export type JobName =
  | 'report.dailyDigest'
  | 'export.generate'
  | 'stock.lowStockCheck'
  | 'demo.reset';

export const JOB_RETRY_ATTEMPTS: Record<JobName, number> = {
  'report.dailyDigest': 3,
  'export.generate': 2,
  'stock.lowStockCheck': 1, // TDD §8.2: Tidak diulang
  'demo.reset': 3,
};

const QUEUE_NAME = 'coffee-cue-jobs';

export interface JobQueueController {
  status: () => 'connected' | 'degraded' | 'local_fallback';
  enqueue: (name: JobName, payload?: Record<string, unknown>) => Promise<boolean>;
  runJobNow: (name: JobName, payload?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
}

function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy: (times: number) => Math.min(times * 500, 5000),
  });
}

export async function executeJobLogic(
  deps: {
    db: AppDb;
    realtimeBus?: RealtimeEventBus;
    demoMode: boolean;
    demoSeedDays?: number;
    getNow: () => Date;
  },
  name: JobName,
  _payload: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const { db, realtimeBus, demoMode, getNow } = deps;

  switch (name) {
    case 'stock.lowStockCheck': {
      const rows = await db
        .select({
          id: ingredients.id,
          name: ingredients.name,
          minStock: ingredients.minStock,
          balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
        })
        .from(ingredients)
        .leftJoin(stockMovements, eq(stockMovements.ingredientId, ingredients.id))
        .where(isNull(ingredients.deletedAt))
        .groupBy(ingredients.id, ingredients.name, ingredients.minStock);

      const lowItems = rows
        .map((ing) => ({
          id: ing.id,
          name: ing.name,
          balance: Number(ing.balance ?? 0),
          minStock: ing.minStock,
        }))
        .filter((ing) => ing.balance <= ing.minStock);

      if (lowItems.length > 0) {
        logger.info({ lowStockCount: lowItems.length }, 'job_low_stock_detected');
        realtimeBus?.publish('master.changed', {
          reason: 'stock.lowStockCheck',
          lowStockCount: lowItems.length,
        });
      }
      return { lowStockCount: lowItems.length, items: lowItems.map((i) => i.name) };
    }

    case 'report.dailyDigest': {
      const now = getNow();
      const opDay = await loadOperationalDayOptions(db);
      const prevOpDay = getOperationalDayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000), opDay);
      const start = operationalDayStart(prevOpDay, opDay);
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

      const [agg] = await db
        .select({
          orderCount: sql<number>`COUNT(*)::int`,
          revenue: sql<string | number>`COALESCE(SUM(${orders.total}), 0)::bigint`,
        })
        .from(orders)
        .where(and(eq(orders.status, 'paid'), gte(orders.createdAt, start), lt(orders.createdAt, end)));

      const digest = {
        operationalDay: prevOpDay,
        orderCount: Number(agg?.orderCount ?? 0),
        revenue: Number(agg?.revenue ?? 0),
      };
      logger.info(digest, 'job_daily_digest_ready');
      return digest;
    }

    case 'export.generate': {
      logger.info({ payload: _payload }, 'job_export_generate_completed');
      return { generated: true, generatedAt: getNow().toISOString() };
    }

    case 'demo.reset': {
      if (!demoMode) {
        logger.warn('job_demo_reset_skipped_not_demo_mode');
        return { skipped: true, reason: 'DEMO_MODE is false' };
      }
      const summary = await resetDemoDatabase(db, deps.demoSeedDays ?? 90);
      realtimeBus?.publish('master.changed', { reason: 'demo.reset' });
      logger.info({ orderCount: summary.orderCount }, 'job_demo_reset_completed');
      return { reset: true, orderCount: summary.orderCount };
    }
  }
}

/**
 * Creates the TDD §8.2 BullMQ + Redis job queue and worker.
 * Non-blocking design: if REDIS_URL is omitted or Redis goes down, enqueue falls back safely
 * without ever blocking or failing POS /sync/push transactions.
 */
export function createJobQueue(deps: {
  db: AppDb;
  redisUrl?: string;
  realtimeBus?: RealtimeEventBus;
  demoMode?: boolean;
  demoSeedDays?: number;
  getNow?: () => Date;
}): JobQueueController {
  const getNow = deps.getNow ?? (() => new Date());
  const demoMode = deps.demoMode ?? false;

  const runDirect = (name: JobName, payload: Record<string, unknown> = {}) =>
    executeJobLogic(
      {
        db: deps.db,
        realtimeBus: deps.realtimeBus,
        demoMode,
        demoSeedDays: deps.demoSeedDays,
        getNow,
      },
      name,
      payload
    );

  if (!deps.redisUrl) {
    return {
      status: () => 'local_fallback',
      enqueue: async (name, payload) => {
        if (name === 'stock.lowStockCheck') {
          void runDirect(name, payload).catch((err) => {
            logger.warn({ err, job: name }, 'local_fallback_job_failed');
          });
        }
        return true;
      },
      runJobNow: runDirect,
      close: async () => {},
    };
  }

  let healthy = false;
  const queueConnection = createRedisClient(deps.redisUrl);
  const workerConnection = createRedisClient(deps.redisUrl);
  queueConnection.on('error', (err) => {
    healthy = false;
    logger.warn({ err: err.message }, 'redis_queue_connection_error');
  });
  queueConnection.on('close', () => {
    healthy = false;
  });
  queueConnection.on('end', () => {
    healthy = false;
  });
  workerConnection.on('error', (err) => {
    healthy = false;
    logger.warn({ err: err.message }, 'redis_worker_connection_error');
  });
  workerConnection.on('close', () => {
    healthy = false;
  });
  workerConnection.on('end', () => {
    healthy = false;
  });
  queueConnection.on('ready', () => {
    healthy = true;
  });

  const queue = new Queue(QUEUE_NAME, { connection: queueConnection });
  queue.on('error', (err) => {
    healthy = false;
    logger.warn({ err: err.message }, 'bullmq_queue_error');
  });

  const worker = new Worker(
    QUEUE_NAME,
    async (job: Job) => {
      healthy = true;
      return runDirect(job.name as JobName, (job.data as Record<string, unknown>) ?? {});
    },
    { connection: workerConnection, concurrency: 2 }
  );

  worker.on('error', (err) => {
    healthy = false;
    logger.warn({ err: err.message }, 'bullmq_worker_error');
  });

  // Schedule recurring cron jobs (TDD §8.2):
  // - report.dailyDigest at 06:05 WITA (22:05 UTC)
  // - demo.reset at 03:00 WITA (19:00 UTC) when DEMO_MODE=true
  void (async () => {
    try {
      await queue.upsertJobScheduler(
        'daily-digest-scheduler',
        { pattern: '5 22 * * *' },
        {
          name: 'report.dailyDigest',
          opts: { attempts: JOB_RETRY_ATTEMPTS['report.dailyDigest'], removeOnComplete: 20 },
        }
      );
      if (demoMode) {
        await queue.upsertJobScheduler(
          'demo-reset-scheduler',
          { pattern: '0 19 * * *' },
          {
            name: 'demo.reset',
            opts: { attempts: JOB_RETRY_ATTEMPTS['demo.reset'], removeOnComplete: 10 },
          }
        );
      }
    } catch (err) {
      healthy = false;
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'bullmq_scheduler_setup_deferred'
      );
    }
  })();

  return {
    status: () => (healthy ? 'connected' : 'degraded'),
    enqueue: async (name, payload = {}) => {
      try {
        await queue.add(name, payload, {
          attempts: JOB_RETRY_ATTEMPTS[name],
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 50,
          removeOnFail: 100,
        });
        return true;
      } catch (err) {
        healthy = false;
        logger.warn(
          { job: name, err: err instanceof Error ? err.message : String(err) },
          'bullmq_enqueue_failed_non_blocking'
        );
        return false;
      }
    },
    runJobNow: runDirect,
    close: async () => {
      await worker.close().catch(() => {});
      await queue.close().catch(() => {});
      await workerConnection.quit().catch(() => {});
      await queueConnection.quit().catch(() => {});
    },
  };
}
