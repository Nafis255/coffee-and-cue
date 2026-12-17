import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@coffee-and-cue/db';
import { seedDemoDatabase } from '@coffee-and-cue/db';
import { createApp } from './app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function bootstrapLocalDb() {
  const client = new PGlite();
  const ddlPath = resolve(__dirname, '../../../packages/db/src/migrations/0000_initial.sql');
  const ddl = readFileSync(ddlPath, 'utf-8');
  await client.exec(ddl);
  const db = drizzle(client, { schema });
  const summary = await seedDemoDatabase(db, 14);
  return { db, summary };
}

async function main() {
  const port = Number(process.env.PORT ?? 3001);
  const { db, summary } = await bootstrapLocalDb();
  const app = createApp({ db });

  serve({ fetch: app.fetch, port }, (info) => {
    console.log(
      `[coffee-and-cue-api] listening on http://localhost:${info.port} (seeded ${summary.orderCount} orders)`
    );
  });
}

main().catch((err) => {
  console.error('[coffee-and-cue-api] failed to start:', err);
  process.exit(1);
});
