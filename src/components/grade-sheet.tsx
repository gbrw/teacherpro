'use client';
import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useSearchParams} from 'next/navigation';
import {GradeHistory} from './grade-history';
import {GradeAnalysis} from './ai-tools';
import {ClipboardList} from 'lucide-react';
import {DatedSheet} from './dated-sheet';
import type {DatedOfflineCommand, DatedScore} from '@/domain/dated';
import {ReportExport} from './report-export';
import {buildReport} from '@/domain/reports';
import {officialLayoutFor} from '@/domain/report-layout';
import {ar} from '@/i18n/ar';
import {convertDigits, useDigits} from './digits-provider';
import {AcademicError} from '@/domain/academic';
import {
  calculateSubjectResult,
  cellKey,
  exemptionFor,
  gradeCommandSchema,
  gradeScale,
  primaryCardColumns,
  primaryMonths,
  parseScore,
  type GradeColumn,
  type GradeCommand,
  type GradeSnapshot,
} from '@/domain/grades';

const t = ar.gradeSheet;
// The grade book in three sheets, like the teacher's paper register:
// daily (homework, activity, oral… — for follow-up), monthly (one column per month — for follow-up), and the term
// sheet (first term, mid-year, second term → annual work, final exam → final grade and result).
type Sheet = 'daily' | 'monthly' | 'term';
const termKinds: GradeColumn['kind'][] = ['first_term', 'mid_year', 'second_term', 'final_exam'];
const sheetOf = (c: GradeColumn): Sheet =>
  c.kind === 'monthly' ? 'monthly' : termKinds.includes(c.kind) ? 'term' : 'daily';
// Phones show the short month names of Iraqi registers.
const shortMonth = (name: string) =>
  ({'تشرين الأول': 'ت1', 'تشرين الثاني': 'ت2', 'كانون الأول': 'ك1', 'كانون الثاني': 'ك2'})[name] ?? name;
const nameOf = (c: GradeColumn) => (c.name === c.kind ? ar.gradeKinds[c.kind] : c.name);
// New grade books start with these daily kinds next to the four term columns the server creates; the monthly
// sheet adds its column when it first opens.
const starterColumns = [
  {name: 'واجب يومي', kind: 'homework' as const, maxScore: 10},
  {name: 'نشاط', kind: 'activity' as const, maxScore: 10},
  {name: 'شفهي', kind: 'oral' as const, maxScore: 10},
];
const errors: Record<string, string> = {
  YEAR_CLOSED: ar.yearGradeReadonly,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  FEATURE_NOT_IN_PLAN: ar.gradeSheet.planLocked,
  VERSION_CONFLICT: ar.academicConflict,
  OPERATION_CONFLICT: ar.academicConflict,
  SCORE_RANGE: ar.scoreError,
  COLUMN_LIMIT: ar.columnLimit,
  DUPLICATE_NAME: ar.duplicateName,
  DUPLICATE_BOOK: ar.duplicateName,
  FORBIDDEN: ar.academicDenied,
  NO_LOCAL_COPY: ar.attendanceSheet.errors.NO_LOCAL_COPY,
  NEEDS_INTERNET: ar.needsInternet,
};
const noSubscribe = () => () => {};
function demoExemption() {
  try {
    return JSON.parse(localStorage.getItem('teacherpro-demo-settings') ?? 'null')?.exemptionEnabled === true;
  } catch {
    return false;
  }
}

