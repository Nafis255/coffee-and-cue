import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  listMigrationFiles,
  loadInitialMigrationSql,
  runVersionedMigrations,
  type SqlQueryExecutor,
} from '@coffee-and-cue/db';

function wrapPgliteExecutor(client: PGlite): SqlQueryExecutor {
  return {
    query: async <T extends Record<string, unknown>>(sqlText: string, params?: unknown[]) => {
      if (params && params.length > 0) {
        const res = await client.query<T>(sqlText, params);
        return { rows: res.rows };
      }
      // Multi-statement DDL files require exec() in PGlite; single SELECT/INSERT use query()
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

describe('Fase 3 Versioned SQL Migrations (@coffee-and-cue/db)', () => {
  it('applies 0000..0003 migrations in order, creates master_version_seq, and verifies checksums', async () => {
    const files = listMigrationFiles();
    expect(files.map((f) => f.id)).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
      '0003_performance_indexes.sql',
    ]);

    const client = new PGlite();
    const executor = wrapPgliteExecutor(client);

    const first = await runVersionedMigrations(executor);
    expect(first.applied).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
      '0003_performance_indexes.sql',
    ]);
    expect(first.alreadyApplied).toEqual([]);

    const second = await runVersionedMigrations(executor);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
      '0003_performance_indexes.sql',
    ]);

    const tracked = await client.query<{ id: string; checksum: string }>(
      'SELECT id, checksum FROM schema_migrations ORDER BY id ASC'
    );
    expect(tracked.rows).toHaveLength(4);
    expect(tracked.rows[0]?.checksum).toHaveLength(64);

    const seqNext = await client.query<{ v: number }>(
      "SELECT nextval('master_version_seq')::int AS v"
    );
    expect(seqNext.rows[0]?.v).toBeGreaterThanOrEqual(2);

    // Tampered checksum in schema_migrations must fail closed
    await client.query(
      "UPDATE schema_migrations SET checksum = '0000000000000000000000000000000000000000000000000000000000000000' WHERE id = '0003_performance_indexes.sql'"
    );
    await expect(runVersionedMigrations(executor)).rejects.toThrow(/Checksum migrasi/);

    await client.close();
  });

  it('baselines pre-existing legacy databases cleanly and applies only newer migrations', async () => {
    const client = new PGlite();
    // Simulate a legacy DB initialized before schema_migrations existed
    await client.exec(loadInitialMigrationSql());

    const executor = wrapPgliteExecutor(client);
    const result = await runVersionedMigrations(executor);

    expect(result.alreadyApplied).toEqual(['0000_initial.sql']);
    expect(result.applied).toEqual([
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
      '0003_performance_indexes.sql',
    ]);
    await client.close();
  });
});
