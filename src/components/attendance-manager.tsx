'use client';
import {useState, useRef, useEffect, useCallback, useSyncExternalStore} from 'react';
import {useSearchParams} from 'next/navigation';
import {History} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {AcademicError} from '@/domain/academic';
import {
  attendanceCommandSchema,
  attendanceDate,
  attendanceStates,
  attendanceStats,
  attendancePeriod,
  eligibleAttendance,
  type AttendanceSnapshot,
  type AttendanceStatus,
  type AttendanceRecord,
} from '@/domain/attendance';
const subscribeHydration = () => () => {};
const button = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-40';
const field = 'control';
type Draft = {status: AttendanceStatus | null; notes: string};
const errors: Record<string, string> = {
  FORBIDDEN: ar.academicDenied,
  YEAR_CLOSED: ar.attendanceReadonly,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  VERSION_CONFLICT: ar.academicConflict,
  OPERATION_CONFLICT: ar.academicConflict,
  INVALID_INPUT: ar.attendanceInvalid,
  INVALID_RECORD: ar.academicDenied,
  INVALID_PLACEMENT: ar.invalidPlacement,
  INVALID_SUBJECT: ar.noGradeSubject,
  DUPLICATE_SESSION: ar.duplicateSession,
  DATE_OUTSIDE_YEAR: ar.attendanceDateError,
  EMPTY_ROSTER: ar.attendanceEmptyRoster,
  NO_NEW_STUDENTS: ar.noNewStudents,
  ENTITY_ARCHIVED: ar.academicDenied,
  INVALID_TRANSITION: ar.academicDenied,
  RATE_LIMITED: ar.rateLimited,
};
const statusLabel = (value: AttendanceStatus | null) => (value ? ar[value] : ar.unmarked);
export function AttendanceManager({initial, demo = false}: {initial: AttendanceSnapshot; demo?: boolean}) {
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const params = useSearchParams();
  const academic = initial.roster.academic;
  const firstYear = params.get('year') ?? academic.years.find(y => y.isCurrent)?.id ?? '';
  const firstClass = params.get('class') ?? academic.classes.find(c => c.yearId === firstYear && !c.archived)?.id ?? '';
  const firstSection =
    params.get('section') ?? academic.sections.find(c => c.classId === firstClass && !c.archived)?.id ?? '';
  const firstSubject = params.get('subject') ?? '';
  const firstDate =
    params.get('date') ??
    initial.sessions
      .filter(
        r =>
          r.yearId === firstYear &&
          r.classId === firstClass &&
          r.sectionId === firstSection &&
          r.subjectId === (firstSubject || null) &&
          !r.archived
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0]?.date ??
    academic.years.find(y => y.id === firstYear)?.startsOn ??
    '';
  const [s, setS] = useState(initial);
  const [yearId, setYear] = useState(firstYear);
  const [classId, setClass] = useState(firstClass);
  const [sectionId, setSection] = useState(firstSection);
  const [subjectId, setSubject] = useState(firstSubject);
  const [date, setDate] = useState(firstDate);
  const [search, setSearch] = useState(initial.roster.students.find(st => st.id === params.get('student'))?.code ?? '');
  const [archived, setArchived] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [now] = useState(() => Date.now());
  const [mode, setMode] = useState<'create' | 'archive' | 'history' | null>(null);
  const [defaultPresent, setDefaultPresent] = useState(false);
  const [reason, setReason] = useState('');
  const [studentId, setStudentId] = useState('');
  const [from, setFrom] = useState(academic.years.find(y => y.id === firstYear)?.startsOn ?? '');
  const [to, setTo] = useState(firstDate);
  const [allSubjects, setAllSubjects] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{key: string; body: string} | null>(null);
  const ws = s.roster.academic.workspace;
  const year = s.roster.academic.years.find(y => y.id === yearId);
  const cls = s.roster.academic.classes.find(c => c.id === classId);
  const section = s.roster.academic.sections.find(r => r.id === sectionId);
  const dirty = Object.keys(drafts).length > 0;
  const matches = s.sessions.filter(
    r =>
      r.yearId === yearId && r.classId === classId && r.sectionId === sectionId && r.subjectId === (subjectId || null)
  );
  const session = matches.find(r => r.date === date && (archived || !r.archived));
  const duplicate = matches.some(r => r.date === date);
  const subscriptionWritable =
    ['active', 'trialing'].includes(ws.subscriptionStatus) && Date.parse(ws.subscriptionEndsAt) > now;
  const editable = hydrated && subscriptionWritable && year?.status === 'open' && !cls?.archived && !section?.archived;
  const rowEditable = editable && !session?.archived && !conflict;
  const records = s.records.filter(r => r.sessionId === session?.id);
  const effective = (r: AttendanceRecord) => drafts[r.enrollmentId] ?? {status: r.status, notes: r.notes};
  const eligible = eligibleAttendance(s, {yearId, classId, sectionId});
  const newStudents = eligible.filter(e => !records.some(r => r.enrollmentId === e.id)).length;
  const people = records
    .map(r => ({r, e: s.roster.enrollments.find(e => e.id === r.enrollmentId)!}))
    .map(p => ({...p, student: s.roster.students.find(st => st.id === p.e.studentId)!}))
    .filter(p => !search || `${p.student.name} ${p.student.code}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
  const stats = attendanceStats(records.map(effective));
  const disabled = busy || dirty || conflict || !editable;
  useEffect(() => {
    if (mode) dialog.current?.showModal();
    else dialog.current?.close();
  }, [mode]);
  useEffect(() => {
    if (!dirty) return;
    const leave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty]);
  const commit = useCallback(
    async (extra: Record<string, unknown>, captured?: Record<string, Draft>) => {
      const parsed = attendanceCommandSchema.safeParse({
        operationId: crypto.randomUUID(),
        workspaceId: s.roster.academic.workspace.id,
        workspaceVersion: s.roster.academic.workspace.version,
        ...extra,
      });
      if (!parsed.success) {
        setError(ar.attendanceInvalid);
        setPaused(true);
        return;
      }
      const key = JSON.stringify({...parsed.data, operationId: undefined});
      const body = retry.current?.key === key ? retry.current.body : JSON.stringify(parsed.data);
      retry.current = {key, body};
      setBusy(true);
      setError('');
      setMessage('');
      try {
        let next: AttendanceSnapshot;
        if (demo) {
          const {applyDemoAttendance} = await import('@/demo/attendance-reducer');
          next = applyDemoAttendance(s, JSON.parse(body));
        } else {
          const r = await fetch('/api/attendance', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body,
          });
          const data = await r.json();
          if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
          next = data.state;
        }
        setS(next);
        if (captured)
          setDrafts(current =>
            Object.fromEntries(
              Object.entries(current).filter(([id, value]) => JSON.stringify(captured[id]) !== JSON.stringify(value))
            )
          );
        setMessage(ar.attendanceSaved);
        if (!captured) setMode(null);
        setPaused(false);
        retry.current = null;
      } catch (e) {
        const code = e instanceof AcademicError ? e.code : '';
        setError(errors[code] ?? ar.servicesUnavailable);
        setPaused(true);
        if (code === 'VERSION_CONFLICT' || code === 'OPERATION_CONFLICT') setConflict(true);
        if (code) retry.current = null;
      } finally {
        setBusy(false);
      }
    },
    [s, demo]
  );
  const selectedId = session?.id;
  function save() {
    if (!selectedId || busy || conflict || !rowEditable || !Object.keys(drafts).length) return;
    const payload = Object.entries(drafts).map(([enrollmentId, value]) => ({
      ...value,
      enrollmentId,
      baseVersion: s.records.find(r => r.sessionId === selectedId && r.enrollmentId === enrollmentId)!.version,
    }));
    void commit({action: 'attendance.save', sessionId: selectedId, records: payload}, structuredClone(drafts));
  }
  useEffect(() => {
    if (!dirty || busy || paused || conflict || !rowEditable || !selectedId) return;
    const timer = setTimeout(() => {
      const payload = Object.entries(drafts).map(([enrollmentId, value]) => ({
        ...value,
        enrollmentId,
        baseVersion: s.records.find(r => r.sessionId === selectedId && r.enrollmentId === enrollmentId)!.version,
      }));
      void commit({action: 'attendance.save', sessionId: selectedId, records: payload}, structuredClone(drafts));
    }, 700);
    return () => clearTimeout(timer);
  }, [dirty, busy, paused, conflict, rowEditable, selectedId, drafts, s, commit]);
  function edit(r: AttendanceRecord, change: Partial<Draft>) {
    setDrafts(d => ({
      ...d,
      [r.enrollmentId]: {...(d[r.enrollmentId] ?? {status: r.status, notes: r.notes}), ...change},
    }));
    if (!conflict) {
      setPaused(false);
      setError('');
    }
    setMessage('');
  }
  async function refresh() {
    if (dirty && !window.confirm(ar.discardAttendanceConfirm)) return;
    setBusy(true);
    try {
      if (!demo) {
        const r = await fetch(`/api/attendance?workspace=${ws.id}`, {cache: 'no-store'});
        const data = await r.json();
        if (!r.ok) throw new Error();
        setS(data.state);
      }
      setDrafts({});
      setConflict(false);
      setPaused(false);
      setError('');
      retry.current = null;
      setMode(null);
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  function changeScope(yid: string, cid: string, secid: string) {
    setYear(yid);
    setClass(cid);
    setSection(secid);
    setSubject('');
    setSearch('');
    const y = s.roster.academic.years.find(y => y.id === yid);
    const last = s.sessions
      .filter(
        r => r.yearId === yid && r.classId === cid && r.sectionId === secid && r.subjectId === null && !r.archived
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    setDate(last?.date ?? y?.startsOn ?? '');
    setFrom(y?.startsOn ?? '');
    setTo(last?.date ?? y?.endsOn ?? '');
    setError('');
    setMessage('');
  }
  const periodValid = attendanceDate.safeParse(from).success && attendanceDate.safeParse(to).success && from <= to;
  const period = periodValid
    ? attendancePeriod(s, {yearId, classId, sectionId, subjectId: subjectId || null, from, to, allSubjects})
    : [];
  const periodStats = attendanceStats(period);
  const reportIds = [...new Set(period.map(r => r.enrollmentId))];
  const historyIds = new Set(s.roster.enrollments.filter(e => e.studentId === studentId).map(e => e.id));
  const history = s.records
    .filter(r => historyIds.has(r.enrollmentId))
    .map(r => ({r, session: s.sessions.find(se => se.id === r.sessionId)!}))
    .sort((a, b) => b.session.date.localeCompare(a.session.date));
  const statusStyle: Record<AttendanceStatus, string> = {
    present: 'border-emerald-600 bg-emerald-600 text-white',
    absent: 'border-red-600 bg-red-600 text-white',
    late: 'border-amber-500 bg-amber-500 text-white',
    excused: 'border-sky-600 bg-sky-600 text-white',
  };
  function statsCards(values: ReturnType<typeof attendanceStats>) {
    return (
      <dl className="panel grid grid-cols-3 gap-y-3 py-3 text-center sm:grid-cols-6">
        {[...attendanceStates, 'unmarked', 'rate'].map(k => (
          <div className="px-2" key={k}>
            <dt className="text-xs text-muted-foreground">
              {k === 'unmarked' ? ar.unmarked : k === 'rate' ? ar.attendanceRate : ar[k as AttendanceStatus]}
            </dt>
            <dd className="mt-1 text-lg font-bold" dir="ltr">
              {k === 'rate'
                ? values.rate === null
                  ? '—'
                  : `${values.rate.toFixed(1)}%`
                : values[k as AttendanceStatus | 'unmarked']}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <div className="space-y-6">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div>
        <h1 className="text-2xl font-bold">{ar.attendanceTitle}</h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.attendanceDescription}</p>
      </div>
      <div className="panel filter-bar">
        <label className="space-y-2 text-sm">
          {ar.year}
          <select
            className={field}
            aria-label={ar.year}
            disabled={!hydrated || dirty || busy}
            value={yearId}
            onChange={e => {
              const c = s.roster.academic.classes.find(c => c.yearId === e.target.value && !c.archived);
              const sec = s.roster.academic.sections.find(r => r.classId === c?.id && !r.archived);
              changeScope(e.target.value, c?.id ?? '', sec?.id ?? '');
            }}
          >
            {s.roster.academic.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name} · {ar[y.status]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.classes}
          <select
            className={field}
            aria-label={ar.classes}
            disabled={!hydrated || dirty || busy}
            value={classId}
            onChange={e => {
              const sec = s.roster.academic.sections.find(r => r.classId === e.target.value && !r.archived);
              changeScope(yearId, e.target.value, sec?.id ?? '');
            }}
          >
            {s.roster.academic.classes
              .filter(c => c.yearId === yearId)
              .map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archived ? ` · ${ar.archived}` : ''}
                </option>
              ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.sections}
          <select
            className={field}
            aria-label={ar.sections}
            disabled={!hydrated || dirty || busy}
            value={sectionId}
            onChange={e => changeScope(yearId, classId, e.target.value)}
          >
            {s.roster.academic.sections
              .filter(r => r.classId === classId && r.yearId === yearId)
              .map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.archived ? ` · ${ar.archived}` : ''}
                </option>
              ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.gradeSubject}
          <select
            className={field}
            aria-label={ar.gradeSubject}
            disabled={!hydrated || dirty || busy}
            value={subjectId}
            onChange={e => {
              setSubject(e.target.value);
              setError('');
              setMessage('');
            }}
          >
            <option value="">{ar.generalAttendance}</option>
            {s.roster.academic.subjects
              .filter(
                sub =>
                  cls?.subjectIds.includes(sub.id) ||
                  s.sessions.some(r => r.classId === classId && r.subjectId === sub.id)
              )
              .map(sub => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.attendanceDate}
          <input
            type="date"
            className={field}
            aria-label={ar.attendanceDate}
            value={date}
            disabled={!hydrated || dirty || busy}
            onChange={e => {
              setDate(e.target.value);
              setError('');
              setMessage('');
            }}
          />
        </label>
        <label className="flex min-h-11 items-center gap-2 self-end text-sm">
          <input
            type="checkbox"
            checked={archived}
            disabled={!hydrated || dirty || busy}
            onChange={e => setArchived(e.target.checked)}
          />
          {ar.showArchivedSessions}
        </label>
      </div>
      {!editable && (
        <p className="rounded-xl bg-muted p-4 text-sm">{subscriptionWritable ? ar.attendanceReadonly : ar.readOnly}</p>
      )}
      <div className="flex flex-wrap gap-2" aria-label={ar.attendanceSessions}>
        {matches
          .filter(r => archived || !r.archived)
          .sort((a, b) => b.date.localeCompare(a.date))
          .map(r => (
            <button
              className={`${button} ${session?.id === r.id ? 'bg-primary/10 text-primary' : ''}`}
              disabled={!hydrated || dirty || busy}
              key={r.id}
              onClick={() => {
                setDate(r.date);
                setError('');
                setMessage('');
              }}
            >
              <bdi>{r.date}</bdi>
              {r.archived ? ` · ${ar.archived}` : ''}
            </button>
          ))}
      </div>
      {!session ? (
        <section className="panel space-y-4 p-6">
          <p className="text-sm leading-7">{duplicate ? ar.archivedSessionHint : ar.noAttendanceSession}</p>
          <button
            className={button}
            disabled={disabled || duplicate || !classId || !sectionId}
            onClick={() => {
              setDefaultPresent(false);
              setMode('create');
              setError('');
              retry.current = null;
            }}
          >
            {ar.createAttendanceSession}
          </button>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <button className={button} disabled={!dirty || busy || conflict || !rowEditable} onClick={save}>
              {ar.saveAttendanceNow}
            </button>
            <button
              className={button}
              disabled={
                busy ||
                conflict ||
                !rowEditable ||
                !people.some(p => eligible.some(e => e.id === p.e.id) && effective(p.r).status === null)
              }
              onClick={() => {
                for (const p of people)
                  if (eligible.some(e => e.id === p.e.id) && effective(p.r).status === null)
                    edit(p.r, {status: 'present'});
              }}
            >
              {ar.fillUnmarkedPresent}
            </button>
            <button
              className={button}
              disabled={disabled || session.archived || !newStudents}
              onClick={() => commit({action: 'session.includeNew', targetId: session.id, baseVersion: session.version})}
            >
              {ar.includeNewStudents} ({newStudents})
            </button>
            {session.archived ? (
              <button
                className={button}
                disabled={disabled}
                onClick={() => commit({action: 'session.restore', targetId: session.id, baseVersion: session.version})}
              >
                {ar.restoreSession}
              </button>
            ) : (
              <button
                className={button}
                disabled={disabled}
                onClick={() => {
                  setReason('');
                  setMode('archive');
                  setError('');
                  retry.current = null;
                }}
              >
                {ar.archiveSession}
              </button>
            )}
            <label className="ms-auto text-sm">
              <span className="sr-only">{ar.searchCodeName}</span>
              <input
                className={field}
                disabled={!hydrated || dirty || busy}
                placeholder={ar.searchCodeName}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>
          </div>
          <p role="status" aria-live="polite" className="text-sm">
            {busy ? ar.savingAttendance : dirty ? ar.savePending : message || ar.attendanceSaved}
          </p>
          {statsCards(stats)}
          <p className="hidden text-xs leading-7 text-muted-foreground md:block">{ar.attendanceStatsHint}</p>
          {!people.length ? (
            <p className="panel p-6 text-center">{ar.studentEmpty}</p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {people.map(p => {
                const value = effective(p.r);
                const readonly = !rowEditable || !eligible.some(e => e.id === p.e.id);
                return (
                  <article key={p.e.id} className="panel space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{p.student.name}</h2>
                        <p className="text-xs text-muted-foreground" dir="ltr">
                          {p.student.code}
                        </p>
                      </div>
                      <button
                        className="icon-button shrink-0"
                        disabled={busy}
                        aria-label={`${ar.studentAttendanceHistory} · ${p.student.name}`}
                        title={ar.studentAttendanceHistory}
                        onClick={() => {
                          setStudentId(p.student.id);
                          setMode('history');
                          setError('');
                        }}
                      >
                        <History className="size-4" />
                      </button>
                    </div>
                    {readonly && <p className="text-xs text-muted-foreground">{ar.attendanceReadonlyRow}</p>}
                    {/* One tap per student; tapping the selected status again clears it to "unmarked". */}
                    <div
                      role="group"
                      aria-label={`${ar.attendanceStatus} ${p.student.name}`}
                      className="grid grid-cols-4 gap-2"
                    >
                      {attendanceStates.map(state => {
                        const active = value.status === state;
                        return (
                          <button
                            key={state}
                            type="button"
                            disabled={readonly}
                            aria-pressed={active}
                            onClick={() => edit(p.r, {status: active ? null : state})}
                            className={`min-h-11 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-50 ${active ? statusStyle[state] : 'border-border bg-card text-foreground/80'}`}
                          >
                            {ar[state]}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      className={field}
                      aria-label={`${ar.attendanceNotes} ${p.student.name}`}
                      placeholder={ar.optionalNote}
                      maxLength={500}
                      disabled={readonly}
                      value={value.notes}
                      onChange={e => edit(p.r, {notes: e.target.value})}
                    />
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
      {error && !mode && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {paused && !conflict && dirty && (
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              setPaused(false);
              setError('');
            }}
          >
            {ar.retry}
          </button>
        )}
        {(conflict || dirty) && (
          <button className={button} disabled={busy} onClick={refresh}>
            {conflict ? ar.refresh : ar.discardAttendance}
          </button>
        )}
      </div>
      <section className="panel space-y-5 p-5">
        <h2 className="text-lg font-bold">{ar.attendancePeriodReport}</h2>
        <p className="text-sm leading-7 text-muted-foreground">{ar.attendancePeriodHint}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-2 text-sm">
            {ar.periodFrom}
            <input
              type="date"
              aria-label={ar.periodFrom}
              className={field}
              value={from}
              onChange={e => setFrom(e.target.value)}
            />
          </label>
          <label className="block space-y-2 text-sm">
            {ar.periodTo}
            <input
              type="date"
              aria-label={ar.periodTo}
              className={field}
              value={to}
              onChange={e => setTo(e.target.value)}
            />
          </label>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={allSubjects} onChange={e => setAllSubjects(e.target.checked)} />
          {ar.includeAllAttendanceSubjects}
        </label>
        {!periodValid ? (
          <p role="alert" className="text-sm text-red-600">
            {ar.attendancePeriodError}
          </p>
        ) : (
          <>
            {statsCards(periodStats)}
            <p className="text-xs leading-7 text-muted-foreground">{ar.attendanceStatsHint}</p>
            {!reportIds.length ? (
              <p className="text-sm">{ar.attendanceReportEmpty}</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={ar.attendancePeriodReport}
                className="max-w-full overflow-x-auto"
              >
                <table className="w-full min-w-max text-sm">
                  <caption className="sr-only">{ar.attendancePeriodReport}</caption>
                  <thead>
                    <tr>
                      {[
                        ar.studentName,
                        ...attendanceStates.map(state => ar[state]),
                        ar.unmarked,
                        ar.attendanceRate,
                      ].map(text => (
                        <th className="border-b border-border p-3 text-start" key={text}>
                          {text}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reportIds.map(id => {
                      const e = s.roster.enrollments.find(e => e.id === id)!;
                      const st = s.roster.students.find(st => st.id === e.studentId)!;
                      const stats = attendanceStats(period.filter(r => r.enrollmentId === id));
                      return (
                        <tr key={id}>
                          <th className="border-b border-border p-3 text-start font-normal">
                            <p>{st.name}</p>
                            <p className="text-xs text-muted-foreground" dir="ltr">
                              {st.code}
                            </p>
                          </th>
                          {attendanceStates.map(state => (
                            <td className="border-b border-border p-3" key={state}>
                              {stats[state]}
                            </td>
                          ))}
                          <td className="border-b border-border p-3">{stats.unmarked}</td>
                          <td className="border-b border-border p-3" dir="ltr">
                            {stats.rate === null ? '—' : `${stats.rate.toFixed(1)}%`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="attendance-dialog-title"
        onCancel={e => {
          if (busy) e.preventDefault();
          else setMode(null);
        }}
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
      >
        {mode && (
          <form
            className="space-y-5"
            onSubmit={e => {
              e.preventDefault();
              if (mode === 'create')
                commit({
                  action: 'session.create',
                  yearId,
                  classId,
                  sectionId,
                  subjectId: subjectId || null,
                  date,
                  defaultPresent,
                });
              if (mode === 'archive')
                commit({action: 'session.archive', targetId: session!.id, baseVersion: session!.version, reason});
            }}
          >
            <h2 id="attendance-dialog-title" className="text-lg font-bold">
              {mode === 'create'
                ? ar.createAttendanceSession
                : mode === 'archive'
                  ? ar.archiveSession
                  : ar.studentAttendanceHistory}
            </h2>
            {mode === 'create' && (
              <>
                <p className="text-sm leading-7">
                  {year?.name} · {cls?.name} · {section?.name} · <bdi>{date}</bdi> · {eligible.length} {ar.students}
                </p>
                <p className="text-sm leading-7 text-muted-foreground">{ar.attendanceCreateHint}</p>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={defaultPresent}
                    onChange={e => setDefaultPresent(e.target.checked)}
                  />
                  {ar.defaultPresentOptional}
                </label>
              </>
            )}
            {mode === 'archive' && (
              <>
                <p className="text-sm leading-7">{ar.archiveSessionHint}</p>
                <label className="block space-y-2 text-sm">
                  {ar.reason}
                  <textarea
                    className={`${field} py-3`}
                    disabled={busy}
                    required
                    minLength={5}
                    maxLength={500}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                  />
                </label>
              </>
            )}
            {mode === 'history' && (
              <>
                <p className="font-semibold">{s.roster.students.find(st => st.id === studentId)?.name}</p>
                {dirty && <p className="text-xs leading-7 text-muted-foreground">{ar.attendanceHistorySavedOnly}</p>}
                <div className="space-y-3">
                  {history.map(({r, session}) => (
                    <div className="rounded-xl bg-muted p-4 text-sm leading-7" key={`${r.sessionId}:${r.enrollmentId}`}>
                      <p>
                        <bdi>{session.date}</bdi> · {s.roster.academic.years.find(y => y.id === session.yearId)?.name} ·{' '}
                        {s.roster.academic.classes.find(c => c.id === session.classId)?.name} ·{' '}
                        {s.roster.academic.sections.find(sec => sec.id === session.sectionId)?.name}
                      </p>
                      <p>
                        {session.subjectId
                          ? s.roster.academic.subjects.find(sub => sub.id === session.subjectId)?.name
                          : ar.generalAttendance}{' '}
                        · {statusLabel(r.status)}
                        {session.archived ? ` · ${ar.archived}` : ''}
                      </p>
                      {r.notes && <p className="whitespace-pre-wrap">{r.notes}</p>}
                    </div>
                  ))}
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex gap-3">
              {mode !== 'history' && (
                <button
                  className={`${button} bg-primary text-primary-foreground`}
                  type="submit"
                  disabled={busy || conflict}
                >
                  {busy ? ar.pending : ar.confirm}
                </button>
              )}
              <button className={button} type="button" disabled={busy} onClick={() => setMode(null)}>
                {mode === 'history' ? ar.closeDialog : ar.cancel}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
