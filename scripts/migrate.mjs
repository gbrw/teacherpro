import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL_REQUIRED');
const client = new pg.Client({connectionString: process.env.MIGRATION_DATABASE_URL});
await client.connect();
try {
  await client.query("SELECT pg_advisory_lock(hashtext('teacherpro.migrations'))");
  await client.query(
    'CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())'
  );
  for (const name of (await readdir(new URL('../db/migrations/', import.meta.url)))
    .filter(f => f.endsWith('.sql'))
    .sort()) {
    const sql = await readFile(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const {rows} = await client.query('SELECT checksum FROM public.schema_migrations WHERE name=$1', [name]);
    if (rows.length) {
      if (rows[0].checksum !== checksum) throw new Error(`MIGRATION_CHECKSUM_MISMATCH:${name}`);
      continue;
    }
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO public.schema_migrations(name,checksum) VALUES($1,$2)', [name, checksum]);
      await client.query('COMMIT');
      console.log(`Applied ${name}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
} finally {
  await client.end();
}
