'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Plus, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {convertDigits, useDigits} from './digits-provider';
import type {AcademicYear} from '@/domain/academic';
import {parseScore, type GradeBook, type GradeColumn} from '@/domain/grades';
import {
  applyDated,
  datedKey,
  isDatedColumn,
  type DatedOfflineCommand,
  type DatedSave,
  type DatedScore,
} from '@/domain/dated';
import {monthWeeks} from './attendance-sheet';
import {ReportExport} from './report-export';
import type {ReportDocument} from '@/domain/reports';
import {todayBaghdad} from '@/lib/digits';

const t = ar.gradeSheet;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const shortDays = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const weekday = (d: string) => new Intl.DateTimeFormat('ar-IQ', {weekday: 'long', timeZone: 'UTC'}).format(day(d));
const monthLabel = (m: string, withYear = true) =>
  new Intl.DateTimeFormat('ar-IQ', {month: 'long', ...(withYear ? {year: 'numeric'} : {}), timeZone: 'UTC'}).format(
    day(`${m}-01`)
  );
function monthsOf(year: AcademicYear) {
  const out: string[] = [];
  for (let d = day(`${year.startsOn.slice(0, 7)}-01`); iso(d) <= year.endsOn; d.setUTCMonth(d.getUTCMonth() + 1))
    out.push(iso(d).slice(0, 7));
  return out;
}
// The demo keeps its dated grades in the page, per grade book, while the teacher moves between sheets.
const demoScores = new Map<string, DatedScore[]>();
const errors: Record<string, string> = {
  HOLIDAY: t.holidayError,
  DATE_OUTSIDE_YEAR: t.outsideYear,
  SCORE_RANGE: ar.scoreError,
  YEAR_CLOSED: ar.yearGradeReadonly,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  FEATURE_NOT_IN_PLAN: ar.gradeSheet.planLocked,
  FORBIDDEN: ar.academicDenied,
  NO_LOCAL_COPY: ar.attendanceSheet.errors.NO_LOCAL_COPY,
};
type Row = {e: {id: string}; student: {name: string}};
export type TermAverage = {enrollmentId: string; kind: 'first_term' | 'second_term'; score: number | null};
const terms = ['first_term', 'second_term'] as const;
// The monthly grades of each term: two months, and a third when the teacher adds it. They are kept on the first day
// of a month of the school year: the first three months for the first term, the sixth to the eighth for the second.
function termSlots(months: string[]) {
  const firsts = months.map(m => `${m}-01`);
  const second = Math.min(5, Math.max(0, firsts.length - 3));
  return [firsts.slice(0, 3), firsts.slice(second, second + 3)];
}
const mean = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null;

