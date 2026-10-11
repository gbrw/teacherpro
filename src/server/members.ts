import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import type {MembersCommand, MembersResult, MembersSnapshot} from '@/domain/members';

async function snapshot(client: Parameters<Parameters<typeof transaction>[1]>[0], id: string) {
  const {rows} = await client.query<{state: MembersSnapshot | null}>('SELECT private.members_snapshot($1) state', [id]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export const getMembers = (actor: string, id: string) => transaction(actor, c => snapshot(c, id));
export const mutateMembers = (actor: string, cmd: MembersCommand) =>
  transaction(actor, async c => {
    const result = (
      await c.query<{result: MembersResult}>('SELECT private.members_mutate($1::jsonb) result', [JSON.stringify(cmd)])
    ).rows[0].result;
    return {result, state: cmd.action === 'invite.accept' ? null : await snapshot(c, cmd.workspaceId)};
  });
export const hasProfile = (actor: string) =>
  transaction(
    actor,
    async c =>
      (await c.query<{found: boolean}>('SELECT EXISTS(SELECT 1 FROM profiles WHERE id=$1) found', [actor])).rows[0]
        .found
  );
