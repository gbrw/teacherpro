import 'server-only';
import {transaction} from './db';
import {examDocumentSchema, type ExamCommand, type ExamRecord, type ExamSummary} from '@/domain/exams';
import {AcademicError} from '@/domain/academic';
// RLS limits rows to workspaces the actor belongs to; writes go through private.exam_save (membership, active
// subscription and the exam_designer plan feature are checked there).
export const listExams = (actor: string, workspaceId: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<ExamSummary>(
      'SELECT id,title,version::int AS version,updated_at AS "updatedAt" FROM exams WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 300',
      [workspaceId]
    );
    return rows;
  });
export const getExam = (actor: string, workspaceId: string, id: string) =>
  transaction(actor, async c => {
    const row = (
      await c.query<ExamRecord>(
        'SELECT id,title,document,version::int AS version,updated_at AS "updatedAt" FROM exams WHERE workspace_id=$1 AND id=$2',
        [workspaceId, id]
      )
    ).rows[0];
    const document = examDocumentSchema.safeParse(row?.document);
    if (!row || !document.success) throw new AcademicError('NOT_FOUND');
    return {...row, document: document.data};
  });
export const saveExam = (actor: string, cmd: ExamCommand) =>
  transaction(actor, async c => {
    const {rows} = await c.query<{result: {id: string; version?: number; updatedAt?: string; deleted?: boolean}}>(
      'SELECT private.exam_save($1::jsonb) result',
      [JSON.stringify(cmd)]
    );
    return rows[0].result;
  });
