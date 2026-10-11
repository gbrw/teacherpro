import 'server-only';
import type {PoolClient} from 'pg';
import {transaction} from './db';
import {AcademicError, requireAcademicAction, type AcademicCommand, type AcademicSnapshot} from '@/domain/academic';
async function snapshot(client: PoolClient, workspaceId: string) {
  const {rows} = await client.query<{state: AcademicSnapshot | null}>('SELECT private.academic_snapshot($1) AS state', [
    workspaceId,
  ]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export function getAcademic(actorId: string, workspaceId: string) {
  return transaction(actorId, client => snapshot(client, workspaceId));
}
export function mutateAcademic(actorId: string, command: AcademicCommand) {
  return transaction(actorId, async client => {
    const state = await snapshot(client, command.workspaceId);
    const receipt = await client.query(
      'SELECT operation_id FROM academic_operation_receipts WHERE workspace_id=$1 AND actor_id=$2 AND operation_id=$3',
      [command.workspaceId, actorId, command.operationId]
    );
    // A committed retry must reach SQL receipt validation even when its old versions
    // no longer match. The procedure rechecks membership and verifies its digest.
    if (!receipt.rows.length) requireAcademicAction(state, command);
    await client.query('SELECT private.academic_mutate($1::jsonb)', [JSON.stringify(command)]);
    return snapshot(client, command.workspaceId);
  });
}
