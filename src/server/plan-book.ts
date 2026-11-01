import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import type {LessonPlan, PlanCommand} from '@/domain/plan-book';
const known = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_INPUT',
  'INVALID_PLACEMENT',
  'INVALID_SUBJECT',
  'VERSION_CONFLICT',
  'SUBSCRIPTION_READ_ONLY',
];
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
};
export const planBook = (actor: string, workspaceId: string, from: string, to: string) =>
  transaction(
    actor,
    async c =>
      (await c.query<{r: LessonPlan[]}>('SELECT private.plan_book_list($1,$2,$3) r', [workspaceId, from, to])).rows[0].r
  ).catch(fail);
export const mutatePlanBook = (actor: string, cmd: PlanCommand) =>
  transaction(
    actor,
    async c =>
      (await c.query<{r: {id: string}}>('SELECT private.plan_book_mutate($1::jsonb) r', [JSON.stringify(cmd)])).rows[0]
        .r
  ).catch(fail);