// Daily follow-up grades like the attendance register (a week at a time, Friday and Saturday closed), and monthly
// grades: two or three months per term, whose average becomes the term grade.
export function DatedSheet({
  mode,
  book,
  columns,
  roster,
  year,
  editable,
  demo,
  workspaceId,
  scale,
  onColumn,
  meta,
  filename,
  onTermAverages,
  local,
}: {
  mode: 'daily' | 'monthly';
  book: GradeBook;
  columns: GradeColumn[];
  roster: Row[];
  year: AcademicYear;
  editable: boolean;
  demo: boolean;
  workspaceId: string;
  scale: number;
  onColumn: (raw: Record<string, unknown>) => Promise<boolean>;
  meta: [string, string][];
  filename: string;
  onTermAverages: (items: TermAverage[]) => Promise<unknown>;
  // The offline page: grades come from the device copy and are saved there first.
  local?: {scores: DatedScore[]; save: (cmd: DatedOfflineCommand) => Promise<void>};
}) {
  // Grade cells show the chosen digits (١٢٣ or 123); the stored value keeps Latin digits.
  const digits = useDigits();
  const [scores, setScores] = useState<DatedScore[] | null>(() =>
    local ? local.scores : demo ? (demoScores.get(book.id) ?? []) : null
  );
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const loaded = useRef('');
  useEffect(() => {
    if (demo || local || loaded.current === book.id) return;
    loaded.current = book.id;
    let alive = true;
    // Without internet the grades come from the copy saved on this device.
    const fromDevice = async () => {
      const live = await import('@/offline/live-sync');
      const saved = await live.deviceDated(workspaceId).catch(() => null);
      if (!alive) return;
      setScores(saved?.scores ?? []);
      if (!saved) setError(navigator.onLine ? ar.servicesUnavailable : ar.attendanceSheet.errors.NO_LOCAL_COPY);
      // An older device copy has no daily or monthly grades yet: writing still works and is sent later.
      else if (saved.stale) setNotice(t.oldDeviceCopy);
    };
    if (!navigator.onLine) void fromDevice();
    else
      fetch(`/api/grades/dated?workspace=${workspaceId}&book=${book.id}`, {cache: 'no-store'})
        .then(r => (r.ok ? r.json() : Promise.reject(new Error())))
        .then(d => alive && setScores(d.scores))
        .catch(() => void fromDevice());
    return () => {
      alive = false;
    };
  }, [book.id, demo, local, workspaceId]);

  const types = columns.filter(c => isDatedColumn(c) && c.kind !== 'monthly' && c.enabled);
  const monthly = columns.find(c => c.kind === 'monthly' && c.enabled);
  const [typeId, setTypeId] = useState('');
  // A newly added kind opens as soon as it appears.
  const [wanted, setWanted] = useState('');
  const added = wanted ? types.find(c => c.name === wanted) : undefined;
  if (added) {
    setTypeId(added.id);
    setWanted('');
  }
  const type = types.find(c => c.id === typeId) ?? types[0];
  const months = useMemo(() => monthsOf(year), [year]);
  const today = todayBaghdad();
  const [month, setMonth] = useState(() => months.find(m => today.startsWith(m)) ?? months[0] ?? '');
  const weeks = useMemo(() => (month ? monthWeeks(month) : []), [month]);
  const [week, setWeek] = useState(() =>
    Math.max(
      0,
      // The week holding today; on Friday or Saturday, the week that just ended.
      weeks.findLastIndex(w => w[0] <= today)
    )
  );
  const days = (weeks[Math.min(week, weeks.length - 1)] ?? []).filter(d => d >= year.startsOn && d <= year.endsOn);
  const sunday = days[0] ? iso(new Date(day(days[0]).getTime() - day(days[0]).getUTCDay() * 86400000)) : '';
  const fullWeek = sunday ? [0, 1, 2, 3, 4, 5, 6].map(i => iso(new Date(day(sunday).getTime() + i * 86400000))) : [];
  const column = mode === 'daily' ? type : monthly;
  const groups = useMemo(() => termSlots(months), [months]);
  // The third month of a term: shown when the teacher adds it or when it has grades; removing it clears its grades,
  // so the term average goes back to the two months.
  const [third, setThird] = useState<(boolean | null)[]>([null, null]);
  const hasThird = (i: number) => third[i] ?? !!scores?.some(r => r.columnId === monthly?.id && r.day === groups[i][2]);
  const toggleThird = (i: number, on: boolean) => setThird(x => x.map((v, j) => (j === i ? on : v)));
  function removeThird(i: number) {
    if (!monthly) return;
    const d = groups[i][2];
    const filled = roster.filter(({e}) => valueOf(e.id, d) !== '');
    if (filled.length && !window.confirm(t.removeThirdConfirm(t.termNames[i]))) return;
    if (filled.length)
      setDrafts(x => ({...x, ...Object.fromEntries(filled.map(({e}) => [datedKey(e.id, monthly.id, d), '']))}));
    toggleThird(i, false);
  }
  const termMonths = groups.map((g, i) => g.slice(0, hasThird(i) ? 3 : 2));
  const slots = mode === 'daily' ? fullWeek : termMonths.flat();
  const open = (d: string) => (mode === 'daily' ? days.includes(d) : true);
  const termAverage = (list: DatedScore[], eid: string, i: number) =>
    monthly
      ? mean(
          list
            .filter(r => r.enrollmentId === eid && r.columnId === monthly.id && groups[i].includes(r.day))
            .map(r => r.score)
        )
      : null;

  // The monthly sheet needs one monthly column; it is added the first time the sheet opens.
  const creating = useRef(false);
  useEffect(() => {
    if (mode !== 'monthly' || monthly || !editable || local || creating.current) return;
    creating.current = true;
    void onColumn({action: 'column.create', bookId: book.id, name: t.monthlyColumn, kind: 'monthly', maxScore: scale});
  }, [mode, monthly, editable, local, book.id, scale, onColumn]);

  const valueOf = (eid: string, d: string) => {
    if (!column) return '';
    const key = datedKey(eid, column.id, d);
    if (key in drafts) return drafts[key];
    const v = scores?.find(r => r.enrollmentId === eid && r.columnId === column.id && r.day === d)?.score;
    return v === undefined ? '' : String(v);
  };

  // Typing saves on its own shortly after the teacher stops.
  useEffect(() => {
    if (!Object.keys(drafts).length || saving) return;
    const timer = setTimeout(async () => {
      const captured = {...drafts};
      let cells: DatedSave['cells'];
      try {
        cells = Object.entries(captured).map(([key, value]) => {
          const [enrollmentId, columnId, d] = key.split(':');
          const c = columns.find(x => x.id === columnId)!;
          return {enrollmentId, columnId, day: d, score: parseScore(value, c.maxScore)};
        });
      } catch {
        setError(ar.scoreError);
        return;
      }
      setSaving(true);
      setError('');
      try {
        let next: DatedScore[];
        const queued = (): DatedOfflineCommand => ({
          action: 'dated.save',
          operationId: crypto.randomUUID(),
          workspaceId,
          workspaceVersion: 0,
          bookId: book.id,
          cells,
        });
        if (local) {
          next = applyDated(scores ?? [], cells);
          await local.save(queued());
        } else if (demo) {
          next = applyDated(scores ?? [], cells);
          demoScores.set(book.id, next);
        } else {
          const live = await import('@/offline/live-sync');
          // No internet, or changes already waiting: kept on this device and sent later, in order.
          const offline = async () => {
            await live.queueOffline(workspaceId, queued());
            setNotice(ar.gradesSavedOnDevice);
            return applyDated(scores ?? [], cells);
          };
          if (!navigator.onLine || (await live.pendingFor(workspaceId).catch(() => 0))) next = await offline();
          else {
            let r: Response;
            try {
              r = await fetch('/api/grades/dated', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({workspaceId, bookId: book.id, cells}),
              });
            } catch (e) {
              if (!live.isNetworkFailure(e)) throw e;
              r = undefined as unknown as Response;
            }
            if (!r) next = await offline();
            else {
              const data = await r.json();
              if (!r.ok) throw new Error(data.error?.code ?? '');
              next = data.scores;
            }
          }
        }
        setScores(next);
        setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k, v]) => captured[k] !== v)));
        if (mode === 'monthly') {
          const touched = [...new Set(cells.map(c => c.enrollmentId))];
          await onTermAverages(
            touched.flatMap(eid =>
              terms.map((kind, i) => ({enrollmentId: eid, kind, score: termAverage(next, eid, i)}))
            )
          );
        }
      } catch (e) {
        setError(
          errors[e instanceof Error ? (e.name !== 'Error' ? e.name : e.message) : ''] ??
            (navigator.onLine ? ar.servicesUnavailable : t.needsInternet)
        );
      } finally {
        setSaving(false);
      }
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, saving, demo, local, scores, book.id, columns, workspaceId]);

  async function addType() {
    const typed = window.prompt(t.newColumnName, t.newColumnDefault)?.trim();
    if (!typed) return;
    const taken = new Set(columns.map(c => c.name));
    let name = typed;
    for (let i = 2; taken.has(name); i++) name = `${typed} ${i}`;
    if (await onColumn({action: 'column.create', bookId: book.id, name, kind: 'custom', maxScore: 10})) setWanted(name);
  }
  async function removeType(c: GradeColumn) {
    if (!window.confirm(t.removeConfirm(c.name))) return;
    await onColumn({
      action: 'column.archive',
      targetId: c.id,
      baseVersion: c.version,
      reason: 'حذف النوع من الدرجات اليومية',
    });
  }
  // Each sheet prints what it shows: the chosen daily kind for the whole month, or both terms' months and averages.
  const printName = (c: GradeColumn) =>
    `${filename} - ${mode === 'daily' ? t.printDaily(c.name, monthLabel(month)) : t.printMonthly}`;
  function printDoc(c: GradeColumn): ReportDocument {
    const list = scores ?? [];
    const score = (eid: string, d: string) =>
      list.find(r => r.enrollmentId === eid && r.columnId === c.id && r.day === d)?.score ?? null;
    const schoolDays = weeks.flat().filter(d => d >= year.startsOn && d <= year.endsOn && day(d).getUTCDay() < 5);
    const columns =
      mode === 'daily'
        ? [t.student, ...schoolDays.map(d => `${weekday(d)} ${Number(d.slice(8))}`)]
        : [
            t.student,
            ...termMonths.flatMap((g, i) => [
              ...g.map((_, j) => `${t.termNames[i]} · ${t.monthNames[j]}`),
              t.termAverage(t.termNames[i]),
            ]),
          ];
    const rows = roster.map(({e, student}) =>
      mode === 'daily'
        ? [student.name, ...schoolDays.map(d => score(e.id, d))]
        : [student.name, ...termMonths.flatMap((g, i) => [...g.map(d => score(e.id, d)), termAverage(list, e.id, i)])]
    );
    const title = mode === 'daily' ? t.printDaily(c.name, monthLabel(month)) : t.printMonthly;
    return {
      title,
      metadata: meta,
      header: '',
      footer: '',
      teacher: '',
      signature: '',
      orientation: 'landscape',
      generatedAt: new Date().toISOString(),
      tables: [{title, columns, rows}],
      metrics: [],
      notes: [],
    };
  }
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
    const target = document.querySelector<HTMLInputElement>(`[data-dated="${next[0]}:${next[1]}"]`);
    if (!target) return;
    e.preventDefault();
    target.focus();
    target.select();
  }
  return (
    <div className="space-y-3">
      {mode === 'daily' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t.types}>
            {types.map(c => (
              <button
                key={c.id}
                role="tab"
                aria-selected={c.id === type?.id}
                onClick={() => setTypeId(c.id)}
                className={`min-h-10 rounded-full border px-4 text-sm font-bold ${c.id === type?.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
          {editable && type && (
            <button
              className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-danger/10 hover:text-danger"
              aria-label={t.remove(type.name)}
              onClick={() => void removeType(type)}
            >
              <X className="size-4" />
            </button>
          )}
          {editable && (
            <button className="btn-secondary min-h-10 gap-1 rounded-full" onClick={() => void addType()}>
              <Plus className="size-4" />
              {t.addType}
            </button>
          )}
        </div>
      )}
      {mode === 'daily' && (
        <div className="flex flex-wrap items-end gap-3">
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
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t.weeks}>
            {weeks.map((w, i) => (
              <button
                key={w[0]}
                role="tab"
                aria-selected={i === week}
                onClick={() => setWeek(i)}
                className={`min-h-10 rounded-full border px-4 text-sm font-bold ${i === week ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
              >
                {ar.attendanceSheet.week(i + 1)}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && !error && (
        <p role="status" className="rounded-xl bg-sky-500/10 p-3 text-sm text-sky-800 dark:text-sky-200">
          {notice}
        </p>
      )}
      {!column ? (
        <p className="panel p-6 text-sm">{mode === 'daily' ? t.noTypes : t.preparingMonthly}</p>
      ) : scores === null ? (
        <p role="status" className="panel p-6 text-sm">
          {t.loading}
        </p>
      ) : (
        <>
          <ReportExport
            key={`${mode}:${column.id}:${month}`}
            filename={printName(column)}
            source={{kind: 'local', build: () => printDoc(column)}}
          />
          <div className="panel overflow-hidden">
            <table
              className="w-full table-fixed border-collapse text-center text-sm"
              aria-label={mode === 'daily' ? `${column.name} · ${monthLabel(month)}` : t.monthly}
            >
              <colgroup>
                <col className={mode === 'daily' ? 'w-[26%] sm:w-[22%]' : 'w-[22%] sm:w-[18%]'} />
                {mode === 'daily'
                  ? slots.map(d => <col key={d} />)
                  : termMonths.map((g, i) => [
                      ...g.map(d => <col key={d} />),
                      <col key={`avg${i}`} className="w-[10%] sm:w-[9%]" />,
                    ])}
              </colgroup>
              <thead>
                {mode === 'monthly' && (
                  <tr className="bg-muted">
                    <th
                      rowSpan={2}
                      scope="col"
                      className="border border-border px-2 py-2 text-right text-xs sm:text-sm"
                    >
                      {t.student}
                    </th>
                    {termMonths.map((g, i) => (
                      <th
                        key={i}
                        colSpan={g.length + 1}
                        scope="colgroup"
                        className="border border-border px-1 py-1.5 text-xs sm:text-sm"
                      >
                        <span className="inline-flex flex-wrap items-center justify-center gap-1">
                          {t.termNames[i]}
                          {editable && !hasThird(i) && (
                            <button
                              type="button"
                              className="inline-flex min-h-7 items-center gap-0.5 rounded-full border border-border bg-card px-2 text-[11px] font-bold text-primary hover:bg-primary/10"
                              aria-label={t.addThird(t.termNames[i])}
                              onClick={() => toggleThird(i, true)}
                            >
                              <Plus className="size-3" />
                              {t.thirdMonth}
                            </button>
                          )}
                        </span>
                      </th>
                    ))}
                  </tr>
                )}
                <tr className="bg-muted">
                  {mode === 'daily' && (
                    <th scope="col" className="border border-border px-2 py-2 text-right text-xs sm:text-sm">
                      {t.student}
                    </th>
                  )}
                  {mode === 'daily'
                    ? slots.map(d => (
                        <th
                          key={d}
                          scope="col"
                          className={`border border-border px-0.5 py-1.5 text-[11px] sm:text-xs ${open(d) ? '' : 'text-muted-foreground'}`}
                        >
                          <span className="block truncate font-bold">
                            <span className="sm:hidden">{shortDays[day(d).getUTCDay()]}</span>
                            <span className="hidden sm:inline">{weekday(d)}</span>
                          </span>
                          <span className="block font-normal text-muted-foreground">{Number(d.slice(8))}</span>
                          {day(d).getUTCDay() > 4 && (
                            <span className="block text-[10px] font-normal">{ar.attendanceSheet.holiday}</span>
                          )}
                        </th>
                      ))
                    : termMonths.map((g, i) => [
                        ...g.map((d, j) => (
                          <th key={d} scope="col" className="border border-border px-0.5 py-1.5 text-[11px] sm:text-xs">
                            <span className="block leading-4 break-words">{t.monthNames[j]}</span>
                            <span className="block font-normal text-muted-foreground">/{column.maxScore}</span>
                            {j === 2 && editable && (
                              <button
                                type="button"
                                className="mx-auto mt-0.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-danger/10 hover:text-danger"
                                aria-label={t.removeThird(t.termNames[i])}
                                title={t.removeThird(t.termNames[i])}
                                onClick={() => removeThird(i)}
                              >
                                <X className="size-3.5" />
                              </button>
                            )}
                          </th>
                        )),
                        <th
                          key={`avg${i}`}
                          scope="col"
                          className="border border-border bg-primary/10 px-0.5 py-1.5 text-[11px] sm:text-xs"
                        >
                          <span className="block leading-4 break-words">{t.termAverage(t.termNames[i])}</span>
                        </th>,
                      ])}
                </tr>
              </thead>
              <tbody>
                {roster.map(({e, student}, rowIndex) => {
                  let next = 0;
                  const cell = (d: string, label: string) => {
                    const at = next++;
                    const value = valueOf(e.id, d);
                    let invalid = false;
                    try {
                      parseScore(value, column.maxScore);
                    } catch {
                      invalid = true;
                    }
                    return (
                      <td key={d} className="border border-border p-0">
                        <input
                          data-dated={`${rowIndex}:${at}`}
                          className={`excel-cell h-10 w-full bg-transparent px-0.5 text-center text-sm outline-none focus:bg-primary/10 focus:ring-2 focus:ring-primary focus:ring-inset disabled:text-muted-foreground ${invalid ? 'bg-danger/10 text-danger' : ''}`}
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={`${student.name} · ${label}`}
                          value={convertDigits(value, digits)}
                          disabled={!editable}
                          onFocus={ev => ev.currentTarget.select()}
                          onKeyDown={ev => move(ev, rowIndex, at)}
                          onChange={ev =>
                            setDrafts(x => ({
                              ...x,
                              [datedKey(e.id, column.id, d)]: convertDigits(ev.target.value, 'latn').replace('٫', '.'),
                            }))
                          }
                        />
                      </td>
                    );
                  };
                  return (
                    <tr key={e.id}>
                      <th
                        scope="row"
                        className="truncate border border-border px-2 text-right text-xs font-semibold sm:text-sm"
                        title={student.name}
                      >
                        {student.name}
                      </th>
                      {mode === 'daily'
                        ? slots.map(d =>
                            open(d) ? (
                              cell(d, `${weekday(d)} ${Number(d.slice(8))}`)
                            ) : (
                              <td
                                key={d}
                                className={`border border-border ${day(d).getUTCDay() > 4 ? 'bg-muted' : 'bg-muted/50'}`}
                              />
                            )
                          )
                        : termMonths.map((g, i) => [
                            ...g.map((d, j) => cell(d, `${t.termNames[i]} · ${t.monthNames[j]}`)),
                            <td
                              key={`avg${i}`}
                              className="border border-border bg-primary/5 font-bold"
                              data-testid={`term-average-${i}-${rowIndex}`}
                            >
                              {termAverage(scores, e.id, i) ?? '—'}
                            </td>,
                          ])}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground" role="status">
        {saving ? t.saving : Object.keys(drafts).length ? t.willSave : mode === 'daily' ? t.dailyHint : t.monthlyHint}
      </p>
    </div>
  );
}
