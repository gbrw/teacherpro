import {describe, expect, it} from 'vitest';
import {emptyCalendar, weekdayOf, type CalendarSnapshot, type Slot} from '@/domain/calendar';
import {dayPlan, lessonEnd, nextLesson} from '@/domain/day-plan';

const slot = (weekday: number, period: number, startsAt: string | null = null, endsAt: string | null = null): Slot => ({
  id: `s-${weekday}-${period}`,
  weekday,
  period,
  sectionId: `sec-${period}`,
  subjectId: null,
  startsAt,
  endsAt,
  note: '',
  version: 1,
});
// Every working day (Sunday to Thursday): 08:00–08:45 and 09:00–09:45.
const cal = (extra: Partial<CalendarSnapshot> = {}): CalendarSnapshot => ({
  ...emptyCalendar,
  slots: [0, 1, 2, 3, 4].flatMap(d => [slot(d, 2, '09:00', '09:45'), slot(d, 1, '08:00', '08:45')]),
  ...extra,
});
const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+03:00`);

describe('dayPlan', () => {
  it('shows today, in period order, while its lessons are not over', () => {
    const p = dayPlan(cal(), at('2026-11-03', '08:30'));
    expect(weekdayOf('2026-11-03')).toBe(2);
    expect(p).toMatchObject({date: '2026-11-03', when: 'today', now: '08:30'});
    expect(p.lessons.map(l => l.period)).toEqual([1, 2]);
  });
  it('moves to tomorrow once the last lesson is over', () => {
    expect(dayPlan(cal(), at('2026-11-03', '09:44')).when).toBe('today');
    expect(dayPlan(cal(), at('2026-11-03', '09:45'))).toMatchObject({date: '2026-11-04', when: 'tomorrow'});
  });
  it('skips the weekend: Thursday afternoon shows Sunday', () => {
    expect(weekdayOf('2026-11-05')).toBe(4);
    expect(dayPlan(cal(), at('2026-11-05', '13:00'))).toMatchObject({date: '2026-11-08', weekday: 0, when: 'later'});
    // Friday morning too.
    expect(dayPlan(cal(), at('2026-11-06', '08:00'))).toMatchObject({date: '2026-11-08', when: 'later'});
  });
  it('skips holidays and keeps today’s holiday', () => {
    const holiday = {id: 'h', name: 'عطلة', startsOn: '2026-11-03', endsOn: '2026-11-04'};
    const p = dayPlan(cal({holidays: [holiday]}), at('2026-11-03', '08:00'));
    expect(p).toMatchObject({date: '2026-11-05', when: 'later', holiday: {name: 'عطلة'}});
  });
  it('ends a day without times at 14:00, and a lesson with a start only 45 minutes later', () => {
    const untimed = cal({slots: [slot(2, 1), slot(3, 1)]});
    expect(dayPlan(untimed, at('2026-11-03', '13:59')).when).toBe('today');
    expect(dayPlan(untimed, at('2026-11-03', '14:00')).when).toBe('tomorrow');
    expect(lessonEnd({startsAt: '07:30', endsAt: null})).toBe('08:15');
    expect(lessonEnd({startsAt: null, endsAt: null})).toBeNull();
  });
  it('keeps today’s empty plan when nothing is scheduled ahead', () => {
    expect(dayPlan(cal({slots: []}), at('2026-11-03', '08:00'))).toMatchObject({when: 'today', lessons: []});
  });
});

describe('nextLesson', () => {
  it('is the first lesson not over whose attendance is not taken', () => {
    const p = dayPlan(cal(), at('2026-11-03', '08:10'));
    expect(nextLesson(p, () => false)).toBe(0);
    expect(nextLesson(p, s => s === 'sec-1')).toBe(1);
    expect(nextLesson(dayPlan(cal(), at('2026-11-03', '08:50')), () => false)).toBe(1);
    expect(nextLesson(p, () => true)).toBe(-1);
  });
  it('is none for another day', () => {
    expect(nextLesson(dayPlan(cal(), at('2026-11-03', '10:00')), () => false)).toBe(-1);
  });
});
