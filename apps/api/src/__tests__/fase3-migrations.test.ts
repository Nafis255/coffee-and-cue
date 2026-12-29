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
  it('applies 0000_initial.sql and 0001_commercial_hardening.sql in order and is idempotent', async () => {
    const files = listMigrationFiles();
    expect(files.map((f) => f.id)).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
    ]);

    const client = new PGlite();
    const executor = wrapPgliteExecutor(client);

    const first = await runVersionedMigrations(executor);
    expect(first.applied).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
    ]);
    expect(first.alreadyApplied).toEqual([]);

    const second = await runVersionedMigrations(executor);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toEqual([
      '0000_initial.sql',
      '0001_commercial_hardening.sql',
      '0002_wave1_deactivation_grace.sql',
    ]);

    const tracked = await client.query<{ id: string; checksum: string }>(
      'SELECT id, checksum FROM schema_migrations ORDER BY id ASC'
    );
    expect(tracked.rows).toHaveLength(3);
    expect(tracked.rows[0]?.checksum).toHaveLength(64);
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
    ]);
    await client.close();
  });
});
