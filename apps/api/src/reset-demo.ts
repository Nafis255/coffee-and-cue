import { connectPostgresDatabase, resetDemoDatabase } from '@coffee-and-cue/db';
import { parseAppEnv } from './env.js';
import { logger } from './observability.js';

async function run() {
  const env = parseAppEnv();
  if (!env.DEMO_MODE) {
    logger.error('Menolak reset database karena DEMO_MODE=false (perlindungan data produksi).');
    process.exit(1);
  }
  if (!env.DATABASE_URL) {
    logger.error('DATABASE_URL diperlukan untuk menjalankan reset-demo pada PostgreSQL.');
    process.exit(1);
  }

  const conn = await connectPostgresDatabase({
    connectionString: env.DATABASE_URL,
    autoMigrate: true,
    autoSeedDemoDays: null,
  });

  try {
    const summary = await resetDemoDatabase(conn.db, env.DEMO_SEED_DAYS);
    logger.info(
      {
        orderCount: summary.orderCount,
        sessionCount: summary.sessionCount,
        stockMovementCount: summary.stockMovementCount,
      },
      'demo_database_reset_success'
    );
  } finally {
    await conn.close();
  }
}

run().catch((err) => {
  console.error('[reset-demo] Gagal me-reset database demo:', err);
  process.exit(1);
});
