import 'server-only';
import type {PoolClient} from 'pg';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {requireGradeAction, type GradeCommand, type GradeSnapshot} from '@/domain/grades';
import type {DatedSave, DatedScore} from '@/domain/dated';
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
// Dated follow-up grades of one grade book, loaded when the daily or monthly sheet opens.
export const listDated = (actor: string, workspaceId: string, bookId: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<DatedScore>(
      `SELECT column_id AS "columnId", enrollment_id AS "enrollmentId", day::text AS day, score::float AS score
       FROM dated_scores WHERE workspace_id=$1 AND book_id=$2 ORDER BY day`,
      [workspaceId, bookId]
    );
    return rows;
  });
// Every dated grade of a school, for the copy kept on the device (the offline page).
export const listWorkspaceDated = (actor: string, workspaceId: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<DatedScore>(
      `SELECT column_id AS "columnId", enrollment_id AS "enrollmentId", day::text AS day, score::float AS score
       FROM dated_scores WHERE workspace_id=$1 ORDER BY day`,
      [workspaceId]
    );
    return rows;
  });
export const saveDated = (actor: string, cmd: DatedSave) =>
  transaction(actor, async c => {
    await c.query('SELECT private.dated_save($1::jsonb)', [JSON.stringify(cmd)]);
    const {rows} = await c.query<DatedScore>(
      `SELECT column_id AS "columnId", enrollment_id AS "enrollmentId", day::text AS day, score::float AS score
       FROM dated_scores WHERE workspace_id=$1 AND book_id=$2 ORDER BY day`,
      [cmd.workspaceId, cmd.bookId]
    );
    return rows;
  });
