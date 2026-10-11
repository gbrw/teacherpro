import 'server-only';
import { Pool, type PoolClient } from 'pg';
import { config } from './config';
import {recordTransaction,recordIdleConnectionError} from './monitoring';
let pool: Pool | undefined;
export function database() {
  if(!pool){pool=new Pool({ connectionString: config().DATABASE_URL, max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000,statement_timeout:10000,lock_timeout:3000,idle_in_transaction_session_timeout:15000 });pool.on('error',recordIdleConnectionError);}
  return pool;
}
export async function assertRuntime(client: PoolClient) {
  const { rows } = await client.query<{safe:boolean}>(`SELECT current_user = 'teacherpro_app' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit AND NOT rolreplication AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)) AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname=current_user) AND relnamespace='public'::regnamespace) AS safe FROM pg_roles WHERE rolname=current_user`);
  if (!rows[0]?.safe) throw new Error('UNSAFE_DATABASE_ROLE');
}
export async function transaction<T>(actorId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await database().connect();
  const started=performance.now();let begun=false;let failed=false;let broken=false;
  try {
    await assertRuntime(client);
    await client.query('BEGIN');
    begun=true;
    await client.query("SELECT set_config('app.actor_id', $1, true)", [actorId]);
    const result = await fn(client);
    await client.query('COMMIT'); return result;
  } catch(error) { failed=true;if(begun){try{await client.query('ROLLBACK');}catch{broken=true;}}else{broken=true;}throw error; }
  finally { recordTransaction(performance.now()-started,failed);client.release(broken); }
}
