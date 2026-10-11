import pg from 'pg';
const values = process.argv.slice(2).map(Number);
if (values.length !== 4 || values.some(n => !Number.isInteger(n) || n < 1) || values[0] !== 90)
  throw new Error(
    'Usage: configure-trial 90 <max_students> <max_classes> <max_academic_years>; initial trial is fixed at 3 calendar months (90 is a compatibility field).'
  );
if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL_REQUIRED');
const client = new pg.Client({connectionString: process.env.MIGRATION_DATABASE_URL});
await client.connect();
try {
  await client.query('SELECT private.configure_trial($1,$2,$3,$4)', values);
  console.log('Trial configuration saved. No existing subscription period was changed.');
} finally {
  await client.end();
}
