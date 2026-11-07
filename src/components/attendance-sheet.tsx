'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {CalendarCheck, CheckCheck} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {ReportExport} from './report-export';
import {buildReport} from '@/domain/reports';
import {officialLayoutFor} from '@/domain/report-layout';
import {AcademicError} from '@/domain/academic';
import {
  attendanceCommandSchema,
  eligibleAttendance,
  type AttendanceCommand,
  type AttendanceSnapshot,
  type AttendanceStatus,
} from '@/domain/attendance';
import {defaultWeekdays, holidayOn, type Holiday} from '@/domain/calendar';
import {todayBaghdad} from '@/lib/digits';

const t = ar.attendanceSheet;
// One tap moves a cell to the next mark; the common pair (present, absent) comes first:
// ✓ present → ✗ absent → ت late → ع excused → ج leave → empty.
const cycle: (AttendanceStatus | null)[] = ['present', 'absent', 'late', 'excused', 'leave', null];
const mark: Record<AttendanceStatus, string> = {present: '✓', absent: '✗', excused: 'ع', late: 'ت', leave: 'ج'};
const tone: Record<AttendanceStatus, string> = {
  present: 'text-success',
  absent: 'text-danger',
  excused: 'text-warning',
  late: 'text-sky-600 dark:text-sky-400',
  leave: 'text-violet-600 dark:text-violet-400',
};
// Phones show the one-letter day marks of a paper register (ح ن ث ر خ ج س).
const shortDays = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
// The school's working days of a month (Sunday to Thursday unless the school set others), grouped into weeks that start
// on Sunday.
export function monthWeeks(month: string, weekdays: readonly number[] = defaultWeekdays) {
  const [y, m] = month.split('-').map(Number);
  const weeks: string[][] = [];
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (!weekdays.includes(dow)) continue;
    if (!weeks.length || dow === 0 || day(weeks.at(-1)!.at(-1)!).getUTCDay() >= dow) weeks.push([]);
    weeks.at(-1)!.push(iso(d));
  }
  return weeks;
}
function monthsBetween(start: string, end: string) {
  const out: string[] = [];
  for (let d = day(`${start.slice(0, 7)}-01`); iso(d) <= end; d.setUTCMonth(d.getUTCMonth() + 1))
    out.push(iso(d).slice(0, 7));
  return out;
}
// `saveLocal`: the offline page keeps every mark on the device first (its queue sends it when there is internet).
export function AttendanceSheet({
  initial,
  demo = false,
  saveLocal,
  weekdays = defaultWeekdays,
  holidays = [],
  section: openSection,
}: {
  initial: AttendanceSnapshot;
  demo?: boolean;
  saveLocal?: (cmd: AttendanceCommand) => Promise<void>;
  // The school calendar (migration 0046): working days and holidays; holidays cannot be marked.
  weekdays?: readonly number[];
  holidays?: Holiday[];
  // Opens on this section (from «سجّل الحضور» on the dashboard), when it is in the current year.
  section?: string;
}) {
  const [s, setS] = useState(initial);
  const ac = s.roster.academic;
  const current = ac.years.find(y => y.isCurrent) ?? ac.years[0];
  const [yearId, setYearId] = useState(current?.id ?? '');
  const year = ac.years.find(y => y.id === yearId);
  const classes = ac.classes.filter(c => c.yearId === yearId && !c.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const opened = openSection ? ac.sections.find(x => x.id === openSection && !x.archived) : undefined;
  const [classId, setClassId] = useState(
    (opened && classes.some(c => c.id === opened.classId) ? opened.classId : null) ?? classes[0]?.id ?? ''
  );
  const sections = ac.sections
    .filter(x => x.classId === classId && !x.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const [sectionId, setSectionId] = useState(
    (opened && sections.some(x => x.id === opened.id) ? opened.id : null) ?? sections[0]?.id ?? ''
  );
  const months = year ? monthsBetween(year.startsOn, year.endsOn) : [];
  const today = todayBaghdad();
  const [month, setMonth] = useState(months.includes(today.slice(0, 7)) ? today.slice(0, 7) : (months[0] ?? ''));
  const weeks = useMemo(() => (month ? monthWeeks(month, weekdays) : []), [month, weekdays]);
  const [week, setWeek] = useState(() =>
    Math.max(
      0,
      // The week holding today; on Friday or Saturday, the week that just ended.
      weeks.findLastIndex(w => w[0] <= today)
    )
  );
  const days = (weeks[Math.min(week, weeks.length - 1)] ?? []).filter(
    d => !year || (d >= year.startsOn && d <= year.endsOn)
  );
  const [pending, setPending] = useState<Record<string, AttendanceStatus | null>>({});
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const queue = useRef(Promise.resolve());
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  const readOnly = year?.status !== 'open';
  const place = {yearId, classId, sectionId};
  // Looked up for every student and day on screen: built once per snapshot instead of searching the whole year.
  const nameById = useMemo(() => new Map(s.roster.students.map(st => [st.id, st.name])), [s.roster.students]);
  const recordIndex = useMemo(() => {
    const m = new Map<string, AttendanceSnapshot['records'][number]>();
    for (const r of s.records) m.set(`${r.sessionId}:${r.enrollmentId}`, r);
    return m;
  }, [s.records]);
  const dayIndex = useMemo(() => {
    const m = new Map<string, AttendanceSnapshot['sessions'][number]>();
    for (const x of s.sessions) {
      const key = `${x.yearId}:${x.classId}:${x.sectionId}:${x.date}`;
      if (x.subjectId === null && !x.archived && !m.has(key)) m.set(key, x);
    }
    return m;
  }, [s.sessions]);
  const students = sectionId
    ? eligibleAttendance(s, place)
        .map(e => ({e, name: nameById.get(e.studentId)!}))
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    : [];
  const sessionOn = (snap: AttendanceSnapshot, date: string) =>
    snap.sessions.find(
      x =>
        x.yearId === yearId &&
        x.classId === classId &&
        x.sectionId === sectionId &&
        x.subjectId === null &&
        x.date === date &&
        !x.archived
    );
  const statusOf = (date: string, enrollmentId: string) => {
    const key = `${date}:${enrollmentId}`;
    if (key in pending) return pending[key];
    const session = dayIndex.get(`${yearId}:${classId}:${sectionId}:${date}`);
    return session ? (recordIndex.get(`${session.id}:${enrollmentId}`)?.status ?? null) : null;
  };
  async function send(snap: AttendanceSnapshot, raw: Record<string, unknown>) {
    const ws = snap.roster.academic.workspace;
    const cmd = attendanceCommandSchema.parse({
      ...raw,
      operationId: crypto.randomUUID(),
      workspaceId: ws.id,
      workspaceVersion: ws.version,
    }) as AttendanceCommand;
    const {applyDemoAttendance} = await import('@/demo/attendance-reducer');
    if (saveLocal) {
      const next = applyDemoAttendance(snap, cmd);
      await saveLocal(cmd);
      return next;
    }
    if (demo) return applyDemoAttendance(snap, cmd);
    const live = await import('@/offline/live-sync');
    // Once something waits on this device, later marks queue behind it so they reach the server in order.
    const offline = async () => {
      const next = applyDemoAttendance(snap, cmd);
      await live.queueOffline(ws.id, cmd, copy => ({
        ...copy,
        attendance: snap,
        grades: {...copy.grades, roster: snap.roster},
      }));
      setNotice(t.savedOnDevice);
      return next;
    };
    if (!navigator.onLine || (await live.pendingFor(ws.id).catch(() => 0))) return offline();
    let r: Response;
    try {
      r = await fetch('/api/attendance', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(cmd),
      });
    } catch (e) {
      if (live.isNetworkFailure(e)) return offline();
      throw e;
    }
    const data = await r.json();
    if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
    setNotice('');
    return data.state as AttendanceSnapshot;
  }
  // Saves are queued so quick taps reach the server in order; each uses the newest versions.
  function save(date: string, changes: {enrollmentId: string; status: AttendanceStatus | null}[], allPresent = false) {
    setError('');
    setPending(p => ({...p, ...Object.fromEntries(changes.map(c => [`${date}:${c.enrollmentId}`, c.status]))}));
    queue.current = queue.current.then(async () => {
      try {
        let snap = latest.current;
        let session = sessionOn(snap, date);
        if (!session) {
          snap = await send(snap, {
            action: 'session.create',
            ...place,
            subjectId: null,
            date,
            defaultPresent: allPresent,
            // The day id is chosen here so it is the same whether it is saved now or later from this device.
            sessionId: crypto.randomUUID(),
          });
          session = sessionOn(snap, date)!;
        }
        const records = changes
          .map(c => ({c, r: snap.records.find(r => r.sessionId === session!.id && r.enrollmentId === c.enrollmentId)}))
          .filter(x => x.r && x.r.status !== x.c.status)
          .map(x => ({
            enrollmentId: x.c.enrollmentId,
            baseVersion: x.r!.version,
            status: x.c.status,
            notes: x.r!.notes,
          }));
        if (records.length) snap = await send(snap, {action: 'attendance.save', sessionId: session.id, records});
        latest.current = snap;
        setS(snap);
      } catch (e) {
        const code =
          e instanceof AcademicError ? e.code : e instanceof Error ? (e.name !== 'Error' ? e.name : e.message) : '';
        setError((t.errors as Record<string, string>)[code] ?? t.errors.default);
      } finally {
        setPending(p => {
          const next = {...p};
          for (const c of changes) delete next[`${date}:${c.enrollmentId}`];
          return next;
        });
      }
    });
  }
  // The whole week, Sunday to Saturday. Days off, holidays and days outside the month or the year are closed.
  const sunday = days[0] ? iso(new Date(day(days[0]).getTime() - day(days[0]).getUTCDay() * 86400000)) : '';
  const fullWeek = sunday ? [0, 1, 2, 3, 4, 5, 6].map(i => iso(new Date(day(sunday).getTime() + i * 86400000))) : [];
  const usable = (d: string) => days.includes(d) && !holidayOn(holidays, d);
  const offDay = (d: string) => !weekdays.includes(day(d).getUTCDay());
  const label = (d: string) => new Intl.DateTimeFormat('ar-IQ', {weekday: 'long', timeZone: 'UTC'}).format(day(d));
  const monthName = (m: string) =>
    new Intl.DateTimeFormat('ar-IQ', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(day(`${m}-01`));
  return (
    <div className="space-y-5">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <CalendarCheck className="size-7 text-primary" />
            {t.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t.hint}</p>
        </div>
        {year && classId && month && fullWeek.length > 0 && (
          <ReportExport
            filename={`حضور ${ac.classes.find(c => c.id === classId)?.name ?? ''} ${t.week(Math.min(week, weeks.length - 1) + 1)} ${month}`.trim()}
            source={(() => {
              // The week shown on screen, Sunday to Saturday, kept inside the school year.
              const first = fullWeek[0] ?? `${month}-01`;
              const last = fullWeek.at(-1) ?? first;
              const options = {
                kind: 'attendance' as const,
                yearId,
                classId,
                sectionId: sections.length > 1 ? sectionId || null : null,
                bookId: null,
                studentId: null,
                from: first < year.startsOn ? year.startsOn : first,
                to: last > year.endsOn ? year.endsOn : last,
                includeInactive: false,
                header: '',
                footer: '',
                teacher: '',
                signature: '',
                orientation: 'portrait' as const,
                weekdays: [...weekdays],
              };
              const build = () =>
                buildReport(
                  {grades: {roster: s.roster, books: [], columns: [], cells: []}, attendance: s},
                  {...options, layout: officialLayoutFor('attendance')},
                  new Date().toISOString()
                );
              // Without internet the sheet is printed from what this page holds.
              return demo
                ? {kind: 'local' as const, build}
                : {kind: 'server' as const, workspaceId: ac.workspace.id, options, fallback: build};
            })()}
          />
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="field">
          <span>{t.year}</span>
          <select
            className="control"
            value={yearId}
            onChange={e => {
              const y = ac.years.find(x => x.id === e.target.value)!;
              const first = ac.classes
                .filter(c => c.yearId === y.id && !c.archived)
                .sort((a, b) => a.sortOrder - b.sortOrder)[0];
              setYearId(y.id);
              setClassId(first?.id ?? '');
              setSectionId(ac.sections.find(x => x.classId === first?.id && !x.archived)?.id ?? '');
              setMonth(monthsBetween(y.startsOn, y.endsOn)[0] ?? '');
              setWeek(0);
            }}
          >
            {ac.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.status !== 'open' ? ` · ${t.archived}` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t.cls}</span>
          <select
            className="control"
            value={classId}
            onChange={e => {
              setClassId(e.target.value);
              setSectionId(ac.sections.find(x => x.classId === e.target.value && !x.archived)?.id ?? '');
            }}
          >
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {sections.length > 1 && (
          <label className="field">
            <span>{t.section}</span>
            <select className="control" value={sectionId} onChange={e => setSectionId(e.target.value)}>
              {sections.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>{t.month}</span>
          <select
            className="control"
            value={month}
            onChange={e => {
              setMonth(e.target.value);
              setWeek(0);
            }}
          >
            {months.map(m => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t.weeks}>
        {weeks.map((w, i) => (
          <button
            key={w[0]}
            role="tab"
            aria-selected={i === week}
            onClick={() => setWeek(i)}
            className={`min-h-10 rounded-full border px-4 text-sm font-bold ${i === week ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
          >
            {t.week(i + 1)}
          </button>
        ))}
      </div>
      <p className="flex flex-wrap gap-4 text-sm">
        <span>
          <b className={tone.present}>✓</b> {t.present}
        </span>
        <span>
          <b className={tone.absent}>✗</b> {t.absent}
        </span>
        <span>
          <b className={tone.late}>ت</b> {t.late}
        </span>
        <span>
          <b className={tone.excused}>ع</b> {t.excused}
        </span>
        <span>
          <b className={tone.leave}>ج</b> {t.leave}
        </span>
        {readOnly && <span className="rounded-full bg-warning/15 px-3 text-warning">{t.readOnly}</span>}
      </p>
      {notice && !error && (
        <p role="status" className="rounded-xl bg-sky-500/10 p-3 text-sm text-sky-800 dark:text-sky-200">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {!students.length ? (
        <p className="panel p-6 text-sm">{t.empty}</p>
      ) : (
        // The whole week is always visible: a fixed layout shares the width between the name and the seven days.
        <div className="panel overflow-hidden">
          <table className="w-full table-fixed border-collapse text-center text-sm" aria-label={t.title}>
            <colgroup>
              <col className="w-[27%] sm:w-[22%]" />
              {fullWeek.map(d => (
                <col key={d} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-muted">
                <th scope="col" className="border border-border px-2 py-2 text-right sm:px-3">
                  {t.student}
                </th>
                {fullWeek.map(d => {
                  const open = usable(d);
                  // The ✓✓ button is a toggle: the first press marks every empty cell present; once the day is
                  // filled, the same press clears the ✓ marks again (absences and excuses stay).
                  const empty = students.filter(x => statusOf(d, x.e.id) === null);
                  const clear = !empty.length && students.some(x => statusOf(d, x.e.id) === 'present');
                  return (
                    <th
                      key={d}
                      scope="col"
                      className={`border border-border px-0.5 py-1.5 sm:px-2 ${open ? '' : 'text-muted-foreground'}`}
                    >
                      <span className="block truncate text-xs font-bold sm:text-sm">
                        <span className="sm:hidden">{shortDays[day(d).getUTCDay()]}</span>
                        <span className="hidden sm:inline">{label(d)}</span>
                      </span>
                      <span className="block text-[11px] font-normal text-muted-foreground">{Number(d.slice(8))}</span>
                      {(offDay(d) || holidayOn(holidays, d)) && (
                        <span
                          className="mt-0.5 block truncate text-[10px] font-normal"
                          title={holidayOn(holidays, d)?.name}
                        >
                          {holidayOn(holidays, d)?.name ?? t.holiday}
                        </span>
                      )}
                      {open && !readOnly && (
                        <button
                          className={`mx-auto mt-0.5 grid size-7 place-items-center rounded-lg hover:bg-primary/10 ${clear ? 'bg-primary text-primary-foreground hover:bg-primary/80' : 'text-primary'}`}
                          aria-label={clear ? t.clearPresentOn(label(d)) : t.allPresentOn(label(d))}
                          aria-pressed={clear}
                          title={clear ? t.clearPresent : t.allPresent}
                          onClick={() =>
                            clear
                              ? save(
                                  d,
                                  students
                                    .filter(x => statusOf(d, x.e.id) === 'present')
                                    .map(x => ({enrollmentId: x.e.id, status: null}))
                                )
                              : save(
                                  d,
                                  empty.map(x => ({enrollmentId: x.e.id, status: 'present' as const})),
                                  true
                                )
                          }
                        >
                          <CheckCheck className="size-4" />
                        </button>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {students.map(({e, name}) => (
                <tr key={e.id}>
                  <th
                    scope="row"
                    className="truncate border border-border bg-card px-2 py-2 text-right text-xs font-semibold sm:px-3 sm:text-sm"
                    title={name}
                  >
                    {name}
                  </th>
                  {fullWeek.map(d => {
                    const open = usable(d);
                    const st = open ? statusOf(d, e.id) : null;
                    const saving = `${d}:${e.id}` in pending;
                    return (
                      <td
                        key={d}
                        className={`border border-border p-0 ${open ? '' : offDay(d) || holidayOn(holidays, d) ? 'bg-muted' : 'bg-muted/50'}`}
                      >
                        <button
                          className={`h-11 w-full text-lg font-bold transition hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent ${st ? tone[st] : ''} ${saving ? 'opacity-60' : ''}`}
                          disabled={readOnly || !open}
                          aria-label={`${name} · ${label(d)}: ${st ? t.names[st] : t.unmarked}`}
                          onClick={() =>
                            save(d, [
                              {
                                enrollmentId: e.id,
                                status: cycle[(cycle.indexOf(st) + 1) % cycle.length],
                              },
                            ])
                          }
                        >
                          {st ? mark[st] : ''}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
