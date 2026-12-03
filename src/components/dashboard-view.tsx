import Link from 'next/link';
import {AlertTriangle, CalendarCheck, CalendarX, ChevronLeft, FilePen, PenLine, ShieldCheck, Users} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {numberLocale, instantText} from '@/lib/digits';
import {getDigits} from '@/server/digits';
import {adminAr} from '@/i18n/admin-ar';
import {weekdayNames} from '@/domain/calendar';
import {lessonEnd, nextLesson, type DayPlan} from '@/domain/day-plan';
import type {AcademicSnapshot} from '@/domain/academic';
import {StageGroups} from './class-options';

export type DashboardData = {
  workspaceId: string;
  teacher: string;
  school: string;
  yearName: string | null;
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
  periodEnd: string;
  studentCount: number;
  classCount: number;
  sectionCount: number;
  subjectCount: number;
  // rate: this month's attendance in percent, null before any is taken.
  classes: {id: string; name: string; sections: string[]; students: number; rate?: number | null}[];
  weekAttendance: {total: number; present: number; absent: number};
  gradesEntered: number;
  examCount: number;
  // Today's daily attendance per section, and students with five absences or more.
  todayAttendance?: {section: string; total: number; absent: number}[];
  absenceAlerts?: {name: string; class_name: string; section_name: string; absent: number}[];
};

const t = ar.teacherDay;
const card = 'panel p-5 sm:p-6';

