import 'server-only';
import {Pool, type PoolClient} from 'pg';
import {config} from './config';
import {recordTransaction, recordIdleConnectionError} from './monitoring';
let pool: Pool | undefined;
export function database() {
  if (!pool) {
    // Timeouts are set per transaction (below), not as startup parameters, so pooled Neon (PgBouncer) URLs work.
    pool = new Pool({
      connectionString: config().DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
    pool.on('error', recordIdleConnectionError);
  }
  return pool;
}
// A connection's role cannot change, so the check runs once per pooled connection instead of once per request.
const verified = new WeakSet<PoolClient>();
export async function assertRuntime(client: PoolClient) {
  if (verified.has(client)) return;
  const {rows} = await client.query<{safe: boolean}>(
    `SELECT current_user = 'teacherpro_app' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit AND NOT rolreplication AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)) AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname=current_user) AND relnamespace='public'::regnamespace) AS safe FROM pg_roles WHERE rolname=current_user`
  );
  if (!rows[0]?.safe) throw new Error('UNSAFE_DATABASE_ROLE');
  verified.add(client);
}
export async function transaction<T>(actorId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await database().connect();
  const started = performance.now();
  let begun = false;
  let failed = false;
  let broken = false;
  try {
    await assertRuntime(client);
    await client.query('BEGIN');
    begun = true;
    await client.query(
      "SELECT set_config('app.actor_id', $1, true), set_config('statement_timeout', '10s', true), set_config('lock_timeout', '3s', true), set_config('idle_in_transaction_session_timeout', '15s', true)",
      [actorId]
    );
    // A trial or paid period that has ended becomes the permanent FREE plan before anything else is read or written
    // (migration 0045), so the teacher never meets a read-only account.
    if (actorId) await client.query('SELECT private.subscription_lapse_mine()');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    failed = true;
    if (begun) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
    } else {
      broken = true;
    }
    throw error;
  } finally {
    recordTransaction(performance.now() - started, failed);
    client.release(broken);
  }
}