// `saveLocal`: the offline page keeps every grade on the device first (its queue sends it when there is internet).
export function GradeSheet({
  initial,
  demo = false,
  saveLocal,
  dated,
  gradesEnabled = true,
}: {
  initial: GradeSnapshot;
  demo?: boolean;
  // False on plans without grades (FREE, EXAMS): the sheet opens read-only; nothing recorded is hidden.
  gradesEnabled?: boolean;
  saveLocal?: (cmd: GradeCommand | DatedOfflineCommand) => Promise<void>;
  dated?: DatedScore[];
}) {
  // Grade cells show the chosen digits (١٢٣ or 123); the stored value keeps Latin digits.
  const digits = useDigits();
  const params = useSearchParams();
  const [s, setS] = useState(initial);
  const ac = s.roster.academic;
  const [yearId, setYearId] = useState(
    params.get('year') ?? ac.years.find(y => y.isCurrent)?.id ?? ac.years[0]?.id ?? ''
  );
  const classes = ac.classes.filter(c => c.yearId === yearId && !c.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const [classId, setClassId] = useState(params.get('class') ?? classes[0]?.id ?? '');
  const cls = ac.classes.find(c => c.id === classId);
  const sections = ac.sections
    .filter(x => x.classId === classId && !x.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const [sectionId, setSectionId] = useState('');
  const subjects = ac.subjects.filter(sub => cls?.subjectIds.includes(sub.id));
  const [subjectId, setSubjectId] = useState(params.get('subject') ?? subjects[0]?.id ?? '');
  const [chosenSheet, setSheet] = useState<Sheet>('daily');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // The local demo keeps its settings in this browser; a real school's setting comes with its data.
  const demoExempt = useSyncExternalStore(noSubscribe, demoExemption, () => false);
  const exemptionOn = demo ? demoExempt : !!ac.workspace.exemptionEnabled;
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  const year = ac.years.find(y => y.id === yearId);
  const book = s.books.find(b => b.yearId === yearId && b.classId === classId && b.subjectId === subjectId);
  const ws = ac.workspace;
  const sheet: Sheet = gradeScale(cls?.name) === 10 ? 'term' : chosenSheet;
  // Primary one to three are marked out of 10.
  const scale = gradeScale(cls?.name);
  // Primary one to three: one sheet, laid out like the grade card.
  const card = scale === 10;
  const editable =
    gradesEnabled && year?.status === 'open' && ['active', 'trialing'].includes(ws.subscriptionStatus) && !!book;
  const allColumns = useMemo(
    () =>
      s.columns
        .filter(c => c.bookId === book?.id && !c.archived && c.kind !== 'second_round')
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    [s.columns, book?.id]
  );
  // Looked up for every cell on every keystroke: built once per snapshot instead of searching the whole year's grades.
  const cellIndex = useMemo(() => {
    const m = new Map<string, GradeSnapshot['cells'][number]>();
    for (const x of s.cells) m.set(cellKey(x.enrollmentId, x.columnId), x);
    return m;
  }, [s.cells]);
  const studentById = useMemo(() => new Map(s.roster.students.map(st => [st.id, st])), [s.roster.students]);
  const columns = allColumns.filter(c => sheetOf(c) === sheet);
  const termOrder = (c: GradeColumn) => termKinds.indexOf(c.kind);
  if (sheet === 'term') columns.sort((a, b) => termOrder(a) - termOrder(b));
  const roster = s.roster.enrollments
    .filter(e => e.yearId === yearId && e.classId === classId && (!sectionId || e.sectionId === sectionId))
    .map(e => ({e, student: studentById.get(e.studentId)!}))
    .filter(r => r.student && !r.student.archived && r.e.status === 'active')
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
  const scoreOf = (enrollmentId: string, c: GradeColumn) => {
    const key = cellKey(enrollmentId, c.id);
    if (key in drafts) return drafts[key];
    const v = cellIndex.get(key)?.score;
    return v === null || v === undefined ? '' : String(v);
  };
  const valuesFor = (enrollmentId: string) => {
    const out: Record<string, number | null> = {};
    for (const c of allColumns) {
      try {
        out[c.id] = parseScore(scoreOf(enrollmentId, c), c.maxScore);
      } catch {
        out[c.id] = null;
      }
    }
    return out;
  };

  async function send(raw: Record<string, unknown>) {
    const snap = latest.current;
    const cmd = gradeCommandSchema.parse({
      operationId: crypto.randomUUID(),
      workspaceId: snap.roster.academic.workspace.id,
      workspaceVersion: snap.roster.academic.workspace.version,
      ...raw,
    });
    const {applyDemoGrades} = await import('@/demo/grade-reducer');
    if (saveLocal) {
      // On the offline page only grades are saved; adding books or columns needs the platform online.
      if (cmd.action !== 'grades.save') {
        if (demo) return applyDemoGrades(snap, cmd);
        throw new AcademicError('NEEDS_INTERNET');
      }
      const next = applyDemoGrades(snap, cmd);
      await saveLocal(cmd);
      return next;
    }
    if (demo) return applyDemoGrades(snap, cmd);
    const live = await import('@/offline/live-sync');
    const offline = async () => {
      const next = applyDemoGrades(snap, cmd);
      await live.queueOffline(snap.roster.academic.workspace.id, cmd, copy => ({
        ...copy,
        grades: snap,
        attendance: {...copy.attendance, roster: snap.roster},
      }));
      setNotice(ar.gradesSavedOnDevice);
      return next;
    };
    const queueable = cmd.action === 'grades.save';
    if (queueable && (!navigator.onLine || (await live.pendingFor(snap.roster.academic.workspace.id).catch(() => 0))))
      return offline();
    let r: Response;
    try {
      r = await fetch('/api/grades', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(cmd),
      });
    } catch (e) {
      if (queueable && live.isNetworkFailure(e)) return offline();
      throw e;
    }
    const data = await r.json();
    if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
    return data.state as GradeSnapshot;
  }
  const run = useCallback(async (work: () => Promise<GradeSnapshot>) => {
    setBusy(true);
    setError('');
    try {
      const next = await work();
      latest.current = next;
      setS(next);
      return true;
    } catch (e) {
      const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.name : '';
      setError(errors[code] ?? ar.servicesUnavailable);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  // Typing saves on its own shortly after the teacher stops.
  useEffect(() => {
    if (!book || !Object.keys(drafts).length || busy) return;
    const timer = setTimeout(() => {
      const captured = {...drafts};
      let cells;
      try {
        cells = Object.entries(captured).map(([key, value]) => {
          const [enrollmentId, columnId] = key.split(':');
          const c = s.columns.find(x => x.id === columnId)!;
          return {
            enrollmentId,
            columnId,
            score: parseScore(value, c.maxScore),
            baseVersion: cellIndex.get(key)?.version ?? 0,
          };
        });
      } catch {
        setError(ar.scoreError);
        return;
      }
      void run(() => send({action: 'grades.save', bookId: book.id, cells})).then(ok => {
        if (ok) setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k, v]) => captured[k] !== v)));
      });
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, busy, book?.id]);

  async function createBook() {
    if (!subjectId) return;
    const ok = await run(() => send({action: 'book.create', yearId, classId, subjectId}));
    if (!ok) return;
    const created = latest.current.books.find(
      b => b.yearId === yearId && b.classId === classId && b.subjectId === subjectId
    );
    if (!created) return;
    if (scale !== 100) await fitScale(created.id);
    // Primary one to three: the grade card months instead of daily kinds.
    if (card) await addCardMonths(created.id);
    else for (const c of starterColumns) await run(() => send({action: 'column.create', bookId: created.id, ...c}));
  }
  async function addCardMonths(bookId: string) {
    for (const name of primaryMonths) {
      const snap = latest.current;
      if (snap.columns.some(c => c.bookId === bookId && !c.archived && c.kind === 'monthly' && c.name === name))
        continue;
      await run(() => send({action: 'column.create', bookId, name, kind: 'monthly', maxScore: 10}));
    }
  }
  // Term and final-exam columns follow the class scale; a column is changed only while no grade in it is higher.
  async function fitScale(bookId: string) {
    const snap = latest.current;
    for (const c of snap.columns.filter(x => x.bookId === bookId && !x.archived && termKinds.includes(x.kind))) {
      if (c.maxScore === scale) continue;
      if (snap.cells.some(v => v.columnId === c.id && v.score !== null && v.score > scale)) continue;
      const current = latest.current.columns.find(x => x.id === c.id)!;
      await run(() =>
        send({
          action: 'column.update',
          targetId: current.id,
          baseVersion: current.version,
          name: current.name,
          kind: current.kind,
          maxScore: scale,
          enabled: current.enabled,
        })
      );
    }
  }
  // An existing book of a class marked out of 10 is brought to that scale once, when opened.
  const fitted = useRef('');
  useEffect(() => {
    if (!book || !editable || scale === 100 || fitted.current === book.id) return;
    fitted.current = book.id;
    void (async () => {
      if (
        s.columns.some(c => c.bookId === book.id && !c.archived && termKinds.includes(c.kind) && c.maxScore !== scale)
      )
        await fitScale(book.id);
      if (card) await addCardMonths(book.id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id, editable, scale]);
  const columnAction = useCallback(
    (raw: Record<string, unknown>) => run(() => send(raw)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, demo]
  );
  // The average of a term's monthly grades is written into its term column on the term sheet.
  const syncTerms = useCallback(
    async (items: {enrollmentId: string; kind: 'first_term' | 'second_term'; score: number | null}[]) => {
      const snap = latest.current;
      if (!book) return;
      const cells = items.flatMap(it => {
        const col = snap.columns.find(c => c.bookId === book.id && !c.archived && c.kind === it.kind);
        if (!col) return [];
        const cur = snap.cells.find(x => x.enrollmentId === it.enrollmentId && x.columnId === col.id);
        const score = it.score === null ? null : Math.min(it.score, col.maxScore);
        if ((cur?.score ?? null) === score) return [];
        return [{enrollmentId: it.enrollmentId, columnId: col.id, score, baseVersion: cur?.version ?? 0}];
      });
      if (cells.length) await run(() => send({action: 'grades.save', bookId: book.id, cells}));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, book?.id, demo]
  );
  // Excel-like keys: Enter / arrows move between cells.
  function move(e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    const next =
      e.key === 'Enter' || e.key === 'ArrowDown'
        ? [row + 1, col]
        : e.key === 'ArrowUp'
          ? [row - 1, col]
          : e.key === 'ArrowLeft'
            ? [row, col + 1]
            : e.key === 'ArrowRight'
              ? [row, col - 1]
              : null;
    if (!next) return;
    const target = document.querySelector<HTMLInputElement>(`[data-cell="${next[0]}:${next[1]}"]`);
    if (!target) return;
    e.preventDefault();
    target.focus();
    target.select();
  }
  const exemption = exemptionOn ? exemptionFor({exemptionEnabled: true}, cls?.name) : false;
  const cardColumns = card ? primaryCardColumns(allColumns) : [];
  const termColumns = card ? cardColumns : columns.filter(c => c.kind !== 'final_exam');
  const finalExam = card ? undefined : columns.find(c => c.kind === 'final_exam');
  const sheets: [Sheet, string][] = [
    ['daily', t.daily],
    ['monthly', t.monthly],
    ['term', t.term],
  ];
  const cellInput = (rowIndex: number, colIndex: number, enrollmentId: string, c: GradeColumn, name: string) => {
    const value = scoreOf(enrollmentId, c);
    let invalid = false;
    try {
      parseScore(value, c.maxScore);
    } catch {
      invalid = true;
    }
    return (
      <td key={c.id} className="border border-border p-0">
        <input
          data-cell={`${rowIndex}:${colIndex}`}
          className={`excel-cell h-10 w-full bg-transparent px-1 text-center text-sm outline-none focus:bg-primary/10 focus:ring-2 focus:ring-primary focus:ring-inset disabled:text-muted-foreground ${invalid ? 'bg-danger/10 text-danger' : ''}`}
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${name} · ${nameOf(c)}`}
          value={convertDigits(value, digits)}
          disabled={!editable}
          onFocus={e => e.currentTarget.select()}
          onKeyDown={e => move(e, rowIndex, colIndex)}
          onChange={e => {
            setDrafts(d => ({
              ...d,
              [cellKey(enrollmentId, c.id)]: convertDigits(e.target.value, 'latn').replace('٫', '.'),
            }));
            setNotice('');
          }}
        />
      </td>
    );
  };
  return (
    <div className="space-y-4">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      {!gradesEnabled && (
        <p role="note" className="rounded-xl border border-primary/30 bg-primary/6 p-4 text-sm leading-7">
          {t.planLocked}{' '}
          <a
            className="font-semibold text-primary underline-offset-4 hover:underline"
            href={`/subscription?workspace=${ws.id}`}
          >
            {t.planLockedLink}
          </a>
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <ClipboardList className="size-7 text-primary" />
            {t.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t.hint}</p>
        </div>
        {book && year && sheet === 'term' && (
          <ReportExport
            filename={`درجات ${cls?.name ?? ''} ${ac.subjects.find(x => x.id === subjectId)?.name ?? ''}`.trim()}
            source={(() => {
              const options = {
                kind: 'grades' as const,
                yearId,
                classId,
                sectionId: sectionId || null,
                bookId: book.id,
                studentId: null,
                from: year.startsOn,
                to: year.endsOn,
                includeInactive: false,
                header: '',
                footer: '',
                teacher: '',
                signature: '',
                orientation: 'landscape' as const,
              };
              const build = () =>
                buildReport(
                  {grades: s, attendance: {roster: s.roster, sessions: [], records: []}},
                  {...options, layout: officialLayoutFor('grades')},
                  new Date().toISOString()
                );
              // Without internet the sheet is printed from what this page holds.
              return demo
                ? {kind: 'local' as const, build}
                : {kind: 'server' as const, workspaceId: ws.id, options, fallback: build};
            })()}
          />
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="field">
          <span>{t.year}</span>
          <select
            className="control"
            value={yearId}
            onChange={e => {
              const first = ac.classes.find(c => c.yearId === e.target.value && !c.archived);
              setYearId(e.target.value);
              setClassId(first?.id ?? '');
              setSubjectId(first?.subjectIds[0] ?? '');
              setSectionId('');
              setDrafts({});
            }}
          >
            {ac.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.status !== 'open' ? ` · ${ar.attendanceSheet.archived}` : ''}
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
              setSubjectId(ac.classes.find(c => c.id === e.target.value)?.subjectIds[0] ?? '');
              setSectionId('');
              setDrafts({});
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
              <option value="">{t.allSections}</option>
              {sections.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>{t.subject}</span>
          <select
            className="control"
            value={subjectId}
            onChange={e => {
              setSubjectId(e.target.value);
              setDrafts({});
            }}
          >
            {subjects.map(x => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {book && <GradeHistory key={book.id} workspaceId={ws.id} bookId={book.id} demo={demo || !!saveLocal} />}
      {book && !saveLocal && <GradeAnalysis key={`a-${book.id}`} workspaceId={ws.id} bookId={book.id} demo={demo} />}
      {!book ? (
        <div className="panel space-y-3 p-6 text-sm">
          <p>{subjects.length ? t.noBook : t.noSubjects}</p>
          {subjects.length > 0 && year?.status === 'open' && gradesEnabled && (
            <button className="btn-primary" disabled={busy} onClick={createBook}>
              {t.createBook}
            </button>
          )}
        </div>
      ) : (
        <>
          {!card && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label={t.sheets}>
                {sheets.map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={sheet === key}
                    onClick={() => setSheet(key)}
                    className={`min-h-10 rounded-lg px-3 text-sm font-bold sm:px-5 ${sheet === key ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{card ? t.cardHint : sheet === 'term' ? t.termHint : ''}</p>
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
          {!roster.length ? (
            <p className="panel p-6 text-sm">{t.noStudents}</p>
          ) : sheet !== 'term' ? (
            year && (
              <DatedSheet
                key={`${book.id}:${sheet}`}
                mode={sheet}
                book={book}
                columns={allColumns}
                roster={roster}
                year={year}
                editable={editable}
                demo={demo}
                workspaceId={ws.id}
                scale={scale}
                onColumn={columnAction}
                meta={[
                  [t.cls, cls?.name ?? ''],
                  [t.subject, ac.subjects.find(x => x.id === subjectId)?.name ?? ''],
                  [t.year, year.name],
                ]}
                filename={`درجات ${cls?.name ?? ''} ${ac.subjects.find(x => x.id === subjectId)?.name ?? ''}`.trim()}
                onTermAverages={syncTerms}
                local={saveLocal && !demo ? {scores: dated ?? [], save: saveLocal} : undefined}
              />
            )
          ) : (
            <div className="panel overflow-hidden">
              <table className="w-full table-fixed border-collapse text-center text-sm" aria-label={t.title}>
                <colgroup>
                  <col className="w-[30%] sm:w-[24%]" />
                  {(card ? termColumns : [...termColumns, 'annual', finalExam, 'final', 'result']).map((c, i) => (
                    <col key={typeof c === 'string' ? c : (c?.id ?? i)} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-muted">
                    <th scope="col" className="border border-border px-2 py-2 text-right text-xs sm:text-sm">
                      {t.student}
                    </th>
                    {termColumns.map(c => (
                      <th key={c.id} scope="col" className="border border-border px-0.5 py-1.5 text-[11px] sm:text-xs">
                        {card && c.kind === 'monthly' ? (
                          <>
                            <span className="block truncate sm:hidden">{shortMonth(c.name)}</span>
                            <span className="hidden leading-4 break-words sm:block">{c.name}</span>
                          </>
                        ) : (
                          <span className="block leading-4 break-words">{nameOf(c)}</span>
                        )}
                        <span className="block font-normal text-muted-foreground">/{c.maxScore}</span>
                      </th>
                    ))}
                    {!card && (
                      <>
                        <th
                          scope="col"
                          className="border border-border bg-primary/10 px-0.5 py-1.5 text-[11px] sm:text-xs"
                        >
                          {t.annual}
                          <span className="block font-normal text-muted-foreground">/{scale}</span>
                        </th>
                        {finalExam && (
                          <th scope="col" className="border border-border px-0.5 py-1.5 text-[11px] sm:text-xs">
                            <span className="block leading-4">{nameOf(finalExam)}</span>
                            <span className="block font-normal text-muted-foreground">/{finalExam.maxScore}</span>
                          </th>
                        )}
                        <th
                          scope="col"
                          className="border border-border bg-primary/10 px-0.5 py-1.5 text-[11px] sm:text-xs"
                        >
                          {t.final}
                          <span className="block font-normal text-muted-foreground">/{scale}</span>
                        </th>
                        <th
                          scope="col"
                          className="border border-border bg-primary/10 px-0.5 py-1.5 text-[11px] sm:text-xs"
                        >
                          {t.result}
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {roster.map(({e, student}, rowIndex) => {
                    if (card)
                      return (
                        <tr key={e.id}>
                          <th
                            scope="row"
                            className="truncate border border-border px-2 text-right text-xs font-semibold sm:text-sm"
                            title={student.name}
                          >
                            {student.name}
                          </th>
                          {termColumns.map((c, colIndex) => cellInput(rowIndex, colIndex, e.id, c, student.name))}
                        </tr>
                      );
                    const result = calculateSubjectResult(book.policy, allColumns, valuesFor(e.id), exemption, scale);
                    const exempt = !!result.exempt;
                    const status = exempt
                      ? t.exempt
                      : result.passed === null
                        ? t.incomplete
                        : result.passed
                          ? t.passed
                          : t.failed;
                    return (
                      <tr key={e.id}>
                        <th
                          scope="row"
                          className="truncate border border-border px-2 text-right text-xs font-semibold sm:text-sm"
                          title={student.name}
                        >
                          {student.name}
                        </th>
                        {termColumns.map((c, colIndex) => cellInput(rowIndex, colIndex, e.id, c, student.name))}
                        <td
                          className="border border-border bg-primary/5 font-bold"
                          data-testid={`annual-${student.code}`}
                        >
                          {result.annualAverage ?? '—'}
                        </td>
                        {finalExam &&
                          (exempt ? (
                            <td className="border border-border text-xs text-success">{t.exempt}</td>
                          ) : (
                            cellInput(rowIndex, termColumns.length, e.id, finalExam, student.name)
                          ))}
                        <td
                          className="border border-border bg-primary/5 font-bold"
                          data-testid={`final-${student.code}`}
                        >
                          {result.finalGrade ?? '—'}
                        </td>
                        <td
                          className={`border border-border bg-primary/5 text-xs font-bold ${exempt || result.passed ? 'text-success' : result.passed === false ? 'text-danger' : 'text-muted-foreground'}`}
                        >
                          {status}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {sheet === 'term' && editable && Object.keys(drafts).length > 0 && (
            <p className="text-xs text-muted-foreground" role="status">
              {busy ? t.saving : t.willSave}
            </p>
          )}
        </>
      )}
    </div>
  );
}
