'use client';
import {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {BookOpen, ChevronLeft, ChevronRight, Loader2, Plus, Printer, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {AcademicSnapshot} from '@/domain/academic';
import {weekdayNames, type CalendarSnapshot} from '@/domain/calendar';
import {addDays, planFields, weekStart, type LessonPlan, type PlanField} from '@/domain/plan-book';

const t = ar.planBook;
type Draft = Omit<LessonPlan, 'id' | 'version'> & {id?: string; version?: number};
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date());
const dateLabel = (d: string) =>
  new Intl.DateTimeFormat('ar-IQ', {day: 'numeric', month: 'long', timeZone: 'UTC'}).format(new Date(`${d}T00:00:00Z`));
// «دفتر الخطة»: the week's lessons from the timetable, each with its plan; free plans for other lessons; printed as a book.
export function PlanBook({
  workspaceId,
  academic,
  calendar,
  initial,
  initialWeek,
  demo = false,
}: {
  workspaceId: string;
  academic: AcademicSnapshot;
  calendar: CalendarSnapshot;
  initial: LessonPlan[];
  initialWeek: string;
  demo?: boolean;
}) {
  const [week, setWeek] = useState(initialWeek),
    [plans, setPlans] = useState(initial),
    [loading, setLoading] = useState(false),
    [draft, setDraft] = useState<Draft | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [printing, setPrinting] = useState(false);
  const days = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].filter(i => calendar.weekdays.includes(i)).map(i => addDays(week, i)),
    [week, calendar.weekdays]
  );
  const sectionName = (id: string) => {
    const s = academic.sections.find(x => x.id === id);
    const c = academic.classes.find(x => x.id === s?.classId);
    return c && s ? `${c.name} · ${s.name}` : t.archived;
  };
  const subjectName = (id: string | null) => (id ? (academic.subjects.find(x => x.id === id)?.name ?? '') : '');
  const year = academic.years.find(y => y.isCurrent) ?? academic.years[0];
  const sections = academic.sections.filter(
    s => !s.archived && academic.classes.some(c => c.id === s.classId && c.yearId === year?.id && !c.archived)
  );
  async function load(w: string) {
    setWeek(w);
    if (demo) return;
    setLoading(true);
    try {
      const r = await fetch(
        `/api/plan-book?${new URLSearchParams({workspace: workspaceId, from: w, to: addDays(w, 6)})}`,
        {cache: 'no-store'}
      );
      if (!r.ok) throw new Error();
      setPlans(await r.json());
    } catch {
      setError(t.errors.default);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-only');
    const done = () => {
      document.body.classList.remove('print-only');
      setPrinting(false);
    };
    window.addEventListener('afterprint', done, {once: true});
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('print-only');
    };
  }, [printing]);
  const lessonsOf = (day: string) => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    return calendar.slots.filter(s => s.weekday === weekday).sort((a, b) => a.period - b.period);
  };
  const planFor = (day: string, sectionId: string, period: number | null) =>
    plans.find(p => p.day === day && p.sectionId === sectionId && p.period === period);
  const extras = (day: string) =>
    plans.filter(p => p.day === day && !lessonsOf(day).some(s => s.sectionId === p.sectionId && s.period === p.period));
  const open = (base: Partial<Draft> & {day: string; sectionId: string}, plan?: LessonPlan) =>
    setDraft(
      plan ?? {
        subjectId: null,
        period: null,
        title: '',
        objectives: '',
        aids: '',
        method: '',
        assessment: '',
        homework: '',
        notes: '',
        ...base,
      }
    );
  async function save() {
    if (!draft) return;
    if (!draft.title.trim()) return setError(t.errors.TITLE);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let id = draft.id;
      if (!demo) {
        const r = await fetch('/api/plan-book', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            workspaceId,
            operationId: crypto.randomUUID(),
            action: 'plan.save',
            ...(draft.id ? {id: draft.id, baseVersion: draft.version} : {}),
            day: draft.day,
            sectionId: draft.sectionId,
            subjectId: draft.subjectId,
            period: draft.period,
            title: draft.title,
            ...Object.fromEntries(planFields.map(f => [f, draft[f]])),
          }),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code ?? '');
        id = body.id;
      }
      const saved: LessonPlan = {...draft, id: id ?? crypto.randomUUID(), version: (draft.version ?? 0) + 1};
      setPlans(all => [...all.filter(p => p.id !== saved.id), saved]);
      setDraft(null);
      setNotice(t.saved);
    } catch (e) {
      setError((t.errors as Record<string, string>)[e instanceof Error ? e.message : ''] ?? t.errors.default);
    } finally {
      setBusy(false);
    }
  }
  async function remove(plan: LessonPlan) {
    if (!confirm(t.removeConfirm)) return;
    if (!demo) {
      const r = await fetch('/api/plan-book', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({workspaceId, operationId: crypto.randomUUID(), action: 'plan.delete', id: plan.id}),
      });
      if (!r.ok) return setError(t.errors.default);
    }
    setPlans(all => all.filter(p => p.id !== plan.id));
    setDraft(null);
  }
  const book = (
    <div className="space-y-4 text-black">
      <h1 className="text-lg font-bold">
        {t.title} · {dateLabel(days[0] ?? week)} – {dateLabel(days.at(-1) ?? week)}
      </h1>
      {days.map(d => {
        const dayPlans = plans.filter(p => p.day === d).sort((a, b) => (a.period ?? 99) - (b.period ?? 99));
        return (
          <section key={d} className="break-inside-avoid">
            <h2 className="mb-1 border-b border-black font-bold">
              {weekdayNames[new Date(`${d}T00:00:00Z`).getUTCDay()]} {dateLabel(d)}
            </h2>
            {!dayPlans.length ? (
              <p className="text-sm">—</p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {[t.period, t.section, t.lesson, ...planFields.slice(0, 5).map(f => t.fields[f])].map(h => (
                      <th key={h} className="border border-black p-1 text-start">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dayPlans.map(p => (
                    <tr key={p.id} className="align-top">
                      <td className="border border-black p-1">{p.period ?? ''}</td>
                      <td className="border border-black p-1">
                        {sectionName(p.sectionId)}
                        <br />
                        {subjectName(p.subjectId)}
                      </td>
                      <td className="border border-black p-1 font-semibold">{p.title}</td>
                      {planFields.slice(0, 5).map(f => (
                        <td key={f} className="whitespace-pre-line border border-black p-1">
                          {p[f]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
    </div>
  );
  return (
    <div className="space-y-5">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div className="page-head">
        <div>
          <h1 className="flex items-center gap-2">
            <BookOpen className="size-7 text-primary" />
            {t.title}
          </h1>
          <p>{t.hint}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="icon-button" aria-label={t.previous} onClick={() => void load(addDays(week, -7))}>
            <ChevronRight className="size-4" />
          </button>
          <span className="text-sm font-semibold">
            {dateLabel(days[0] ?? week)} – {dateLabel(days.at(-1) ?? week)}
          </span>
          <button className="icon-button" aria-label={t.next} onClick={() => void load(addDays(week, 7))}>
            <ChevronLeft className="size-4" />
          </button>
          <button className="btn-secondary" onClick={() => void load(weekStart(today()))}>
            {t.thisWeek}
          </button>
          <button className="btn-secondary gap-2" onClick={() => setPrinting(true)}>
            <Printer className="size-4" />
            {t.print}
          </button>
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/8 p-3 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {notice}
        </p>
      )}
      {!calendar.slots.length && <p className="panel p-4 text-sm text-muted-foreground">{t.noTimetable}</p>}
      {loading && <Loader2 className="size-5 animate-spin" />}
      <div className="space-y-4">
        {days.map(d => (
          <section key={d} aria-labelledby={`day-${d}`} className="panel space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id={`day-${d}`} className="font-bold">
                {weekdayNames[new Date(`${d}T00:00:00Z`).getUTCDay()]} · {dateLabel(d)}
              </h2>
              {sections.length > 0 && (
                <button className="btn-secondary gap-1" onClick={() => open({day: d, sectionId: sections[0].id})}>
                  <Plus className="size-4" />
                  {t.other}
                </button>
              )}
            </div>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {lessonsOf(d).map(s => {
                const p = planFor(d, s.sectionId, s.period);
                return (
                  <li key={s.id}>
                    <button
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-start text-sm hover:border-primary ${p ? 'border-primary/40 bg-primary/6' : 'border-dashed border-border'}`}
                      onClick={() =>
                        open({day: d, sectionId: s.sectionId, subjectId: s.subjectId, period: s.period}, p)
                      }
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted font-bold">
                        {s.period}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          {sectionName(s.sectionId)} {s.subjectId && `· ${subjectName(s.subjectId)}`}
                        </span>
                        <span className={`block text-xs ${p ? '' : 'text-muted-foreground'}`}>
                          {p ? p.title : t.add}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {extras(d).map(p => (
                <li key={p.id}>
                  <button
                    className="flex w-full items-start gap-3 rounded-xl border border-primary/40 bg-primary/6 p-3 text-start text-sm hover:border-primary"
                    onClick={() => open({day: d, sectionId: p.sectionId}, p)}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted font-bold">
                      {p.period ?? '·'}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{sectionName(p.sectionId)}</span>
                      <span className="block text-xs">{p.title}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {draft && (
        <section aria-labelledby="plan-title" className="panel space-y-4 p-5">
          <h2 id="plan-title" className="text-lg font-bold">
            {weekdayNames[new Date(`${draft.day}T00:00:00Z`).getUTCDay()]} {dateLabel(draft.day)}
            {draft.period ? ` · ${t.period} ${draft.period}` : ''}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field">
              <span>{t.section}</span>
              <select
                className="control"
                value={draft.sectionId}
                onChange={e => setDraft({...draft, sectionId: e.target.value})}
              >
                {sections.map(s => (
                  <option key={s.id} value={s.id}>
                    {sectionName(s.id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.subject}</span>
              <select
                className="control"
                value={draft.subjectId ?? ''}
                onChange={e => setDraft({...draft, subjectId: e.target.value || null})}
              >
                <option value="">—</option>
                {academic.subjects
                  .filter(s => !s.archived)
                  .map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field sm:col-span-2">
              <span>{t.lesson}</span>
              <input
                className="control"
                maxLength={200}
                value={draft.title}
                onChange={e => setDraft({...draft, title: e.target.value})}
              />
            </label>
            {planFields.map((f: PlanField) => (
              <label key={f} className={`field ${f === 'objectives' || f === 'method' ? 'sm:col-span-2' : ''}`}>
                <span>{t.fields[f]}</span>
                <textarea
                  className="control min-h-20 leading-7"
                  maxLength={f === 'objectives' || f === 'method' ? 3000 : f === 'assessment' ? 2000 : 1000}
                  value={draft[f]}
                  onChange={e => setDraft({...draft, [f]: e.target.value})}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary gap-2" disabled={busy} onClick={() => void save()}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t.save}
            </button>
            <button className="btn-secondary" onClick={() => setDraft(null)}>
              {t.cancel}
            </button>
            {draft.id && (
              <button className="btn-secondary gap-1" onClick={() => void remove(draft as LessonPlan)}>
                <Trash2 className="size-4" />
                {t.remove}
              </button>
            )}
          </div>
        </section>
      )}
      {printing && createPortal(<div className="print-root print-padded">{book}</div>, document.body)}
    </div>
  );
}
