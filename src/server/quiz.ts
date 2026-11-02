import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {
  quizErrorStatus,
  type BankCommand,
  type BankList,
  transferCells,
  type PublicQuiz,
  type QuizCommand,
  type QuizResults,
  type QuizSnapshot,
  type ResumedAttempt,
  type StartedAttempt,
  type StudentCall,
  type SubmitResult,
} from '@/domain/quiz';
import type {z} from 'zod';
import type {bankQuerySchema} from '@/domain/quiz';
type BankQuery = z.infer<typeof bankQuerySchema>;
// Online quizzes (private.quiz_*, migration 0048). Teachers call with their identity; students call with none.
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(code in quizErrorStatus ? code : 'SERVICE_UNAVAILABLE');
};
const one = <T>(actor: string, sql: string, params: unknown[]) =>
  transaction(actor, async c => (await c.query<{r: T}>(sql, params)).rows[0].r).catch(fail);
export async function getQuizzes(actor: string, workspaceId: string) {
  const s = await one<QuizSnapshot | null>(actor, 'SELECT private.quiz_snapshot($1) r', [workspaceId]);
  if (!s) throw new AcademicError('NOT_FOUND');
  return s;
}
export async function mutateQuiz(actor: string, cmd: QuizCommand) {
  const r = await one<{id: string}>(actor, 'SELECT private.quiz_mutate($1::jsonb) r', [JSON.stringify(cmd)]);
  return {id: r.id, state: await getQuizzes(actor, cmd.workspaceId)};
}
export const quizResults = (actor: string, workspaceId: string, quizId: string) =>
  one<QuizResults>(actor, 'SELECT private.quiz_results($1,$2) r', [workspaceId, quizId]);
// ---------- students: no account ----------
export const publicQuiz = (token: string) => one<PublicQuiz | null>('', 'SELECT private.quiz_public($1) r', [token]);
export function studentCall(
  token: string,
  call: StudentCall
): Promise<StartedAttempt | ResumedAttempt | {saved: true} | SubmitResult> {
  switch (call.action) {
    case 'start':
      return one('', 'SELECT private.quiz_start($1,$2) r', [token, call.name]);
    case 'resume':
      return one('', 'SELECT private.quiz_resume($1,$2) r', [call.attemptId, call.secret]);
    case 'save':
      return one('', 'SELECT private.quiz_save($1,$2,$3::jsonb) r', [
        call.attemptId,
        call.secret,
        JSON.stringify(call.answers),
      ]);
    case 'submit':
      return one('', 'SELECT private.quiz_submit($1,$2,$3::jsonb) r', [
        call.attemptId,
        call.secret,
        JSON.stringify(call.answers),
      ]);
  }
}
// Sends a quiz's scores into a grade-book column through the ordinary grade save (same checks and change history).
export async function transferQuiz(
  actor: string,
  workspaceId: string,
  quizId: string,
  columnId: string,
  overwrite: boolean
) {
  const {getGrades, mutateGrades} = await import('./grades');
  const [results, grades] = await Promise.all([quizResults(actor, workspaceId, quizId), getGrades(actor, workspaceId)]);
  const column = grades.columns.find(c => c.id === columnId && !c.archived && c.enabled);
  if (!column) throw new AcademicError('NOT_FOUND');
  const plan = transferCells(results, grades.cells, column, overwrite);
  if (plan.cells.length)
    await mutateGrades(actor, {
      operationId: crypto.randomUUID(),
      workspaceId,
      workspaceVersion: grades.roster.academic.workspace.version,
      action: 'grades.save',
      bookId: column.bookId,
      cells: plan.cells,
    }).catch(e => {
      // Database refusals (e.g. FEATURE_NOT_IN_PLAN on FREE) keep their code.
      throw e instanceof AcademicError ? e : new AcademicError(e instanceof Error ? e.message : 'SERVICE_UNAVAILABLE');
    });
  return {saved: plan.cells.length, unmatched: plan.unmatched, waiting: plan.waiting, kept: plan.kept};
}
// ---------- the question bank (migration 0049) ----------
export const bankList = (actor: string, workspaceId: string, q: BankQuery) =>
  one<BankList>(actor, 'SELECT private.bank_list($1,$2::jsonb) r', [workspaceId, JSON.stringify(q)]);
export const bankMutate = (actor: string, cmd: BankCommand) =>
  one<{saved?: number; id?: string}>(actor, 'SELECT private.bank_mutate($1::jsonb) r', [
    JSON.stringify(
      cmd.action === 'bank.save'
        ? {...cmd, items: cmd.items.map(({paper, ...it}) => (paper ? {...it, question: {...it.question, paper}} : it))}
        : cmd
    ),
  ]);
