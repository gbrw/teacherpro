'use client';
import {ClassOptions} from './class-options';
import {useState, useRef, useEffect, useCallback, useSyncExternalStore} from 'react';
import {useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {ar} from '@/i18n/ar';
import {AcademicError} from '@/domain/academic';
import {
  gradeCommandSchema,
  gradeKinds,
  cellKey,
  parseScore,
  pasteScores,
  calculateSubjectResult,
  type GradeSnapshot,
  type GradeColumn,
  type GradingPolicy,
} from '@/domain/grades';
const subscribeHydration = () => () => {};
const button = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-40';
const field = 'control';
const label = (c: GradeColumn) => (c.name === c.kind ? ar.gradeKinds[c.kind] : c.name);
const errors: Record<string, string> = {
  FORBIDDEN: ar.academicDenied,
  YEAR_CLOSED: ar.yearGradeReadonly,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  VERSION_CONFLICT: ar.academicConflict,
  OPERATION_CONFLICT: ar.academicConflict,
  POLICY_COLUMN: ar.policyColumnError,
  MAX_BELOW_EXISTING: ar.maxBelowExisting,
  INVALID_POLICY: ar.invalidPolicy,
  SCORE_RANGE: ar.scoreError,
  COLUMN_LIMIT: ar.columnLimit,
  DUPLICATE_NAME: ar.duplicateName,
  INVALID_SUBJECT: ar.noGradeSubject,
  INVALID_CELL: ar.academicDenied,
  RATE_LIMITED: ar.rateLimited,
  INVALID_INPUT: ar.academicInvalid,
  INVALID_TRANSITION: ar.academicDenied,
  DUPLICATE_BOOK: ar.duplicateName,
  ENTITY_ARCHIVED: ar.academicDenied,
};
type ColumnForm = {name: string; kind: GradeColumn['kind']; maxScore: string; enabled: boolean; reason: string};
export function GradeManager({initial, demo = false}: {initial: GradeSnapshot; demo?: boolean}) {
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const params = useSearchParams();
  const academic = initial.roster.academic;
  const initialYear = params.get('year') ?? academic.years.find(y => y.isCurrent)?.id ?? '';
  const initialClass =
    params.get('class') ?? academic.classes.find(c => c.yearId === initialYear && !c.archived)?.id ?? '';
  const [s, setS] = useState(initial);
  const [yearId, setYear] = useState(initialYear);
  const [classId, setClass] = useState(initialClass);
  const [subjectId, setSubject] = useState(
    params.get('subject') ?? academic.classes.find(c => c.id === initialClass)?.subjectIds[0] ?? ''
  );
  const [sectionId, setSection] = useState(params.get('section') ?? '');
  const [search, setSearch] = useState(initial.roster.students.find(st => st.id === params.get('student'))?.code ?? '');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [archived, setArchived] = useState(false);
  const [inactive, setInactive] = useState(false);
  const [now] = useState(() => Date.now());
  const [mode, setMode] = useState<'column' | 'archive' | 'policy' | null>(null);
  const [column, setColumn] = useState<GradeColumn | null>(null);
  const [form, setForm] = useState<ColumnForm>({name: '', kind: 'custom', maxScore: '100', enabled: true, reason: ''});
  const [policy, setPolicy] = useState<GradingPolicy | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const retry = useRef<{key: string; body: string} | null>(null);
  const ws = s.roster.academic.workspace;
  const year = s.roster.academic.years.find(y => y.id === yearId);
  const cls = s.roster.academic.classes.find(c => c.id === classId);
  const book = s.books.find(b => b.yearId === yearId && b.classId === classId && b.subjectId === subjectId);
  const editable =
    hydrated &&
    ['active', 'trialing'].includes(ws.subscriptionStatus) &&
    Date.parse(ws.subscriptionEndsAt) > now &&
    year?.status === 'open' &&
    !cls?.archived;
  const dirty = Object.keys(drafts).length > 0;
  const columns = s.columns
    .filter(c => c.bookId === book?.id && (archived || !c.archived))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const roster = s.roster.enrollments
    .filter(e => e.yearId === yearId && e.classId === classId && (!sectionId || e.sectionId === sectionId))
    .map(e => ({e, student: s.roster.students.find(st => st.id === e.studentId)!}))
    .filter(
      r =>
        r.student &&
        (inactive || (!r.student.archived && r.e.status === 'active')) &&
        (!search || `${r.student.name} ${r.student.code}`.toLowerCase().includes(search.toLowerCase()))
    )
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar') || a.student.code.localeCompare(b.student.code));
  const subjects = s.roster.academic.subjects.filter(
    sub => cls?.subjectIds.includes(sub.id) || s.books.some(b => b.classId === classId && b.subjectId === sub.id)
  );
  useEffect(() => {
    if (mode) dialog.current?.showModal();
    else dialog.current?.close();
  }, [mode]);
  useEffect(() => {
    if (!dirty) return;
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty]);
  const commit = useCallback(
    async (extra: Record<string, unknown>, captured?: Record<string, string>) => {
      const parsed = gradeCommandSchema.safeParse({
        operationId: crypto.randomUUID(),
        workspaceId: s.roster.academic.workspace.id,
        workspaceVersion: s.roster.academic.workspace.version,
        ...extra,
      });
      if (!parsed.success) {
        setError(ar.academicInvalid);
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
        let next: GradeSnapshot;
        let onDevice = false;
        const {applyDemoGrades} = await import('@/demo/grade-reducer');
        if (demo) {
          next = applyDemoGrades(s, JSON.parse(body));
        } else {
          const live = await import('@/offline/live-sync');
          // Grade saves without internet are kept on this device and sent later, in order.
          const offline = async () => {
            const local = applyDemoGrades(s, JSON.parse(body));
            await live.queueOffline(s.roster.academic.workspace.id, JSON.parse(body), copy => ({
              ...copy,
              grades: s,
              attendance: {...copy.attendance, roster: s.roster},
            }));
            onDevice = true;
            return local;
          };
          const queueable = parsed.data.action === 'grades.save';
          if (
            queueable &&
            (!navigator.onLine || (await live.pendingFor(s.roster.academic.workspace.id).catch(() => 0)))
          )
            next = await offline();
          else {
            let r: Response | null = null;
            try {
              r = await fetch('/api/grades', {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
            } catch (e) {
              if (!queueable || !live.isNetworkFailure(e)) throw e;
            }
            if (!r) next = await offline();
            else {
              const data = await r.json();
              if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
              next = data.state;
            }
          }
        }
        setS(next);
        if (captured)
          setDrafts(current =>
            Object.fromEntries(Object.entries(current).filter(([key, value]) => captured[key] !== value))
          );
        setMessage(onDevice ? ar.gradesSavedOnDevice : ar.gradesSaved);
        setPaused(false);
        setMode(null);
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
  useEffect(() => {
    if (!dirty || busy || paused || conflict || !book || !editable) return;
    const timer = setTimeout(() => {
      try {
        const cells = Object.entries(drafts).map(([key, value]) => {
          const [enrollmentId, columnId] = key.split(':');
          const col = s.columns.find(c => c.id === columnId)!;
          return {
            enrollmentId,
            columnId,
            score: parseScore(value, col.maxScore),
            baseVersion: s.cells.find(c => c.enrollmentId === enrollmentId && c.columnId === columnId)?.version ?? 0,
          };
        });
        void commit({action: 'grades.save', bookId: book.id, cells}, {...drafts});
      } catch {
        setError(ar.scoreError);
        setPaused(true);
      }
    }, 850);
    return () => clearTimeout(timer);
  }, [drafts, dirty, busy, paused, conflict, book, editable, s, commit]);
  function editCell(key: string, value: string) {
    setDrafts(d => ({...d, [key]: value}));
    if (!conflict) {
      setPaused(false);
      setError('');
    }
    setMessage('');
  }
  function openColumn(c?: GradeColumn) {
    setMode('column');
    setColumn(c ?? null);
    setForm({
      name: c ? label(c) : '',
      kind: c?.kind ?? 'custom',
      maxScore: String(c?.maxScore ?? 100),
      enabled: c?.enabled ?? true,
      reason: '',
    });
    setError('');
    retry.current = null;
  }
  async function refresh() {
    if (dirty && !window.confirm(ar.discardDraftsConfirm)) return;
    setBusy(true);
    try {
      if (demo) {
        setDrafts({});
      } else {
        const r = await fetch(`/api/grades?workspace=${ws.id}`, {cache: 'no-store'});
        const data = await r.json();
        if (!r.ok) throw new Error();
        setS(data.state);
        setDrafts({});
      }
      setMode(null);
      setConflict(false);
      setPaused(false);
      setError('');
      retry.current = null;
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  function paste(event: React.ClipboardEvent<HTMLInputElement>, rowIndex: number, colIndex: number) {
    event.preventDefault();
    try {
      const region = pasteScores(
        event.clipboardData.getData('text/plain'),
        columns.slice(colIndex).map(c => c.maxScore),
        roster.length - rowIndex
      );
      const values: Record<string, string> = {};
      region.forEach((row, r) =>
        row.forEach((score, c) => {
          const target = columns[colIndex + c],
            person = roster[rowIndex + r];
          if (!target.enabled || target.archived || person.student.archived || person.e.status !== 'active')
            throw new Error();
          values[cellKey(person.e.id, target.id)] = score === null ? '' : String(score);
        })
      );
      setDrafts(d => ({...d, ...values}));
      setPaused(false);
      setError('');
      setMessage('');
    } catch {
      setError(ar.pasteError);
    }
  }
  function scoresFor(id: string) {
    const values: Record<string, number | null> = {};
    s.cells.filter(c => c.enrollmentId === id && c.bookId === book?.id).forEach(c => (values[c.columnId] = c.score));
    for (const [key, value] of Object.entries(drafts)) {
      const [eid, cid] = key.split(':');
      if (eid === id) {
        try {
          values[cid] = parseScore(value, s.columns.find(c => c.id === cid)!.maxScore);
        } catch {
          values[cid] = null;
        }
      }
    }
    return values;
  }
  const results = roster.map(r => ({
    r,
    result: book
      ? calculateSubjectResult(
          book.policy,
          s.columns.filter(c => c.bookId === book.id),
          scoresFor(r.e.id)
        )
      : null,
  }));
  const live = results.filter(r => !r.r.student.archived && r.r.e.status === 'active');
  const complete = live.filter(r => r.result?.finalGrade !== null && r.result !== null);
  const average = complete.length
    ? complete.reduce((n, r) => n + r.result!.effectiveGrade!, 0) / complete.length
    : null;
  const disabled = busy || dirty || conflict || !editable;
  return (
    <div className="space-y-6">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div>
        <h1 className="text-2xl font-bold">{ar.gradeTitle}</h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.gradeDescription}</p>
      </div>
      <div className="panel filter-bar">
        <label className="space-y-2 text-sm">
          {ar.year}
          <select
            aria-label={ar.year}
            className={field}
            disabled={!hydrated || busy || dirty}
            value={yearId}
            onChange={e => {
              const id = e.target.value;
              const c = s.roster.academic.classes.find(c => c.yearId === id && !c.archived);
              setYear(id);
              setClass(c?.id ?? '');
              setSubject(c?.subjectIds[0] ?? '');
              setSection('');
              setSearch('');
            }}
          >
            {s.roster.academic.years.map(y => (
              <option value={y.id} key={y.id}>
                {y.name} · {ar[y.status]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.classes}
          <select
            aria-label={ar.classes}
            disabled={!hydrated || busy || dirty}
            className={field}
            value={classId}
            onChange={e => {
              setClass(e.target.value);
              setSubject(s.roster.academic.classes.find(c => c.id === e.target.value)?.subjectIds[0] ?? '');
              setSection('');
              setSearch('');
            }}
          >
            <ClassOptions classes={s.roster.academic.classes.filter(c => c.yearId === yearId)} />
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.gradeSubject}
          <select
            aria-label={ar.gradeSubject}
            className={field}
            disabled={!hydrated || busy || dirty}
            value={subjectId}
            onChange={e => setSubject(e.target.value)}
          >
            <option value="">{ar.gradeSubject}</option>
            {subjects.map(sub => (
              <option value={sub.id} key={sub.id}>
                {sub.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm">
          {ar.sections}
          <select
            aria-label={ar.sections}
            className={field}
            disabled={!hydrated || busy || dirty}
            value={sectionId}
            onChange={e => setSection(e.target.value)}
          >
            <option value="">{ar.allSections}</option>
            {s.roster.academic.sections
              .filter(r => r.classId === classId && r.yearId === yearId)
              .map(r => (
                <option value={r.id} key={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      {year?.status !== 'open' && <p className="rounded-xl bg-muted p-4 text-sm">{ar.yearGradeReadonly}</p>}
      {!['active', 'trialing'].includes(ws.subscriptionStatus) && (
        <p className="rounded-xl bg-muted p-4 text-sm">{ar.readOnly}</p>
      )}
      {!book ? (
        <div className="panel space-y-4 p-8">
          <p>{subjects.length ? ar.noGradeBook : ar.noGradeSubject}</p>
          <button
            className={button}
            disabled={disabled || !subjectId}
            onClick={() => commit({action: 'book.create', yearId, classId, subjectId})}
          >
            {ar.createGradeBook}
          </button>
          <Link
            className={`${button} inline-flex items-center`}
            href={`${demo ? '/demo/academic' : '/academic'}?workspace=${ws.id}&tab=classes`}
          >
            {ar.organizing}
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button className={button} disabled={disabled} onClick={() => openColumn()}>
              {ar.addColumn}
            </button>
            <button
              className={button}
              disabled={disabled}
              onClick={() => {
                setMode('policy');
                setPolicy(structuredClone(book.policy));
                setError('');
                retry.current = null;
              }}
            >
              {ar.editPolicy}
            </button>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={archived}
                disabled={!hydrated || busy || dirty}
                onChange={e => setArchived(e.target.checked)}
              />
              {ar.showArchived}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={inactive}
                disabled={!hydrated || busy || dirty}
                onChange={e => setInactive(e.target.checked)}
              />
              {ar.allStates}
            </label>
            <label className="ms-auto text-sm">
              <span className="sr-only">{ar.searchCodeName}</span>
              <input
                className={field}
                placeholder={ar.searchCodeName}
                disabled={!hydrated || busy || dirty}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>
          </div>
          <p className="hidden text-xs leading-7 text-muted-foreground md:block">{ar.sheetHint}</p>
          <p role="status" aria-live="polite" className="text-sm">
            {busy ? ar.savingGrades : dirty ? ar.savePending : message || ar.gradesSaved}
          </p>
          <dl className="panel grid grid-cols-2 gap-y-3 py-3 text-center sm:grid-cols-4">
            {[
              [ar.completedResults, String(complete.length)],
              [ar.incompleteResults, String(live.length - complete.length)],
              [ar.classAverage, average === null ? '—' : average.toFixed(2)],
              [
                ar.passRate,
                complete.length
                  ? `${((complete.filter(r => r.result?.effectivePassed).length / complete.length) * 100).toFixed(1)}%`
                  : '—',
              ],
            ].map(([title, value]) => (
              <div key={title} className="px-2">
                <dt className="text-xs text-muted-foreground">{title}</dt>
                <dd className="mt-1 text-lg font-bold" dir="ltr">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {!roster.length ? (
            <p className="panel p-8 text-center">{ar.studentEmpty}</p>
          ) : (
            <div className="panel max-w-full overflow-x-auto">
              <table className="w-full min-w-max border-collapse text-sm">
                <caption className="sr-only">{ar.gradeTitle}</caption>
                <thead>
                  <tr>
                    <th className="sticky start-0 z-20 min-w-44 border-b border-border bg-card p-4 text-start">
                      {ar.studentName}
                    </th>
                    {columns.map((c, index) => (
                      <th key={c.id} className="min-w-40 border-b border-border p-3 text-start">
                        <div className="space-y-2">
                          <p>{label(c)}</p>
                          <p className="text-xs font-normal text-muted-foreground">
                            {ar.gradeKinds[c.kind]} · {ar.maxScore}: {c.maxScore}{' '}
                            {(!c.enabled || c.archived) && `· ${c.archived ? ar.archived : ar.readOnly}`}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {c.archived ? (
                              <button
                                className={button}
                                aria-label={`${ar.restore} ${label(c)}`}
                                disabled={disabled}
                                onClick={() =>
                                  commit({action: 'column.restore', targetId: c.id, baseVersion: c.version})
                                }
                              >
                                {ar.restore}
                              </button>
                            ) : (
                              <>
                                <button
                                  className={button}
                                  aria-label={`${ar.editColumn} ${label(c)}`}
                                  disabled={disabled}
                                  onClick={() => openColumn(c)}
                                >
                                  {ar.edit}
                                </button>
                                <button
                                  className={button}
                                  aria-label={`${ar.archive} ${label(c)}`}
                                  disabled={disabled}
                                  onClick={() => {
                                    setColumn(c);
                                    setForm({
                                      name: label(c),
                                      kind: c.kind,
                                      maxScore: String(c.maxScore),
                                      enabled: c.enabled,
                                      reason: '',
                                    });
                                    setMode('archive');
                                    setError('');
                                  }}
                                >
                                  {ar.archive}
                                </button>
                                <button
                                  className={button}
                                  aria-label={`${ar.moveUp} ${label(c)}`}
                                  disabled={disabled || index === 0}
                                  onClick={() =>
                                    commit({
                                      action: 'column.move',
                                      targetId: c.id,
                                      baseVersion: c.version,
                                      direction: 'up',
                                    })
                                  }
                                >
                                  ↑
                                </button>
                                <button
                                  className={button}
                                  aria-label={`${ar.moveDown} ${label(c)}`}
                                  disabled={disabled || index === columns.length - 1}
                                  onClick={() =>
                                    commit({
                                      action: 'column.move',
                                      targetId: c.id,
                                      baseVersion: c.version,
                                      direction: 'down',
                                    })
                                  }
                                >
                                  ↓
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </th>
                    ))}
                    <th className="border-b border-border p-4">{ar.annualAverage}</th>
                    <th className="border-b border-border p-4">{ar.finalGrade}</th>
                    <th className="border-b border-border p-4">{ar.resultStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map(({r, result}, rowIndex) => (
                    <tr key={r.e.id}>
                      <th className="sticky start-0 z-10 border-b border-border bg-card p-4 text-start font-normal">
                        <p className="font-semibold">{r.student.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground" dir="ltr">
                          {r.student.code}
                        </p>
                        {(r.student.archived || r.e.status !== 'active') && (
                          <p className="mt-2 text-xs">{ar.gradeReadonlyRow}</p>
                        )}
                      </th>
                      {columns.map((c, colIndex) => {
                        const key = cellKey(r.e.id, c.id);
                        const stored = s.cells.find(g => g.columnId === c.id && g.enrollmentId === r.e.id);
                        const value =
                          drafts[key] ??
                          (stored?.score === null || stored?.score === undefined ? '' : String(stored.score));
                        let invalid = false;
                        try {
                          parseScore(value, c.maxScore);
                        } catch {
                          invalid = true;
                        }
                        return (
                          <td key={c.id} className="border-b border-border p-3">
                            <input
                              ref={el => {
                                inputRefs.current[key] = el;
                              }}
                              aria-label={`${label(c)} ${r.student.name}`}
                              aria-invalid={invalid}
                              inputMode="decimal"
                              disabled={
                                !editable ||
                                !c.enabled ||
                                c.archived ||
                                r.student.archived ||
                                r.e.status !== 'active' ||
                                conflict
                              }
                              className={`${field} w-28 text-center ${invalid ? 'border-red-500' : ''}`}
                              value={value}
                              onChange={e => editCell(key, e.target.value)}
                              onPaste={e => paste(e, rowIndex, colIndex)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const next = roster[rowIndex + (e.shiftKey ? -1 : 1)];
                                  if (next) inputRefs.current[cellKey(next.e.id, c.id)]?.focus();
                                }
                              }}
                            />
                          </td>
                        );
                      })}
                      <td className="border-b border-border p-4 text-center" data-testid={`annual-${r.student.code}`}>
                        {result?.annualAverage ?? '—'}
                      </td>
                      <td className="border-b border-border p-4 text-center" data-testid={`final-${r.student.code}`}>
                        {result?.finalGrade ?? '—'}
                        {result?.secondRoundGrade != null && (
                          <span className="block text-xs text-muted-foreground">
                            {ar.secondRoundGrade}: <bdi>{result.secondRoundGrade}</bdi>
                          </span>
                        )}
                      </td>
                      <td className="border-b border-border p-4 text-center">
                        {result?.passed === null ? ar.incomplete : result?.effectivePassed ? ar.passed : ar.failed}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details className="panel space-y-3 p-4 text-sm leading-7">
            <summary className="cursor-pointer font-bold">{ar.howCalculated}</summary>
            <p>{ar.gradePolicyHint}</p>
            <p>
              {ar.annualColumns}:{' '}
              {book.policy.annualIds
                .map((id, i) => `${label(s.columns.find(c => c.id === id)!)} (${book.policy.annualWeights[i]})`)
                .join('، ')}
            </p>
            <p>
              {ar.annualWeight}: {book.policy.annualWeight} · {ar.examColumn}:{' '}
              {label(s.columns.find(c => c.id === book.policy.examId)!)} · {ar.examWeight}: {book.policy.examWeight}
            </p>
            <p>
              {ar.missingPolicy}:{' '}
              {book.policy.missing === 'incomplete'
                ? ar.missingIncomplete
                : book.policy.missing === 'zero'
                  ? ar.missingZero
                  : ar.missingIgnore}
            </p>
            <p>
              {ar.rounding}: {book.policy.rounding === 'none' ? ar.roundingNone : ar.roundingHalfUp} ·{' '}
              {ar.decimalPlaces}: {book.policy.decimals} · {ar.passingScore}: {book.policy.passingScore} ·{' '}
              {ar.passBasis}: {book.policy.passBasis === 'raw' ? ar.rawResult : ar.roundedResult}
            </p>
          </details>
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
            {conflict ? ar.refresh : ar.discardDrafts}
          </button>
        )}
      </div>
      <dialog
        ref={dialog}
        onCancel={e => {
          if (busy) e.preventDefault();
          else setMode(null);
        }}
        aria-labelledby="grade-dialog-title"
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
      >
        {mode && (
          <form
            className="space-y-5"
            onSubmit={e => {
              e.preventDefault();
              if (mode === 'column')
                commit({
                  action: column ? 'column.update' : 'column.create',
                  ...(column
                    ? {targetId: column.id, baseVersion: column.version, enabled: form.enabled}
                    : {bookId: book!.id}),
                  name: form.name,
                  kind: form.kind,
                  maxScore: Number(form.maxScore),
                });
              if (mode === 'archive')
                commit({
                  action: 'column.archive',
                  targetId: column!.id,
                  baseVersion: column!.version,
                  reason: form.reason,
                });
              if (mode === 'policy')
                commit({action: 'policy.update', targetId: book!.id, baseVersion: book!.version, policy});
            }}
          >
            <h2 id="grade-dialog-title" className="text-lg font-bold">
              {mode === 'policy'
                ? ar.gradePolicy
                : mode === 'archive'
                  ? ar.archive
                  : column
                    ? ar.editColumn
                    : ar.addColumn}
            </h2>
            {mode === 'column' && (
              <>
                <label className="block space-y-2 text-sm">
                  {ar.columnName}
                  <input
                    className={field}
                    autoFocus
                    required
                    maxLength={100}
                    disabled={busy}
                    value={form.name}
                    onChange={e => setForm({...form, name: e.target.value})}
                  />
                </label>
                <label className="block space-y-2 text-sm">
                  {ar.columnKind}
                  <select
                    aria-label={ar.columnKind}
                    className={field}
                    disabled={busy}
                    value={form.kind}
                    onChange={e => setForm({...form, kind: e.target.value as GradeColumn['kind']})}
                  >
                    {gradeKinds
                      .filter(k => k !== 'second_round')
                      .map(k => (
                        <option value={k} key={k}>
                          {ar.gradeKinds[k]}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  {ar.maxScore}
                  <input
                    type="number"
                    className={field}
                    min="0.01"
                    max="10000"
                    step="0.01"
                    required
                    disabled={busy}
                    value={form.maxScore}
                    onChange={e => setForm({...form, maxScore: e.target.value})}
                  />
                </label>
                {column && (
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={form.enabled}
                      onChange={e => setForm({...form, enabled: e.target.checked})}
                    />
                    {ar.enabledColumn}
                  </label>
                )}
              </>
            )}
            {mode === 'archive' && (
              <>
                <p className="text-sm leading-7">
                  {column && label(column)} · {ar.archiveColumnHint}
                </p>
                <label className="block space-y-2 text-sm">
                  {ar.reason}
                  <textarea
                    className={`${field} py-3`}
                    minLength={5}
                    maxLength={500}
                    required
                    disabled={busy}
                    value={form.reason}
                    onChange={e => setForm({...form, reason: e.target.value})}
                  />
                </label>
              </>
            )}
            {mode === 'policy' && policy && (
              <fieldset disabled={busy} className="space-y-5">
                <p className="text-sm leading-7">{ar.gradePolicyHint}</p>
                <fieldset className="space-y-2">
                  <legend className="font-semibold">{ar.annualColumns}</legend>
                  {s.columns
                    .filter(c => c.bookId === book?.id && c.enabled && !c.archived)
                    .map(c => {
                      const i = policy.annualIds.indexOf(c.id);
                      return (
                        <div className="flex items-center gap-3" key={c.id}>
                          <label className="flex min-h-11 flex-1 items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={busy || c.id === policy.examId}
                              checked={i >= 0}
                              onChange={e =>
                                setPolicy(
                                  e.target.checked
                                    ? {
                                        ...policy,
                                        annualIds: [...policy.annualIds, c.id],
                                        annualWeights: [...policy.annualWeights, 1],
                                      }
                                    : {
                                        ...policy,
                                        annualIds: policy.annualIds.filter(id => id !== c.id),
                                        annualWeights: policy.annualWeights.filter((_, index) => index !== i),
                                      }
                                )
                              }
                            />
                            {label(c)}
                          </label>
                          {i >= 0 && (
                            <input
                              aria-label={`${ar.weight} ${label(c)}`}
                              className={`${field} w-24`}
                              type="number"
                              min={1}
                              max={100}
                              step={1}
                              required
                              value={policy.annualWeights[i]}
                              onChange={e =>
                                setPolicy({
                                  ...policy,
                                  annualWeights: policy.annualWeights.map((w, index) =>
                                    index === i ? Number(e.target.value) : w
                                  ),
                                })
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                </fieldset>
                <label className="block space-y-2 text-sm">
                  {ar.examColumn}
                  <select
                    aria-label={ar.examColumn}
                    className={field}
                    value={policy.examId}
                    onChange={e => {
                      const i = policy.annualIds.indexOf(e.target.value);
                      setPolicy({
                        ...policy,
                        examId: e.target.value,
                        annualIds: policy.annualIds.filter(id => id !== e.target.value),
                        annualWeights: policy.annualWeights.filter((_, index) => index !== i),
                      });
                    }}
                  >
                    {s.columns
                      .filter(c => c.bookId === book?.id && c.enabled && !c.archived)
                      .map(c => (
                        <option value={c.id} key={c.id}>
                          {label(c)}
                        </option>
                      ))}
                  </select>
                </label>
                {(['annualWeight', 'examWeight', 'passingScore', 'decimals'] as const).map(k => (
                  <label className="block space-y-2 text-sm" key={k}>
                    {k === 'annualWeight'
                      ? ar.annualWeight
                      : k === 'examWeight'
                        ? ar.examWeight
                        : k === 'passingScore'
                          ? ar.passingScore
                          : ar.decimalPlaces}
                    <input
                      className={field}
                      type="number"
                      min={k.includes('Weight') ? 1 : 0}
                      max={k === 'decimals' ? 2 : 100}
                      step={k === 'passingScore' ? 0.01 : 1}
                      required
                      value={policy[k]}
                      onChange={e => setPolicy({...policy, [k]: Number(e.target.value)})}
                    />
                  </label>
                ))}
                <label className="block space-y-2 text-sm">
                  {ar.missingPolicy}
                  <select
                    aria-label={ar.missingPolicy}
                    className={field}
                    value={policy.missing}
                    onChange={e => setPolicy({...policy, missing: e.target.value as GradingPolicy['missing']})}
                  >
                    <option value="incomplete">{ar.missingIncomplete}</option>
                    <option value="zero">{ar.missingZero}</option>
                    <option value="ignore">{ar.missingIgnore}</option>
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  {ar.rounding}
                  <select
                    aria-label={ar.rounding}
                    className={field}
                    value={policy.rounding}
                    onChange={e => setPolicy({...policy, rounding: e.target.value as GradingPolicy['rounding']})}
                  >
                    <option value="none">{ar.roundingNone}</option>
                    <option value="half_up">{ar.roundingHalfUp}</option>
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  {ar.passBasis}
                  <select
                    aria-label={ar.passBasis}
                    className={field}
                    value={policy.passBasis}
                    onChange={e => setPolicy({...policy, passBasis: e.target.value as GradingPolicy['passBasis']})}
                  >
                    <option value="raw">{ar.rawResult}</option>
                    <option value="rounded">{ar.roundedResult}</option>
                  </select>
                </label>
              </fieldset>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex gap-3">
              <button
                className={`${button} bg-primary text-primary-foreground`}
                disabled={busy || conflict}
                type="submit"
              >
                {busy ? ar.pending : ar.save}
              </button>
              <button className={button} disabled={busy} type="button" onClick={() => setMode(null)}>
                {ar.cancel}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
