import {weekdayNames, periodsOn, type CalendarSnapshot} from '@/domain/calendar';
import type {AcademicSnapshot} from '@/domain/academic';
import {dayPlan} from '@/domain/day-plan';
import {ar} from '@/i18n/ar';
import {dayText} from '@/lib/digits';

const t = ar.offlineTimetable;
// The weekly timetable from the copy on the device: the lessons of the day (or the next school day once today's are
// over) and the week's grid. Read only: changing the timetable needs the internet.
export function OfflineTimetable({
  calendar,
  academic,
  now,
}: {
  calendar?: CalendarSnapshot;
  academic: AcademicSnapshot;
  now: number;
}) {
  if (!calendar?.slots.length) return <p className="panel p-5 text-sm leading-7">{calendar ? t.empty : t.notSaved}</p>;
  const name = (id: string) => {
    const s = academic.sections.find(x => x.id === id);
    const c = academic.classes.find(x => x.id === s?.classId);
    return c && s ? `${c.name} · ${s.name}` : ar.timetable.archivedSection;
  };
  const subject = (id: string | null) => (id ? (academic.subjects.find(x => x.id === id)?.name ?? '') : '');
  const plan = dayPlan(calendar, now);
  const title =
    plan.when === 'today'
      ? ar.teacherDay.todayTitle
      : plan.when === 'tomorrow'
        ? ar.teacherDay.tomorrowTitle
        : ar.teacherDay.laterTitle(weekdayNames[plan.weekday]);
  const rows = Math.max(0, ...calendar.weekdays.map(d => periodsOn(calendar, d)));
  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">{t.hint}</p>
      <section aria-labelledby="off-day" className="panel space-y-3 p-5">
        <h2 id="off-day" className="font-bold">
          {title} <span className="text-sm font-normal text-muted-foreground">{dayText(plan.date)}</span>
        </h2>
        <ol className="space-y-2">
          {plan.lessons.map(l => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm"
            >
              <span className="font-bold tabular-nums">{l.startsAt ?? ar.teacherDay.period(String(l.period))}</span>
              <span className="min-w-0 flex-1 truncate">{name(l.sectionId)}</span>
              <span className="truncate text-xs text-muted-foreground">{subject(l.subjectId)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="off-week" className="panel space-y-3 p-5">
        <h2 id="off-week" className="font-bold">
          {t.week}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className="p-2 text-start">{t.day}</th>
                {Array.from({length: rows}, (_, i) => (
                  <th key={i} className="p-2 text-center text-xs font-semibold">
                    {i + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calendar.weekdays.map(d => (
                <tr key={d} className="border-t border-border">
                  <th scope="row" className="p-2 text-start">
                    {weekdayNames[d]}
                  </th>
                  {Array.from({length: rows}, (_, i) => {
                    const slot =
                      i < periodsOn(calendar, d)
                        ? calendar.slots.find(s => s.weekday === d && s.period === i + 1)
                        : undefined;
                    return (
                      <td key={i} className="p-1 text-center align-top">
                        {slot ? (
                          <span className="block rounded-lg bg-muted px-1 py-1 text-xs leading-5">
                            {name(slot.sectionId)}
                            <span className="block text-muted-foreground">{subject(slot.subjectId)}</span>
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
