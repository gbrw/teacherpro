import {holidayOn, weekdayOf, type CalendarSnapshot, type Holiday, type Slot} from './calendar';

// Which school day the dashboard shows: today until its last lesson is over, then the next day with lessons
// (tomorrow, or after the weekend and holidays). All in Baghdad time.

// When a day's lessons have no times, the school day counts as over at this hour.
export const dayEnd = '14:00';
// A lesson with a start but no end lasts this long.
const lessonMinutes = 45;

export type DayPlan = {
  date: string; // YYYY-MM-DD
  weekday: number; // 0 = Sunday
  when: 'today' | 'tomorrow' | 'later';
  lessons: Slot[];
  // Today's holiday, when today is one (shown with the next day's lessons).
  holiday: Holiday | null;
  // The time now (HH:MM), to mark the lessons already over today.
  now: string;
};

export function baghdadNow(ms: number) {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Baghdad',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return {date, time};
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// The lessons of a date, in order; none on a holiday or a day off.
export function lessonsOn(cal: CalendarSnapshot, date: string): Slot[] {
  const weekday = weekdayOf(date);
  if (holidayOn(cal.holidays, date) || !cal.weekdays.includes(weekday)) return [];
  return cal.slots.filter(s => s.weekday === weekday).sort((a, b) => a.period - b.period);
}
// When a lesson is over: its end, else its start plus a lesson, else unknown.
export const lessonEnd = (s: Pick<Slot, 'startsAt' | 'endsAt'>) =>
  s.endsAt || (s.startsAt ? clock(minutes(s.startsAt) + lessonMinutes) : null);
// When a day's lessons are over: the latest known end, else the usual end of the school day.
export function lessonsOver(lessons: Slot[]) {
  const ends = lessons.map(lessonEnd).filter((t): t is string => !!t);
  return ends.length ? ends.reduce((a, b) => (b > a ? b : a)) : dayEnd;
}

export function dayPlan(cal: CalendarSnapshot, nowMs: number): DayPlan {
  const {date, time} = baghdadNow(nowMs);
  const holiday = holidayOn(cal.holidays, date) ?? null;
  const today = lessonsOn(cal, date);
  if (today.length && time < lessonsOver(today))
    return {date, weekday: weekdayOf(date), when: 'today', lessons: today, holiday, now: time};
  // Three weeks covers a weekend and the usual holidays.
  for (let n = 1; n <= 21; n++) {
    const next = addDays(date, n);
    const lessons = lessonsOn(cal, next);
    if (lessons.length)
      return {date: next, weekday: weekdayOf(next), when: n === 1 ? 'tomorrow' : 'later', lessons, holiday, now: time};
  }
  return {date, weekday: weekdayOf(date), when: 'today', lessons: today, holiday, now: time};
}

// The lesson to do next today: the first not over yet whose attendance is not taken; without times, the first
// whose attendance is not taken. -1 when there is none.
export function nextLesson(plan: DayPlan, taken: (sectionId: string) => boolean) {
  if (plan.when !== 'today') return -1;
  return plan.lessons.findIndex(l => {
    const end = lessonEnd(l);
    return (!end || end > plan.now) && !taken(l.sectionId);
  });
}
