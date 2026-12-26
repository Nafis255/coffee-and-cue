import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { count } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';
import { seedDemoDatabase, type SeedSummary } from './seed.js';

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPgDb = PgDatabase<any, any, any>;

export function loadInitialMigrationSql(): string {
  const candidates = [
    resolve(__dirname, './migrations/0000_initial.sql'),
    resolve(__dirname, '../src/migrations/0000_initial.sql'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf-8');
    }
  }
  throw new Error('Tidak dapat menemukan berkas migrasi 0000_initial.sql di @coffee-and-cue/db');
}

export interface ConnectPostgresOptions {
  connectionString: string;
  autoMigrate?: boolean;
  autoSeedDemoDays?: number | null;
}

export interface PostgresConnection {
  db: ReturnType<typeof drizzle<typeof schema>>;
  pool: pg.Pool;
  migrated: boolean;
  seededSummary: SeedSummary | null;
  close: () => Promise<void>;
}

/**
 * Connects to PostgreSQL 16 via node-postgres Pool, runs idempotent initial schema migration
 * if tables do not exist yet (TDD §10.3), and optionally seeds demo data on an empty database.
 */
export async function connectPostgresDatabase(
  options: ConnectPostgresOptions
): Promise<PostgresConnection> {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  // Verify connectivity upfront
  const client = await pool.connect();
  let migrated = false;
  try {
    if (options.autoMigrate !== false) {
      const check = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'settings'
        ) AS "exists"`
      );
      if (!check.rows[0]?.exists) {
        const ddl = loadInitialMigrationSql();
        await client.query('BEGIN');
        try {
          await client.query(ddl);
          await client.query('COMMIT');
          migrated = true;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      } else {
        await client.query(
          `ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS planned_minutes INTEGER CHECK (planned_minutes IS NULL OR planned_minutes > 0)`
        );
        await client.query(`ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS image_url TEXT`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT`);
        await client.query(
          `ALTER TABLE shifts ADD COLUMN IF NOT EXISTS left_in_drawer INTEGER CHECK (left_in_drawer IS NULL OR left_in_drawer >= 0)`
        );
        await client.query(
          `ALTER TABLE shifts ADD COLUMN IF NOT EXISTS cash_drop INTEGER CHECK (cash_drop IS NULL OR cash_drop >= 0)`
        );
        await client.query(`
          CREATE TABLE IF NOT EXISTS shift_cash_movements (
            id UUID PRIMARY KEY,
            shift_id UUID NOT NULL REFERENCES shifts(id),
            user_id UUID NOT NULL REFERENCES users(id),
            type TEXT NOT NULL CHECK (type IN ('in', 'out')),
            amount INTEGER NOT NULL CHECK (amount > 0),
            reason TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            deleted_at TIMESTAMPTZ
          )
        `);
        await client.query(
          `CREATE INDEX IF NOT EXISTS shift_cash_movements_shift_idx ON shift_cash_movements(shift_id, created_at)`
        );
      }
    }
  } finally {
    client.release();
  }

  const db = drizzle(pool, { schema });
  let seededSummary: SeedSummary | null = null;

  if (options.autoSeedDemoDays && options.autoSeedDemoDays > 0) {
    const [existing] = await db.select({ total: count() }).from(schema.users);
    if ((existing?.total ?? 0) === 0) {
      seededSummary = await seedDemoDatabase(db, options.autoSeedDemoDays);
    }
  }

  return {
    db,
    pool,
    migrated,
    seededSummary,
    close: () => pool.end(),
  };
}

/**
 * Safely clears all transactional and master rows in dependency order and re-seeds
 * deterministic Coffee & Cue Makassar demo data (works identically on PGlite and PostgreSQL 16).
 */
export async function resetDemoDatabase(db: AnyPgDb, days = 90): Promise<SeedSummary> {
  await db.delete(schema.activityLogs);
  await db.delete(schema.syncMutations);
  await db.delete(schema.stockMovements);
  await db.delete(schema.tableSessions);
  await db.delete(schema.payments);
  await db.delete(schema.orderItems);
  await db.delete(schema.orders);
  await db.delete(schema.shiftCashMovements);
  await db.delete(schema.shifts);
  await db.delete(schema.recipeLines);
  await db.delete(schema.ratePlans);
  await db.delete(schema.playTables);
  await db.delete(schema.ingredients);
  await db.delete(schema.menuItems);
  await db.delete(schema.devices);
  await db.delete(schema.settings);
  await db.delete(schema.users);

  return seedDemoDatabase(db as Parameters<typeof seedDemoDatabase>[0], days);
}
