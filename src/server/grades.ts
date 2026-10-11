import 'server-only';
import type {PoolClient} from 'pg';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {requireGradeAction, type GradeCommand, type GradeSnapshot} from '@/domain/grades';
async function snapshot(client: PoolClient, id: string) {
  const {rows} = await client.query<{state: GradeSnapshot | null}>('SELECT private.grade_snapshot($1) state', [id]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export const getGrades = (actor: string, id: string) => transaction(actor, c => snapshot(c, id));
export const mutateGrades = (actor: string, cmd: GradeCommand) =>
  transaction(actor, async c => {
    const s = await snapshot(c, cmd.workspaceId);
    const {rows} = await c.query(
      'SELECT operation_id FROM grade_operation_receipts WHERE workspace_id=$1 AND actor_id=$2 AND operation_id=$3',
      [cmd.workspaceId, actor, cmd.operationId]
    );
    if (!rows.length) requireGradeAction(s, cmd);
    await c.query('SELECT private.grade_mutate($1::jsonb)', [JSON.stringify(cmd)]);
    return snapshot(c, cmd.workspaceId);
  });
