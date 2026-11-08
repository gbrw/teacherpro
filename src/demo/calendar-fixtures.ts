import {emptyCalendar, type CalendarSnapshot} from '@/domain/calendar';
import type {AcademicSnapshot} from '@/domain/academic';
// A demo week: the current year's sections in turn, four lessons with times on every working day.
export function createDemoCalendar(a: AcademicSnapshot): CalendarSnapshot {
  const year = a.years.find(y => y.isCurrent) ?? a.years[0];
  const sections = a.sections.filter(x => x.yearId === year?.id && !x.archived);
  const times = [
    ['08:00', '08:45'],
    ['08:50', '09:35'],
    ['09:50', '10:35'],
    ['10:40', '11:25'],
  ];
  return {
    ...emptyCalendar,
    slots: sections.length
      ? emptyCalendar.weekdays.flatMap(weekday =>
          times.map(([startsAt, endsAt], i) => ({
            id: `00000000-0000-4000-8000-0000000009${weekday}${i}`,
            weekday,
            period: i + 1,
            sectionId: sections[(weekday + i) % sections.length].id,
            subjectId: a.subjects[i % Math.max(a.subjects.length, 1)]?.id ?? null,
            startsAt,
            endsAt,
            note: '',
            version: 1,
          }))
        )
      : [],
  };
}
