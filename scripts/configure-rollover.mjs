import pg from 'pg';
const [plan, enabled, ...rest] = process.argv.slice(2);
if (!plan || !['true', 'false'].includes(enabled) || rest.length)
  throw new Error('Usage: configure-rollover <plan_code> <true|false>');
if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL_REQUIRED');
const client = new pg.Client({connectionString: process.env.MIGRATION_DATABASE_URL});
await client.connect();
try {
  await client.query('SELECT private.configure_rollover($1,$2)', [plan, enabled === 'true']);
  console.log('Academic rollover feature configured.');
} finally {
  await client.end();
}
