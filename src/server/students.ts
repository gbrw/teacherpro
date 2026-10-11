import 'server-only';
import {transaction} from './db';
import type {PoolClient} from 'pg';
import {AcademicError} from '@/domain/academic';
import {requireStudentAction, type StudentCommand, type StudentSnapshot} from '@/domain/students';
async function snapshot(client: PoolClient, id: string) {
  const {rows} = await client.query<{state: StudentSnapshot | null}>('SELECT private.student_snapshot($1) AS state', [
    id,
  ]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export const getStudents = (actor: string, id: string) => transaction(actor, c => snapshot(c, id));
export const mutateStudents = (actor: string, cmd: StudentCommand) =>
  transaction(actor, async c => {
    const s = await snapshot(c, cmd.workspaceId);
    const {rows} = await c.query(
      'SELECT operation_id FROM student_operation_receipts WHERE workspace_id=$1 AND actor_id=$2 AND operation_id=$3',
      [cmd.workspaceId, actor, cmd.operationId]
    );
    if (!rows.length) requireStudentAction(s, cmd);
    const result = await c.query('SELECT private.student_mutate($1::jsonb) AS result', [JSON.stringify(cmd)]);
    return {state: await snapshot(c, cmd.workspaceId), result: result.rows[0].result};
  });
