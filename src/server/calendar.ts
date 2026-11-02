import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {emptyCalendar, type CalendarCommand, type CalendarSnapshot} from '@/domain/calendar';
const known = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_INPUT',
  'VERSION_CONFLICT',
  'INVALID_PLACEMENT',
  'INVALID_SUBJECT',
  'ENTITLEMENT_LIMIT',
  'SUBSCRIPTION_READ_ONLY',
  'PERIOD_HAS_LESSONS',
];
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
};
// Working days, periods, holidays and timetable of one school (private.calendar_*, migration 0046).
export async function getCalendar(actor: string, workspaceId: string): Promise<CalendarSnapshot> {
  const s = await transaction(
    actor,
    async c =>
      (await c.query<{s: CalendarSnapshot | null}>('SELECT private.calendar_snapshot($1) s', [workspaceId])).rows[0].s
  ).catch(fail);
  if (!s) throw new AcademicError('NOT_FOUND');
  return s;
}
// Pages fall back to the default calendar when it cannot be read (e.g. before the migration is applied).
export const calendarOrDefault = (actor: string, workspaceId: string) =>
  getCalendar(actor, workspaceId).catch(() => emptyCalendar);
export async function mutateCalendar(actor: string, cmd: CalendarCommand) {
  await transaction(actor, c => c.query('SELECT private.calendar_mutate($1::jsonb)', [JSON.stringify(cmd)])).catch(
    fail
  );
  return getCalendar(actor, cmd.workspaceId);
}
