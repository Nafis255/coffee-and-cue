import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

export interface MigrationFile {
  id: string;
  sql: string;
  checksum: string;
}

export interface MigrationRunResult {
  applied: string[];
  alreadyApplied: string[];
}

export interface SqlQueryExecutor {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>;
}

function resolveMigrationsDir(): string {
  const candidates = [
    resolve(__dirname, './migrations'),
    resolve(__dirname, '../src/migrations'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('Tidak dapat menemukan direktori migrasi SQL di @coffee-and-cue/db');
}

export function listMigrationFiles(): MigrationFile[] {
  const dir = resolveMigrationsDir();
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
  return files.map((file) => {
    const sql = readFileSync(resolve(dir, file), 'utf-8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    return { id: file, sql, checksum };
  });
}

export function loadInitialMigrationSql(): string {
  const first = listMigrationFiles().find((m) => m.id === '0000_initial.sql');
  if (first) return first.sql;
  throw new Error('Tidak dapat menemukan berkas migrasi 0000_initial.sql di @coffee-and-cue/db');
}

const MIGRATION_ADVISORY_LOCK_KEY = 20261229;

export interface PgliteLikeClient {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>;
  exec: (sqlText: string) => Promise<unknown>;
}

export function createPgliteMigrationExecutor(client: PgliteLikeClient): SqlQueryExecutor {
  return {
    query: async <T extends Record<string, unknown>>(sqlText: string, params?: unknown[]) => {
      if (params && params.length > 0) {
        const res = await client.query<T>(sqlText, params);
        return { rows: res.rows };
      }
      const trimmed = sqlText.trim().toUpperCase();
      if (trimmed.startsWith('SELECT ') || trimmed.startsWith('INSERT ')) {
        const res = await client.query<T>(sqlText);
        return { rows: res.rows };
      }
      await client.exec(sqlText);
      return { rows: [] };
    },
  };
}

/**
 * Applies versioned SQL migrations in deterministic lexicographical order, tracked in
 * `schema_migrations` with SHA-256 checksum verification and serialized via `pg_advisory_lock`.
 */
export async function runVersionedMigrations(
  executor: SqlQueryExecutor
): Promise<MigrationRunResult> {
  await executor.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
  try {
    await executor.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRes = await executor.query<{ id: string; checksum: string }>(
      `SELECT id, checksum FROM schema_migrations ORDER BY id ASC`
    );
    const appliedChecksums = new Map(appliedRes.rows.map((r) => [r.id, r.checksum]));

    const migrations = listMigrationFiles();
    const initialMig = migrations.find((m) => m.id === '0000_initial.sql');

    // Baseline pre-existing databases created before schema_migrations existed
    if (appliedChecksums.size === 0 && initialMig) {
      const legacyCheck = await executor.query<{ exists: boolean }>(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'settings'
        ) AS "exists"`
      );
      if (legacyCheck.rows[0]?.exists) {
        await executor.query(
          `INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
          [initialMig.id, initialMig.checksum]
        );
        appliedChecksums.set(initialMig.id, initialMig.checksum);
      }
    }

    const applied: string[] = [];
    const alreadyApplied: string[] = [];

    for (const mig of migrations) {
      if (appliedChecksums.has(mig.id)) {
        const storedChecksum = appliedChecksums.get(mig.id);
        if (storedChecksum && storedChecksum !== mig.checksum) {
          throw new Error(
            `Checksum migrasi ${mig.id} tidak cocok (tersimpan: ${storedChecksum}, berkas: ${mig.checksum})`
          );
        }
        alreadyApplied.push(mig.id);
        continue;
      }
      await executor.query('BEGIN');
      try {
        await executor.query(mig.sql);
        await executor.query(
          `INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)`,
          [mig.id, mig.checksum]
        );
        await executor.query('COMMIT');
        applied.push(mig.id);
      } catch (err) {
        await executor.query('ROLLBACK');
        throw err;
      }
    }

    return { applied, alreadyApplied };
  } finally {
    await executor
      .query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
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

  // Verify connectivity upfront and execute versioned SQL migrations
  const client = await pool.connect();
  let migrated = false;
  try {
    if (options.autoMigrate !== false) {
      const migResult = await runVersionedMigrations({
        query: (sqlText, params) => client.query(sqlText, params),
      });
      migrated = migResult.applied.length > 0;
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
