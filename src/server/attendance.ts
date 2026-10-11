import 'server-only';
import type {PoolClient} from 'pg';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {requireAttendanceAction, type AttendanceCommand, type AttendanceSnapshot} from '@/domain/attendance';
async function snapshot(c: PoolClient, id: string) {
  const {rows} = await c.query<{state: AttendanceSnapshot | null}>('SELECT private.attendance_snapshot($1) state', [
    id,
  ]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export const getAttendance = (actor: string, id: string) => transaction(actor, c => snapshot(c, id));
export const mutateAttendance = (actor: string, cmd: AttendanceCommand) =>
  transaction(actor, async c => {
    const s = await snapshot(c, cmd.workspaceId);
    const {rows} = await c.query(
      'SELECT operation_id FROM attendance_operation_receipts WHERE workspace_id=$1 AND actor_id=$2 AND operation_id=$3',
      [cmd.workspaceId, actor, cmd.operationId]
    );
    if (!rows.length) requireAttendanceAction(s, cmd);
    await c.query('SELECT private.attendance_mutate($1::jsonb)', [JSON.stringify(cmd)]);
    return snapshot(c, cmd.workspaceId);
  });
