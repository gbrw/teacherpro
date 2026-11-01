import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {
  quizErrorStatus,
  type PublicQuiz,
  type QuizCommand,
  type QuizResults,
  type QuizSnapshot,
  type ResumedAttempt,
  type StartedAttempt,
  type StudentCall,
  type SubmitResult,
} from '@/domain/quiz';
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
