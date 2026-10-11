import {readFile} from 'node:fs/promises';
import pg from 'pg';
const path = process.argv[2];
if (!path || !process.env.MIGRATION_DATABASE_URL)
  throw new Error('Usage: provision-admin <admin.json>; MIGRATION_DATABASE_URL required');
const input = JSON.parse(await readFile(path, 'utf8'));
const client = new pg.Client({connectionString: process.env.MIGRATION_DATABASE_URL});
await client.connect();
try {
  await client.query('SELECT private.provision_platform_admin($1::jsonb)', [JSON.stringify(input)]);
  console.log('Central admin membership provisioned and audited. Supabase identity must already exist.');
} finally {
  await client.end();
}
