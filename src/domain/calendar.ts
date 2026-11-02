import {z} from 'zod';
// The school calendar (migration 0046): working days (0 = Sunday … 6 = Saturday), periods per day, holidays and the
// weekly timetable. Available on every plan.
export const weekdayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;
export const defaultWeekdays = [0, 1, 2, 3, 4];
export type Holiday = {id: string; name: string; startsOn: string; endsOn: string};
export type Slot = {
  id: string;
  weekday: number;
  period: number;
  sectionId: string;
  subjectId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  note: string;
  version: number;
};
export type CalendarSnapshot = {
  weekdays: number[];
  periods: number;
  // Periods of each weekday (Sunday … Saturday, 0 to 12), migration 0058. Null: every day has «periods».
  // Missing before 0058 is applied; the page then keeps one number for all days.
  dayPeriods?: number[] | null;
  version: number;
  holidays: Holiday[];
  slots: Slot[];
};
export const emptyCalendar: CalendarSnapshot = {
  weekdays: defaultWeekdays,
  periods: 7,
  dayPeriods: null,
  version: 0,
  holidays: [],
  slots: [],
};
const base = {workspaceId: z.uuid(), operationId: z.uuid()};
const day = z.int().min(0).max(6);
const time = z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal('')]).optional();
const date = z.iso.date();
export const calendarCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      ...base,
      action: z.literal('days.save'),
      weekdays: z.array(day).min(1).max(7),
      periods: z.int().min(1).max(12),
      dayPeriods: z.array(z.int().min(0).max(12)).length(7).optional(),
      baseVersion: z.int().min(0),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal('holiday.create'),
      name: z.string().trim().min(1).max(100),
      startsOn: date,
      endsOn: date,
    })
    .strict()
    .refine(h => h.endsOn >= h.startsOn, {path: ['endsOn']}),
  z.object({...base, action: z.literal('holiday.delete'), id: z.uuid()}).strict(),
  z
    .object({
      ...base,
      action: z.literal('slot.save'),
      weekday: day,
      period: z.int().min(1).max(12),
      sectionId: z.uuid(),
      subjectId: z.uuid().nullable().optional(),
      startsAt: time,
      endsAt: time,
      note: z.string().trim().max(100).optional(),
    })
    .strict()
    .refine(s => !s.startsAt || !s.endsAt || s.endsAt > s.startsAt, {path: ['endsAt']}),
  z.object({...base, action: z.literal('slot.delete'), weekday: day, period: z.int().min(1).max(12)}).strict(),
]);
export type CalendarCommand = z.infer<typeof calendarCommandSchema>;
// The holiday covering a date, if any.
export const holidayOn = (holidays: Holiday[], d: string) =>
  holidays.find(h => h.startsOn <= d && d <= h.endsOn) ?? null;
// Weekday of an ISO date (UTC, so the date never shifts).
export const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
// A command as the page builds it; the workspace and operation ids are added when it is sent.
export type CalendarCommandBody = CalendarCommand extends infer C
  ? C extends unknown
    ? Omit<C, 'workspaceId' | 'operationId'>
    : never
  : never;

// The number of lessons on a weekday.
export const periodsOn = (cal: Pick<CalendarSnapshot, 'periods' | 'dayPeriods'>, weekday: number) =>
  cal.dayPeriods?.[weekday] ?? cal.periods;