// Home, in the order of a teacher's day: the lessons of the day (or of the next school day once today's are over)
// with one action each, then what needs attention, then the classes and a short summary.
export async function DashboardView({
  data,
  now,
  plan = null,
  academic = null,
  demo = false,
  admin = false,
  spaces = [],
}: {
  data: DashboardData;
  now: number;
  // Null: no timetable yet.
  plan?: DayPlan | null;
  academic?: AcademicSnapshot | null;
  demo?: boolean;
  admin?: boolean;
  spaces?: {id: string; name: string}[];
}) {
  const href = (path: string, extra: Record<string, string> = {}) => {
    const query = new URLSearchParams(extra);
    if (!demo) query.set('workspace', data.workspaceId);
    const q = query.toString();
    return `${demo ? '/demo' : ''}${path}${q ? `?${q}` : ''}`;
  };
  const num = new Intl.NumberFormat(numberLocale(await getDigits()));
  // Digit by digit, so 08:00 keeps its zeros.
  const digits = (s: string) => s.replace(/\d/g, d => num.format(Number(d)));
  const today = new Intl.DateTimeFormat('ar-IQ', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Baghdad',
  });
  const daysLeft = Math.ceil((Date.parse(data.periodEnd) - now) / 86400000);
  const expired = !['trialing', 'active'].includes(data.status) || daysLeft <= 0;
  const endingSoon = !expired && daysLeft <= 14;
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Baghdad'}).format(now)
  );

  // The lessons, with their section and subject names and where attendance stands.
  const sectionName = (id: string) => {
    const s = academic?.sections.find(x => x.id === id);
    const c = academic?.classes.find(x => x.id === s?.classId);
    return c && s ? `${c.name} · ${s.name}` : ar.timetable.archivedSection;
  };
  const subjectName = (id: string | null) => (id ? (academic?.subjects.find(x => x.id === id)?.name ?? '') : '');
  const attendance = new Map((data.todayAttendance ?? []).filter(a => a.total > 0).map(a => [a.section, a]));
  const isToday = plan?.when === 'today';
  const taken = (section: string) => isToday && attendance.has(section);
  const next = plan ? nextLesson(plan, taken) : -1;
  const lessons = (plan?.lessons ?? []).map((l, i) => {
    const end = lessonEnd(l);
    const over = isToday && !!end && end <= plan!.now;
    const done = taken(l.sectionId);
    return {
      ...l,
      where: sectionName(l.sectionId),
      subject: subjectName(l.subjectId),
      done,
      absent: attendance.get(l.sectionId)?.absent ?? 0,
      isNext: i === next,
      missed: isToday && over && !done,
      // Lessons already over and taken recede.
      quiet: isToday && done,
    };
  });
  const doneCount = lessons.filter(l => l.done).length;
  const missed = lessons.filter(l => l.missed);
  const upcoming = lessons[next];
  const when = plan?.when === 'tomorrow' ? t.tomorrow : plan ? t.onDay(weekdayNames[plan.weekday]) : '';
  const timeOf = (l: {startsAt: string | null}) => (l.startsAt ? digits(l.startsAt) : '');
  // One line under the greeting: what is left today and the next lesson, or when the next school day starts.
  const left = lessons.filter(l => !l.done && !l.missed).length;
  const nextLine = upcoming
    ? upcoming.startsAt
      ? t.nextAt(timeOf(upcoming), upcoming.where)
      : t.nextIn(upcoming.where)
    : '';
  const headline = !plan
    ? ''
    : isToday
      ? left
        ? `${t.left(num.format(left), left)}، ${nextLine}`
        : t.dayOver
      : [
          plan.holiday ? t.holidayToday(plan.holiday.name) : t.dayOver,
          lessons.length ? t.firstAt(when, num.format(lessons.length), lessons.length, timeOf(lessons[0])) : '',
        ]
          .filter(Boolean)
          .join(' ');

  // Needs attention: built only from what the platform knows; each item opens the place to fix it.
  const alerts = [
    ...(missed.length
      ? [
          {
            key: 'missed',
            title: t.missed(num.format(missed.length), missed.length),
            text: missed.map(l => l.where).join('، '),
            href: href('/attendance', {section: missed[0].sectionId}),
            tone: 'warning' as const,
          },
        ]
      : []),
    ...((data.absenceAlerts ?? []).length
      ? [
          {
            key: 'absences',
            title: t.manyAbsences(num.format(data.absenceAlerts!.length), data.absenceAlerts!.length),
            text: data
              .absenceAlerts!.slice(0, 3)
              .map(a => `${a.name} (${num.format(a.absent)})`)
              .join('، '),
            href: href('/reports'),
            tone: 'danger' as const,
          },
        ]
      : []),
    ...(!plan && data.studentCount > 0
      ? [
          {
            key: 'timetable',
            title: t.addTimetable,
            text: t.noTimetable,
            href: href('/timetable'),
            tone: 'muted' as const,
          },
        ]
      : []),
  ];
  const tones = {
    warning: {box: 'bg-warning/8', text: 'text-warning', dot: 'bg-warning'},
    danger: {box: 'bg-danger/8', text: 'text-danger', dot: 'bg-danger'},
    muted: {box: 'bg-muted', text: 'text-foreground', dot: 'bg-muted-foreground'},
  };

  const title = !plan
    ? t.todayTitle
    : isToday
      ? t.todayTitle
      : plan.when === 'tomorrow'
        ? t.tomorrowTitle
        : t.laterTitle(weekdayNames[plan.weekday]);

  return (
    <div className="space-y-7">
      <div className="page-head">
        <div>
          <p className="text-sm text-muted-foreground">
            {today.format(now)}
            {data.yearName && (
              <>
                {' · '}
                <bdi>{data.yearName}</bdi>
              </>
            )}
          </p>
          <h1>
            {hour < 12 ? t.morning : t.evening}، {data.teacher}
          </h1>
          {headline ? <p>{headline}</p> : <p>{data.school}</p>}
        </div>
        {admin && (
          <Link href="/admin" className="btn-secondary gap-2">
            <ShieldCheck className="size-4" />
            {adminAr.title}
          </Link>
        )}
      </div>
      {spaces.length > 1 && (
        <nav aria-label={ar.workspaces} className="flex flex-wrap gap-2">
          {spaces.map(s => (
            <Link
              key={s.id}
              href={`/dashboard?workspace=${s.id}`}
              aria-current={s.id === data.workspaceId ? 'page' : undefined}
              className={`rounded-full border px-4 py-2 text-sm ${s.id === data.workspaceId ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}
            >
              {s.name}
            </Link>
          ))}
        </nav>
      )}
      {(expired || endingSoon) && (
        <div
          role={expired ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${expired ? 'border-danger/30 bg-danger/8' : 'border-warning/30 bg-warning/8'}`}
        >
          <p className="flex items-center gap-2">
            <AlertTriangle className={`size-5 shrink-0 ${expired ? 'text-danger' : 'text-warning'}`} />
            {expired ? ar.subscriptionExpiredNotice : `${ar.subscriptionEndsIn} ${num.format(daysLeft)} ${ar.days}`}
          </p>
          <Link href={href('/subscription')} className="btn-primary">
            {ar.renewSubscription}
          </Link>
        </div>
      )}
      {data.studentCount === 0 && (
        <Link
          href={href('/students')}
          className="flex items-center gap-4 rounded-2xl bg-primary p-5 text-primary-foreground"
        >
          <Users className="size-8 shrink-0" />
          <span>
            <span className="block text-lg font-bold">{ar.startWithStudents}</span>
            <span className="block text-sm opacity-90">{ar.startWithStudentsHint}</span>
          </span>
        </Link>
      )}

      <div className="flex flex-wrap items-start gap-5">
        <section aria-labelledby="day-title" className={`${card} min-w-0 flex-[2_1_30rem]`}>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="day-title" className="text-lg font-bold">
              {title}
              {plan && !isToday && <span className="ms-2 text-sm font-normal text-muted-foreground">{t.dayOver}</span>}
            </h2>
            {isToday && lessons.length > 0 ? (
              <span className="text-sm text-muted-foreground">
                {t.taken(num.format(doneCount), num.format(lessons.length))}
              </span>
            ) : (
              <Link href={href('/timetable')} className="text-sm font-semibold text-primary">
                {t.timetable}
              </Link>
            )}
          </div>
          {!plan ? (
            <div className="rounded-xl bg-muted p-4 text-sm">
              <p>{t.noTimetable}</p>
              <Link href={href('/timetable')} className="btn-primary mt-3">
                {t.addTimetable}
              </Link>
            </div>
          ) : !lessons.length ? (
            <p className="rounded-xl bg-muted p-4 text-sm">
              {plan.holiday ? t.holidayToday(plan.holiday.name) : t.noLessonsSoon}
            </p>
          ) : (
            <ol className="space-y-2">
              {lessons.map(l => (
                <li
                  key={l.id}
                  className={`grid min-h-16 grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border px-3.5 py-2.5 ${l.isNext ? 'border-primary bg-primary/5' : 'border-border'}`}
                >
                  <div>
                    <div className={`font-bold ${l.quiet ? 'text-muted-foreground' : ''}`}>
                      {l.startsAt ? <bdi dir="ltr">{timeOf(l)}</bdi> : t.period(num.format(l.period))}
                    </div>
                    {l.isNext && <div className="text-xs font-bold text-primary">{t.next}</div>}
                  </div>
                  <div className="min-w-0">
                    <p className={`truncate font-semibold ${l.quiet ? 'text-muted-foreground' : ''}`}>{l.where}</p>
                    {l.subject && <p className="truncate text-xs text-muted-foreground">{l.subject}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {l.done ? (
                      <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-success/10 px-3 text-sm font-semibold text-success">
                        <CalendarCheck className="size-4" aria-hidden="true" />
                        {t.absences(l.absent, num.format(l.absent))}
                      </span>
                    ) : isToday ? (
                      <>
                        {l.missed && <span className="text-xs font-semibold text-warning">{t.notTaken}</span>}
                        <Link
                          href={href('/attendance', {section: l.sectionId})}
                          className={l.isNext ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                        >
                          {t.takeAttendance}
                        </Link>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="attention-title" className={`${card} min-w-0 flex-[1_1_17rem]`}>
          <div className="mb-3 flex items-center gap-2">
            <h2 id="attention-title" className="text-lg font-bold">
              {t.attention}
            </h2>
            {alerts.length > 0 && (
              <span className="grid h-6 min-w-6 place-items-center rounded-full bg-foreground px-1.5 text-xs font-bold text-background">
                {num.format(alerts.length)}
              </span>
            )}
          </div>
          {!alerts.length ? (
            <p className="text-sm text-muted-foreground">{t.allClear}</p>
          ) : (
            <ul className="space-y-2">
              {alerts.map(a => (
                <li key={a.key}>
                  <Link href={a.href} className={`flex items-center gap-3 rounded-xl p-3 ${tones[a.tone].box}`}>
                    <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tones[a.tone].dot}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block font-semibold ${tones[a.tone].text}`}>{a.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{a.text}</span>
                    </span>
                    <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="classes-title" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="classes-title" className="text-lg font-bold">
            {ar.yourClasses}
            <span className="ms-2 text-sm font-normal text-muted-foreground">
              {ar.studentsShort(data.studentCount).replace(/\d+/, n => num.format(Number(n)))}
            </span>
          </h2>
          <Link href={href('/academic', {tab: 'classes'})} className="text-sm font-semibold text-primary">
            {ar.manage}
          </Link>
        </div>
        {!data.classes.length ? (
          <p className="panel p-5 text-sm text-muted-foreground">{ar.noClassesYet}</p>
        ) : (
          <StageGroups items={data.classes} nameOf={c => c.name}>
            {list => (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
                {list.map(c => (
                  <li key={c.id} className="panel flex flex-col gap-3 p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-bold">{c.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {ar.studentsShort(c.students).replace(/\d+/, n => num.format(Number(n)))}
                      </p>
                    </div>
                    {c.sections.length > 1 && (
                      <p className="-mt-2 text-xs text-muted-foreground">
                        {ar.sections}: {c.sections.join('، ')}
                      </p>
                    )}
                    <div>
                      <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                        <span>{t.monthAttendance}</span>
                        {c.rate != null && <b className="text-foreground">{num.format(c.rate)}٪</b>}
                      </div>
                      {c.rate != null ? (
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-success" style={{width: `${c.rate}%`}} />
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">{t.noAttendanceYet}</p>
                      )}
                    </div>
                    <div className="mt-auto flex gap-2">
                      <Link
                        href={href('/attendance', {class: c.id})}
                        prefetch={false}
                        className="btn-secondary btn-sm flex-1"
                      >
                        {ar.attendance}
                      </Link>
                      <Link
                        href={href('/grades', {class: c.id})}
                        prefetch={false}
                        className="btn-secondary btn-sm flex-1"
                      >
                        {ar.grades}
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </StageGroups>
        )}
      </section>

      <section aria-labelledby="overview-title" className="space-y-3">
        <h2 id="overview-title" className="text-lg font-bold">
          {ar.overviewTitle}
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(
            [
              [
                ar.weekAttendanceRate,
                data.weekAttendance.total
                  ? `${num.format(Math.round((data.weekAttendance.present / data.weekAttendance.total) * 100))}٪`
                  : '—',
                CalendarCheck,
                'text-success',
                data.weekAttendance.total ? ar.weekAttendanceHint(data.weekAttendance.total) : ar.noAttendanceThisWeek,
              ],
              [ar.weekAbsences, data.weekAttendance.absent, CalendarX, 'text-danger', ar.thisWeek],
              [ar.gradesEntered, data.gradesEntered, PenLine, 'text-primary', data.yearName ?? ''],
              [ar.savedExams, data.examCount, FilePen, 'text-violet-600 dark:text-violet-400', ar.examsHint],
            ] as const
          ).map(([label, value, Icon, tone, hint]) => (
            <div key={label} className="panel flex flex-col p-4">
              <dt className="order-2 text-sm">{label}</dt>
              <dd className="order-1">
                <Icon className={`size-5 ${tone}`} aria-hidden="true" />
                <span className="mt-2 block text-2xl font-bold">
                  {typeof value === 'number' ? num.format(value) : value}
                </span>
              </dd>
              {hint && (
                <dd className="order-3 mt-1 text-xs text-muted-foreground">
                  <bdi>{hint}</bdi>
                </dd>
              )}
            </div>
          ))}
        </dl>
      </section>
      {!expired && !endingSoon && (
        <p className="text-center text-xs text-muted-foreground">
          {ar.subscription}: {ar[data.status]} · {ar.until} {instantText(data.periodEnd)}
        </p>
      )}
    </div>
  );
}
