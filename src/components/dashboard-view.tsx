import Link from 'next/link';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarX,
  ClipboardList,
  FilePen,
  FileText,
  PenLine,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {numberLocale} from '@/lib/digits';
import {getDigits} from '@/server/digits';
import {adminAr} from '@/i18n/admin-ar';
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
  classes: {id: string; name: string; sections: string[]; students: number}[];
  weekAttendance: {total: number; present: number; absent: number};
  gradesEntered: number;
  examCount: number;
};

// Home: the four daily tasks first, then a compact summary. Subscription only appears when it needs attention.
export async function DashboardView({
  data,
  now,
  demo = false,
  admin = false,
  spaces = [],
}: {
  data: DashboardData;
  now: number;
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
  const date = new Intl.DateTimeFormat('ar-IQ', {dateStyle: 'medium', timeZone: 'Asia/Baghdad'});
  const daysLeft = Math.ceil((Date.parse(data.periodEnd) - now) / 86400000);
  const expired = !['trialing', 'active'].includes(data.status) || daysLeft <= 0;
  const endingSoon = !expired && daysLeft <= 14;
  const actions = [
    {
      title: ar.quickGrades,
      hint: ar.quickGradesHint,
      icon: ClipboardList,
      href: href('/grades'),
      tone: 'bg-amber-500/12 text-amber-600 dark:text-amber-400',
    },
    {
      title: ar.quickAttendance,
      hint: ar.quickAttendanceHint,
      icon: CalendarCheck,
      href: href('/attendance'),
      tone: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
    },
    {
      title: ar.quickStudent,
      hint: ar.quickStudentHint,
      icon: UserPlus,
      href: href('/students'),
      tone: 'bg-blue-500/12 text-blue-600 dark:text-blue-400',
    },
    {
      title: ar.quickReports,
      hint: ar.quickReportsHint,
      icon: FileText,
      href: href('/reports'),
      tone: 'bg-violet-500/12 text-violet-600 dark:text-violet-400',
    },
  ];
  const stats = [
    [ar.students, data.studentCount],
    [ar.classes, data.classCount],
    [ar.subjects, data.subjectCount],
  ] as const;
  return (
    <div className="space-y-6">
      <div className="page-head">
        <div>
          <h1>
            {ar.hello}، {data.teacher}
          </h1>
          <p>
            {data.school}
            {data.yearName && (
              <>
                {' · '}
                <bdi>{data.yearName}</bdi>
              </>
            )}
          </p>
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
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${expired ? 'border-red-500/30 bg-red-500/8' : 'border-amber-500/30 bg-amber-500/8'}`}
        >
          <p className="flex items-center gap-2">
            <AlertTriangle className={`size-5 shrink-0 ${expired ? 'text-red-600' : 'text-amber-600'}`} />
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
      <section aria-labelledby="quick-title">
        <h2 id="quick-title" className="sr-only">
          {ar.quickActions}
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {actions.map(a => (
            <Link
              key={a.title}
              href={a.href}
              className="panel flex min-h-28 flex-col justify-between gap-3 p-4 transition-colors hover:border-primary"
            >
              <span className={`grid size-11 place-items-center rounded-xl ${a.tone}`}>
                <a.icon className="size-5" />
              </span>
              <span>
                <span className="block font-bold">{a.title}</span>
                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{a.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
      <dl className="panel grid grid-cols-3 py-4 text-center">
        {stats.map(([label, value]) => (
          <div key={label} className="border-s border-border px-2 first:border-s-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-xl font-bold">{num.format(value)}</dd>
          </div>
        ))}
      </dl>
      <section className="panel p-4 sm:p-6" aria-labelledby="classes-title">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="classes-title" className="font-bold">
            {ar.yourClasses}
          </h2>
          <Link href={href('/academic', {tab: 'classes'})} className="text-sm font-semibold text-primary">
            {ar.manage}
          </Link>
        </div>
        {!data.classes.length ? (
          <p className="text-sm text-muted-foreground">{ar.noClassesYet}</p>
        ) : (
          <StageGroups items={data.classes} nameOf={c => c.name}>
            {list => (
              <ul className="divide-y divide-border">
                {list.map(c => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {ar.studentsShort(c.students)}
                        {c.sections.length > 1 && ` · ${ar.sections}: ${c.sections.join('، ')}`}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link
                        href={href('/grades', {class: c.id})}
                        prefetch={false}
                        className="btn-secondary min-h-10! px-3! text-xs!"
                      >
                        {ar.grades}
                      </Link>
                      <Link
                        href={href('/attendance', {class: c.id})}
                        prefetch={false}
                        className="btn-secondary min-h-10! px-3! text-xs!"
                      >
                        {ar.attendance}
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
        <h2 id="overview-title" className="font-bold">
          {ar.overviewTitle}
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(
            [
              [
                ar.weekAttendanceRate,
                data.weekAttendance.total
                  ? `${Math.round((data.weekAttendance.present / data.weekAttendance.total) * 100)}%`
                  : '—',
                CalendarCheck,
                'text-emerald-600 dark:text-emerald-400',
                data.weekAttendance.total ? ar.weekAttendanceHint(data.weekAttendance.total) : ar.noAttendanceThisWeek,
              ],
              [ar.weekAbsences, data.weekAttendance.absent, CalendarX, 'text-red-600 dark:text-red-400', ar.thisWeek],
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
          {ar.subscription}: {ar[data.status]} · {ar.until} {date.format(new Date(data.periodEnd))}
        </p>
      )}
    </div>
  );
}
