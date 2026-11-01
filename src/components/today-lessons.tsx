import Link from 'next/link';
import {CalendarDays} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {holidayOn, weekdayNames, type CalendarSnapshot} from '@/domain/calendar';
import type {AcademicSnapshot} from '@/domain/academic';
// «حصص اليوم» on the dashboard: today's lessons from the timetable, in Baghdad time. Nothing is shown on a day without
// lessons, except a holiday's name.
export function TodayLessons({
  calendar,
  academic,
  href,
  now,
}: {
  calendar: CalendarSnapshot;
  academic: AcademicSnapshot | null;
  href: string;
  now: number;
}) {
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date(now));
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const holiday = holidayOn(calendar.holidays, today);
  const lessons = calendar.slots.filter(s => s.weekday === weekday).sort((a, b) => a.period - b.period);
  if (!holiday && !lessons.length) return null;
  const section = (id: string) => {
    const s = academic?.sections.find(x => x.id === id);
    const c = academic?.classes.find(x => x.id === s?.classId);
    return c && s ? `${c.name} · ${s.name}` : '';
  };
  const subject = (id: string | null) => (id ? (academic?.subjects.find(x => x.id === id)?.name ?? '') : '');
  return (
    <section aria-labelledby="today-lessons" className="panel mb-5 p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="today-lessons" className="flex items-center gap-2 text-lg font-bold">
          <CalendarDays className="size-5 text-primary" />
          {ar.timetable.today} · {weekdayNames[weekday]}
        </h2>
        <Link href={href} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
          {ar.timetable.title}
        </Link>
      </div>
      {holiday ? (
        <p className="text-sm">{holiday.name}</p>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {lessons.map(l => (
            <li key={l.id} className="flex items-center gap-3 rounded-xl bg-muted p-3 text-sm">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground font-bold">
                {l.period}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {section(l.sectionId) || ar.timetable.archivedSection}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {subject(l.subjectId)}
                  {l.startsAt && (
                    <bdi dir="ltr" className="ms-1">
                      {l.startsAt}
                      {l.endsAt ? `–${l.endsAt}` : ''}
                    </bdi>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
