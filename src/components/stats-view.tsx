'use client';
import {useMemo, useState} from 'react';
import {BarChart3} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {buildStats} from '@/domain/stats';
import type {ReportSnapshot} from '@/domain/reports';
import {formatNumber} from '@/lib/digits';
import {useDigits} from './digits-provider';
import {FollowUpList} from './follow-up-list';

const t = ar.statsPage;
// A share shown as a number with a thin bar beside it (one hue; the number is always written, so the bar is never
// the only way to read it). The title gives the exact value on hover.
function Share({value, label}: {value: number | null; label: string}) {
  const digits = useDigits();
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const text = `${formatNumber(value, digits, {maximumFractionDigits: 1})}%`;
  return (
    <span className="flex items-center gap-1.5" title={`${label}: ${text}`}>
      <span className="w-11 shrink-0 text-left font-bold tabular-nums" dir="ltr">
        {text}
      </span>
      <span className="h-2 min-w-4 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary" style={{width: `${Math.min(100, value)}%`}} />
      </span>
    </span>
  );
}
function Tile({label, value, hint}: {label: string; value: string; hint?: string}) {
  return (
    <div className="panel p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold">
        <bdi dir="ltr">{value}</bdi>
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
export function StatsView({
  initial,
  demo = false,
  teacher = '',
}: {
  initial: ReportSnapshot;
  demo?: boolean;
  teacher?: string;
}) {
  const digits = useDigits();
  const a = initial.grades.roster.academic;
  const [yearId, setYearId] = useState(a.years.find(y => y.isCurrent)?.id ?? a.years[0]?.id ?? '');
  const [classId, setClassId] = useState('');
  const classes = a.classes.filter(c => c.yearId === yearId && !c.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const s = useMemo(() => buildStats(initial, yearId, classId || null), [initial, yearId, classId]);
  const n = (v: number | null, max = 1) => (v === null ? '—' : formatNumber(v, digits, {maximumFractionDigits: max}));
  const pct = (v: number | null) => (v === null ? '—' : `${n(v)}%`);
  const monthName = (m: string) =>
    new Intl.DateTimeFormat('ar-IQ', {month: 'long', timeZone: 'UTC'}).format(new Date(`${m}-01T00:00:00Z`));
  return (
    <div className="space-y-5">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <BarChart3 className="size-7 text-primary" />
          {t.title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t.hint}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:max-w-xl">
        <label className="field">
          <span>{t.year}</span>
          <select
            className="control"
            value={yearId}
            onChange={e => {
              setYearId(e.target.value);
              setClassId('');
            }}
          >
            {a.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t.cls}</span>
          <select className="control" value={classId} onChange={e => setClassId(e.target.value)}>
            <option value="">{t.allClasses}</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t.students} value={n(s.students, 0)} />
        <Tile
          label={t.passRate}
          value={pct(s.passRate)}
          hint={t.passRateOf(n(s.passed, 0), n(s.decided, 0), n(s.incomplete, 0))}
        />
        <Tile label={t.attendanceRate} value={pct(s.attendanceRate)} />
        <Tile label={t.absences} value={n(s.absences, 0)} />
      </div>
      <FollowUpList snapshot={initial} yearId={yearId} classId={classId || null} teacher={teacher} />
      <section className="panel overflow-hidden" aria-labelledby="stats-classes">
        <h2 id="stats-classes" className="border-b border-border px-4 py-3 font-bold">
          {t.byClass}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-muted text-xs">
              <tr>
                <th className="px-3 py-2">{t.cls}</th>
                <th className="px-3 py-2">{t.students}</th>
                <th className="hidden px-3 py-2 sm:table-cell">{t.passed}</th>
                <th className="hidden px-3 py-2 sm:table-cell">{t.failed}</th>
                <th className="hidden px-3 py-2 sm:table-cell">{t.incomplete}</th>
                <th className="w-1/4 px-3 py-2">{t.passRate}</th>
                <th className="w-1/4 px-3 py-2">{t.attendanceRate}</th>
              </tr>
            </thead>
            <tbody>
              {s.classes.map(c => (
                <tr key={c.classId} className="border-t border-border">
                  <th className="px-3 py-2 font-semibold">{c.name}</th>
                  <td className="px-3 py-2">{n(c.students, 0)}</td>
                  <td className="hidden px-3 py-2 sm:table-cell">{n(c.passed, 0)}</td>
                  <td className="hidden px-3 py-2 sm:table-cell">{n(c.failed, 0)}</td>
                  <td className="hidden px-3 py-2 sm:table-cell">{n(c.incomplete, 0)}</td>
                  <td className="px-3 py-2">
                    <Share value={c.rate} label={`${c.name} · ${t.passRate}`} />
                  </td>
                  <td className="px-3 py-2">
                    <Share value={c.attendance} label={`${c.name} · ${t.attendanceRate}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel overflow-hidden" aria-labelledby="stats-subjects">
        <h2 id="stats-subjects" className="border-b border-border px-4 py-3 font-bold">
          {t.bySubject}
        </h2>
        {!s.subjects.length ? (
          <p className="p-4 text-sm text-muted-foreground">{t.noSubjects}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-muted text-xs">
                <tr>
                  <th className="px-3 py-2">{t.subject}</th>
                  <th className="hidden px-3 py-2 sm:table-cell">{t.passed}</th>
                  <th className="hidden px-3 py-2 sm:table-cell">{t.failed}</th>
                  <th className="hidden px-3 py-2 sm:table-cell">{t.incomplete}</th>
                  <th className="px-3 py-2">{t.average}</th>
                  <th className="w-1/3 px-3 py-2">{t.passRate}</th>
                </tr>
              </thead>
              <tbody>
                {s.subjects.map(x => (
                  <tr key={`${x.classId}:${x.subject}`} className="border-t border-border">
                    <th className="px-3 py-2 font-semibold">
                      {x.subject}
                      {!classId && (
                        <span className="block text-xs font-normal text-muted-foreground">{x.className}</span>
                      )}
                    </th>
                    <td className="hidden px-3 py-2 sm:table-cell">{n(x.passed, 0)}</td>
                    <td className="hidden px-3 py-2 sm:table-cell">{n(x.failed, 0)}</td>
                    <td className="hidden px-3 py-2 sm:table-cell">{n(x.incomplete, 0)}</td>
                    <td className="px-3 py-2">
                      {n(x.average, 2)}
                      {x.average !== null && <span className="text-xs text-muted-foreground"> / {n(x.scale, 0)}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <Share value={x.rate} label={`${x.subject} · ${t.passRate}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel overflow-hidden" aria-labelledby="stats-months">
        <h2 id="stats-months" className="border-b border-border px-4 py-3 font-bold">
          {t.byMonth}
        </h2>
        {!s.months.length ? (
          <p className="p-4 text-sm text-muted-foreground">{t.noAttendance}</p>
        ) : (
          <table className="w-full text-right text-sm">
            <thead className="bg-muted text-xs">
              <tr>
                <th className="px-3 py-2">{t.month}</th>
                <th className="px-3 py-2">{t.absences}</th>
                <th className="w-1/2 px-3 py-2">{t.attendanceRate}</th>
              </tr>
            </thead>
            <tbody>
              {s.months.map(m => (
                <tr key={m.month} className="border-t border-border">
                  <th className="px-3 py-2 font-semibold">{monthName(m.month)}</th>
                  <td className="px-3 py-2">{n(m.absent, 0)}</td>
                  <td className="px-3 py-2">
                    <Share value={m.rate} label={`${monthName(m.month)} · ${t.attendanceRate}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
