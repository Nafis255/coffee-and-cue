import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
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
          `ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1`
        );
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

export interface ProductionBootstrapOptions {
  ownerEmail?: string;
  ownerPassword?: string;
  ownerName?: string;
  ownerPin?: string;
}

export interface ProductionBootstrapResult {
  settingsSeeded: boolean;
  ownerCreated: boolean;
  ownerEmail: string | null;
  usersExisting: number;
}

function hashScryptDb(secret: string, salt?: string): string {
  const actualSalt = salt ?? randomBytes(16).toString('hex');
  const derived = scryptSync(secret, actualSalt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${actualSalt}$${derived}`;
}

/**
 * Idempotent commercial production bootstrap (when DEMO_MODE=false):
 * - Seeds baseline outlet settings if settings table is empty.
 * - Creates the first active Owner account from env vars ONLY when users table has 0 rows.
 * Never overwrites existing accounts or injects demo transactions/device tokens.
 */
export async function bootstrapProductionDatabase(
  db: AnyPgDb,
  options: ProductionBootstrapOptions = {}
): Promise<ProductionBootstrapResult> {
  const [settingsCountRow] = await db.select({ total: count() }).from(schema.settings);
  let settingsSeeded = false;
  if ((settingsCountRow?.total ?? 0) === 0) {
    await db.insert(schema.settings).values([
      { key: 'outlet_name', value: 'Coffee & Cue Makassar' },
      { key: 'outlet_address', value: 'Jl. Penghibur No. 48, Losari, Makassar' },
      { key: 'service_bps', value: 500 },
      { key: 'tax_bps_fnb', value: 1000 },
      { key: 'tax_bps_hiburan', value: 1000 },
      { key: 'tax_bps_hiburan_khusus', value: 1500 },
      { key: 'day_start_hour', value: 6 },
      { key: 'utc_offset_minutes', value: 480 },
      { key: 'session_round_up_minutes', value: 15 },
      { key: 'session_minimum_minutes', value: 60 },
      { key: 'cash_variance_note_threshold', value: 10_000 },
      { key: 'cashier_max_discount_bps', value: 1000 },
      { key: 'holidays', value: [] },
      { key: 'open_time', value: '10:00' },
      { key: 'close_time', value: '02:00' },
      { key: 'receipt_width_mm', value: 80 },
    ]);
    settingsSeeded = true;
  }

  const [usersCountRow] = await db.select({ total: count() }).from(schema.users);
  const usersExisting = Number(usersCountRow?.total ?? 0);
  if (usersExisting > 0) {
    return { settingsSeeded, ownerCreated: false, ownerEmail: null, usersExisting };
  }

  const email = options.ownerEmail?.trim().toLowerCase();
  const password = options.ownerPassword;
  if (!email || !password) {
    return { settingsSeeded, ownerCreated: false, ownerEmail: null, usersExisting: 0 };
  }

  const pinSalt = randomBytes(8).toString('hex');
  const pinProofKey = randomBytes(24).toString('hex');
  const pinVerifier = options.ownerPin ? hashScryptDb(options.ownerPin, pinSalt) : null;

  await db.insert(schema.users).values({
    id: randomUUID(),
    name: options.ownerName?.trim() || 'Pemilik Outlet',
    role: 'owner',
    email,
    passwordHash: hashScryptDb(password),
    pinProofSalt: pinSalt,
    pinProofKey,
    pinVerifier,
    sessionVersion: 1,
    active: true,
  });

  return {
    settingsSeeded,
    ownerCreated: true,
    ownerEmail: email,
    usersExisting: 1,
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
