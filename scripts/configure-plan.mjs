import {readFile} from 'node:fs/promises';
import pg from 'pg';
// Configuration is read from a JSON file, never from a browser-supplied price.
const path = process.argv[2];
if (!path || !process.env.MIGRATION_DATABASE_URL)
  throw new Error('Usage: configure-plan <plan.json>; MIGRATION_DATABASE_URL required');
const input = JSON.parse(await readFile(path, 'utf8'));
const client = new pg.Client({connectionString: process.env.MIGRATION_DATABASE_URL});
await client.connect();
try {
  await client.query('SELECT private.configure_plan($1::jsonb)', [JSON.stringify(input)]);
  console.log('Plan saved. No subscription or payment was activated.');
} finally {
  await client.end();
}
