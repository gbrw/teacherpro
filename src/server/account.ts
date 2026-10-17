import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {transaction} from './db';
import {fileBucket} from '@/domain/files';

// Self-service account deletion. Order matters: the file bytes are removed while the teacher is still a member (the
// storage policy checks membership), then the database erases the schools they own and anonymizes the profile
// (private.account_delete), the session is ended, and last the sign-in itself is removed (account_rules.forget_login,
// set up in the Supabase SQL editor; it only works once the profile is deleted).
export async function deleteAccount(actorId: string, client: SupabaseClient) {
  const paths = await transaction(actorId, async c =>
    (
      await c.query<{path: string}>(
        `SELECT f.path FROM teacher_files f JOIN workspace_members m ON m.workspace_id=f.workspace_id
         WHERE m.profile_id=$1 AND m.role='owner' AND m.status='active'`,
        [actorId]
      )
    ).rows.map(r => r.path)
  );
  for (let i = 0; i < paths.length; i += 100) {
    // A leftover object is only unreachable bytes; the deletion goes on.
    await client.storage
      .from(fileBucket)
      .remove(paths.slice(i, i + 100))
      .catch(() => undefined);
  }
  await transaction(actorId, c =>
    c.query('SELECT private.account_delete($1::jsonb)', [JSON.stringify({confirm: 'احذف حسابي'})])
  );
  await client.auth.signOut({scope: 'local'}).catch(() => undefined);
  try {
    await transaction(actorId, c => c.query('SELECT account_rules.forget_login()'));
  } catch (error) {
    // The data is already gone and the profile cannot act again; the sign-in can still be removed from the dashboard.
    console.error('account sign-in removal failed', error instanceof Error ? error.message : error);
  }
}
