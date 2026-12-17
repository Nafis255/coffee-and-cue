import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from './schema.js';
import { seedDemoDatabase } from './seed.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const t0 = Date.now();
  const client = new PGlite();
  const ddl = readFileSync(join(__dirname, 'migrations', '0000_initial.sql'), 'utf-8');
  await client.exec(ddl);

  const db = drizzle(client, { schema });
  const summary = await seedDemoDatabase(db, 90);

  // Invariant 1: sum(payments.amount) === orders.total for every paid order
  const inv1 = await client.query<{ cnt: string }>(`
    SELECT COUNT(*)::text AS cnt
    FROM orders o
    LEFT JOIN (
      SELECT order_id, COALESCE(SUM(amount), 0) AS paid_sum
      FROM payments
      GROUP BY order_id
    ) p ON p.order_id = o.id
    WHERE o.status = 'paid' AND COALESCE(p.paid_sum, 0) <> o.total
  `);
  if (Number(inv1.rows[0]?.cnt ?? 0) !== 0) {
    throw new Error(`INVARIANT_1_FAILED: ${inv1.rows[0]?.cnt} paid orders have payment sum != total`);
  }

  // Invariant 2: orders.subtotal === sum(active order_items) + sum(table_sessions.amount)
  const inv2 = await client.query<{ cnt: string }>(`
    SELECT COUNT(*)::text AS cnt
    FROM orders o
    LEFT JOIN (
      SELECT order_id, COALESCE(SUM(qty * unit_price), 0) AS item_sum
      FROM order_items
      WHERE status = 'active'
      GROUP BY order_id
    ) oi ON oi.order_id = o.id
    LEFT JOIN (
      SELECT order_id, COALESCE(SUM(amount), 0) AS ses_sum
      FROM table_sessions
      GROUP BY order_id
    ) ts ON ts.order_id = o.id
    WHERE o.subtotal <> COALESCE(oi.item_sum, 0) + COALESCE(ts.ses_sum, 0)
  `);
  if (Number(inv2.rows[0]?.cnt ?? 0) !== 0) {
    throw new Error(`INVARIANT_2_FAILED: ${inv2.rows[0]?.cnt} orders have subtotal mismatch`);
  }

  // Invariant 3: no overlapping table_sessions on the same table
  const inv3 = await client.query<{ cnt: string }>(`
    SELECT COUNT(*)::text AS cnt
    FROM table_sessions a
    JOIN table_sessions b
      ON a.table_id = b.table_id
     AND a.id < b.id
     AND a.started_at < COALESCE(b.ended_at, 'infinity'::timestamptz)
     AND b.started_at < COALESCE(a.ended_at, 'infinity'::timestamptz)
  `);
  if (Number(inv3.rows[0]?.cnt ?? 0) !== 0) {
    throw new Error(`INVARIANT_3_FAILED: ${inv3.rows[0]?.cnt} overlapping table sessions found`);
  }

  // Invariant 4: final stock balance per ingredient is non-negative
  const inv4 = await client.query<{ cnt: string }>(`
    SELECT COUNT(*)::text AS cnt
    FROM (
      SELECT ingredient_id, SUM(qty) AS bal
      FROM stock_movements
      GROUP BY ingredient_id
    ) s
    WHERE s.bal < 0
  `);
  if (Number(inv4.rows[0]?.cnt ?? 0) !== 0) {
    throw new Error(`INVARIANT_4_FAILED: ${inv4.rows[0]?.cnt} ingredients have negative final stock`);
  }

  // Invariant 5: table_sessions.amount === sum(rate_breakdown[].amount)
  const inv5 = await client.query<{ cnt: string }>(`
    SELECT COUNT(*)::text AS cnt
    FROM table_sessions ts
    WHERE ts.amount <> COALESCE((
      SELECT SUM((elem->>'amount')::integer)
      FROM jsonb_array_elements(ts.rate_breakdown) AS elem
    ), 0)
  `);
  if (Number(inv5.rows[0]?.cnt ?? 0) !== 0) {
    throw new Error(`INVARIANT_5_FAILED: ${inv5.rows[0]?.cnt} table sessions have breakdown mismatch`);
  }

  await client.close();
  const elapsedMs = Date.now() - t0;
  console.log('DB_VERIFY_PASSED', { ...summary, elapsedMs });
}

main().catch((err) => {
  console.error('DB_VERIFY_FAILED:', err);
  process.exit(1);
});
