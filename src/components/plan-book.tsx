'use client';
import {useRef, useState} from 'react';
import {BookOpen, Check, ChevronLeft, ChevronRight, Loader2, Plus, Printer, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {AcademicSnapshot} from '@/domain/academic';
import {weekdayNames, type CalendarSnapshot} from '@/domain/calendar';
import {addDays, planFields, weekStart, type LessonPlan, type PlanField} from '@/domain/plan-book';
import {defaultSchoolProfile, type SchoolProfile} from '@/domain/school-authority';
import {OfficialHeader} from './official-header';
import {printElement} from '@/lib/print';

const t = ar.planBook;
type Draft = Omit<LessonPlan, 'id' | 'version'> & {id?: string; version?: number};
type Row = {key: string; draft: Draft; fixed: boolean};
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date());
const dateLabel = (d: string) =>
  new Intl.DateTimeFormat('ar-IQ', {day: 'numeric', month: 'long', timeZone: 'UTC'}).format(new Date(`${d}T00:00:00Z`));
const dayName = (d: string) => weekdayNames[new Date(`${d}T00:00:00Z`).getUTCDay()];
const blank = (day: string, sectionId: string, subjectId: string | null, period: number | null): Draft => ({
  day,
  sectionId,
  subjectId,
  period,
  title: '',
  ...(Object.fromEntries(planFields.map(f => [f, ''])) as Record<PlanField, string>),
});
const filled = (d: Draft) => !!d.title.trim() || planFields.some(f => d[f].trim());
// Longer texts get the wider columns of the paper book.
const wide: PlanField[] = ['objectives', 'method', 'intro', 'presentation'];
const maxOf = (f: PlanField) => (wide.includes(f) ? 3000 : f === 'assessment' ? 2000 : 1000);

// «دفتر الخطة»: the Iraqi daily plan. Each working day is a table: one row per lesson of the timetable (and any other
// lesson the teacher adds), with the columns of the paper book. A row saves itself when the teacher leaves it; the
// week prints in landscape, one day per page, under the school's official heading.
export function PlanBook({
  workspaceId,
  academic,
  calendar,
  initial,
  initialWeek,
  profile = defaultSchoolProfile,
  teacher = '',
  demo = false,
}: {
  workspaceId: string;
  academic: AcademicSnapshot;
  calendar: CalendarSnapshot;
  initial: LessonPlan[];
  initialWeek: string;
  profile?: SchoolProfile;
  teacher?: string;
  demo?: boolean;
}) {
  const [week, setWeek] = useState(initialWeek),
    [plans, setPlans] = useState(initial),
    [extra, setExtra] = useState<Row[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const book = useRef<HTMLDivElement>(null);
  const days = [0, 1, 2, 3, 4, 5, 6].filter(i => calendar.weekdays.includes(i)).map(i => addDays(week, i));
  const year = academic.years.find(y => y.isCurrent) ?? academic.years[0];
  const sections = academic.sections.filter(
    s => !s.archived && academic.classes.some(c => c.id === s.classId && c.yearId === year?.id && !c.archived)
  );
  const sectionName = (id: string) => {
    const s = academic.sections.find(x => x.id === id);
    const c = academic.classes.find(x => x.id === s?.classId);
    if (!c || !s) return t.archived;
    return academic.sections.filter(x => x.classId === c.id && !x.archived).length < 2
      ? c.name
      : `${c.name} / ${s.name}`;
  };
  const subjects = academic.subjects.filter(s => !s.archived);
  const subjectName = (id: string | null) => (id ? (academic.subjects.find(x => x.id === id)?.name ?? '') : '');
  async function load(w: string) {
    setWeek(w);
    setExtra([]);
    if (demo) return;
    setLoading(true);
    setError('');
    try {
      const r = await fetch(
        `/api/plan-book?${new URLSearchParams({workspace: workspaceId, from: w, to: addDays(w, 6)})}`,
        {
          cache: 'no-store',
        }
      );
      if (!r.ok) throw new Error();
      setPlans(await r.json());
    } catch {
      setError(t.errors.load);
    } finally {
      setLoading(false);
    }
  }
  // The rows of a day: its timetable lessons (with their plan if written), then plans for other lessons.
  const rowsOf = (day: string): Row[] => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const slots = calendar.slots.filter(s => s.weekday === weekday).sort((a, b) => a.period - b.period);
    const fixed = slots.map(s => {
      const p = plans.find(x => x.day === day && x.sectionId === s.sectionId && x.period === s.period);
      return {key: `slot:${s.id}:${day}`, draft: p ?? blank(day, s.sectionId, s.subjectId, s.period), fixed: true};
    });
    const added = extra.filter(r => r.draft.day === day);
    const others = plans
      .filter(
        p =>
          p.day === day &&
          !slots.some(s => s.sectionId === p.sectionId && s.period === p.period) &&
          !added.some(r => r.draft.id === p.id)
      )
      .map(p => ({key: `plan:${p.id}`, draft: p, fixed: false}));
    return [...fixed, ...others, ...added];
  };
  async function save(d: Draft): Promise<LessonPlan> {
    let id = d.id;
    if (!demo) {
      const r = await fetch('/api/plan-book', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          workspaceId,
          operationId: crypto.randomUUID(),
          action: 'plan.save',
          ...(d.id ? {id: d.id, baseVersion: d.version} : {}),
          day: d.day,
          sectionId: d.sectionId,
          subjectId: d.subjectId,
          period: d.period,
          title: d.title,
          ...Object.fromEntries(planFields.map(f => [f, d[f]])),
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error?.code ?? '');
      id = body.id;
    }
    const saved: LessonPlan = {...d, id: id ?? crypto.randomUUID(), version: (d.version ?? 0) + 1};
    setPlans(all => [...all.filter(p => p.id !== saved.id), saved]);
    return saved;
  }
  async function remove(d: Draft, key: string) {
    if (d.id) {
      if (!confirm(t.removeConfirm)) return;
      if (!demo) {
        const r = await fetch('/api/plan-book', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({workspaceId, operationId: crypto.randomUUID(), action: 'plan.delete', id: d.id}),
        });
        if (!r.ok) return setError(t.errors.default);
      }
      setPlans(all => all.filter(p => p.id !== d.id));
    }
    setExtra(rows => rows.filter(r => r.key !== key));
  }
  const addRow = (day: string) =>
    sections[0] &&
    setExtra(rows => [
      ...rows,
      {key: `new:${crypto.randomUUID()}`, draft: blank(day, sections[0].id, null, null), fixed: false},
    ]);
  const range = `${dateLabel(days[0] ?? week)} – ${dateLabel(days.at(-1) ?? week)}`;
  const printed = days.filter(d => plans.some(p => p.day === d));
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
          <span className="text-sm font-semibold">{range}</span>
          <button className="icon-button" aria-label={t.next} onClick={() => void load(addDays(week, 7))}>
            <ChevronLeft className="size-4" />
          </button>
          <button className="btn-secondary" onClick={() => void load(weekStart(today()))}>
            {t.thisWeek}
          </button>
          <button
            className="btn-secondary gap-2"
            disabled={!printed.length}
            onClick={() =>
              book.current &&
              void printElement(book.current, {pageCss: '@page { size: A4 landscape; margin: 0; }', padded: true})
            }
          >
            <Printer className="size-4" />
            {t.print}
          </button>
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/8 p-3 text-sm text-danger"
        >
          {error}
        </p>
      )}
      {!calendar.slots.length && <p className="panel p-4 text-sm text-muted-foreground">{t.noTimetable}</p>}
      {loading && <Loader2 className="size-5 animate-spin" aria-label={t.loading} />}
      {days.map(d => {
        const rows = rowsOf(d);
        const holiday = calendar.holidays.find(h => h.startsOn <= d && d <= h.endsOn);
        return (
          <section key={d} aria-labelledby={`day-${d}`} className="panel space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`day-${d}`} className="font-bold">
                {dayName(d)}، {dateLabel(d)}
                {holiday && <span className="ms-2 text-sm font-normal text-muted-foreground">({holiday.name})</span>}
              </h2>
              {sections.length > 0 && (
                <button className="btn-secondary gap-1" onClick={() => addRow(d)}>
                  <Plus className="size-4" />
                  {t.other}
                </button>
              )}
            </div>
            {!rows.length ? (
              <p className="text-sm text-muted-foreground">{t.noLessons}</p>
            ) : (
              <div tabIndex={0} role="region" aria-label={`${t.title} · ${dayName(d)}`} className="md:overflow-x-auto">
                <table className="plan-table w-full border-collapse text-sm md:min-w-[1400px]">
                  <thead>
                    <tr className="bg-muted text-xs">
                      {[t.period, t.section, t.subject, t.lesson, ...planFields.map(f => t.fields[f]), t.actions].map(
                        h => (
                          <th key={h} scope="col" className="border border-border p-2 text-start font-semibold">
                            {h}
                          </th>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <PlanRow
                        key={r.key}
                        row={r}
                        label={`${dayName(d)}${r.draft.period ? ` · ${t.period} ${r.draft.period}` : ''}`}
                        sections={sections.map(s => ({id: s.id, name: sectionName(s.id)}))}
                        subjects={subjects}
                        sectionName={sectionName}
                        subjectName={subjectName}
                        onSave={async draft => {
                          const saved = await save(draft);
                          // A row added by the teacher now stands for its saved plan.
                          if (r.key.startsWith('new:'))
                            setExtra(list => list.map(x => (x.key === r.key ? {...x, draft: saved} : x)));
                          return saved;
                        }}
                        onRemove={draft => void remove(draft, r.key)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      {/* The printed book: the official heading and one day per landscape page. */}
      <div className="hidden">
        <div ref={book} className="text-black">
          {printed.map((d, i) => (
            <div key={d} style={i ? {breakBefore: 'page'} : undefined}>
              <OfficialHeader
                profile={profile}
                school={academic.workspace.schoolName}
                title={[t.printTitle, `${dayName(d)} ${dateLabel(d)}`]}
                left={[teacher && `${t.teacher}: ${teacher}`, year ? `${t.year}: ${year.name}` : '']}
              />
              <table className="w-full border-collapse text-[8.5pt]" style={{tableLayout: 'fixed'}}>
                <thead>
                  <tr>
                    {[t.period, t.section, t.subject, t.lesson, ...planFields.map(f => t.fields[f])].map((h, j) => (
                      <th
                        key={h}
                        className="border border-black bg-neutral-100 p-1 text-start"
                        style={{width: j === 0 ? '4%' : j > 3 && wide.includes(planFields[j - 4]) ? '11%' : '8%'}}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plans
                    .filter(p => p.day === d)
                    .sort((a, b) => (a.period ?? 99) - (b.period ?? 99))
                    .map(p => (
                      <tr key={p.id} className="align-top" style={{breakInside: 'avoid'}}>
                        <td className="border border-black p-1 text-center">{p.period ?? ''}</td>
                        <td className="border border-black p-1">{sectionName(p.sectionId)}</td>
                        <td className="border border-black p-1">{subjectName(p.subjectId)}</td>
                        <td className="border border-black p-1 font-semibold">{p.title}</td>
                        {planFields.map(f => (
                          <td key={f} className="whitespace-pre-line border border-black p-1">
                            {p[f]}
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="mt-6 flex justify-between text-[10pt]">
                <p>{t.teacherSign}</p>
                <p>{t.principalSign}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// One lesson of the day. It keeps its own draft and saves when focus leaves the row with changes in it.
function PlanRow({
  row,
  label,
  sections,
  subjects,
  sectionName,
  subjectName,
  onSave,
  onRemove,
}: {
  row: Row;
  label: string;
  sections: {id: string; name: string}[];
  subjects: {id: string; name: string}[];
  sectionName: (id: string) => string;
  subjectName: (id: string | null) => string;
  onSave: (d: Draft) => Promise<LessonPlan>;
  onRemove: (d: Draft) => void;
}) {
  const [draft, setDraft] = useState(row.draft),
    [dirty, setDirty] = useState(false),
    [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle'),
    [message, setMessage] = useState('');
  const set = (patch: Partial<Draft>) => {
    setDraft(d => ({...d, ...patch}));
    setDirty(true);
    setState('idle');
  };
  async function commit() {
    if (!dirty || state === 'saving') return;
    if (!draft.title.trim()) {
      if (!filled(draft)) return;
      setState('error');
      return setMessage(t.errors.TITLE);
    }
    setState('saving');
    try {
      const saved = await onSave(draft);
      setDraft(d => ({...d, id: saved.id, version: saved.version}));
      setDirty(false);
      setState('saved');
      setMessage('');
    } catch (e) {
      setState('error');
      setMessage((t.errors as Record<string, string>)[e instanceof Error ? e.message : ''] ?? t.errors.default);
    }
  }
  const cell = 'border border-border p-1 align-top';
  const area =
    'w-full resize-y rounded-md bg-transparent p-1.5 leading-6 outline-none focus:bg-primary/5 focus:ring-2 focus:ring-primary/40';
  return (
    <tr
      className={draft.id ? '' : 'bg-muted/30'}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commit();
      }}
    >
      <td data-label={t.period} className={`${cell} plan-period w-12 text-center font-bold`}>{draft.period ?? '·'}</td>
      <td data-label={t.section} className={`${cell} w-36`}>
        {row.fixed ? (
          sectionName(draft.sectionId)
        ) : (
          <select
            className="control control-sm text-sm"
            aria-label={`${t.section} · ${label}`}
            value={draft.sectionId}
            onChange={e => set({sectionId: e.target.value})}
          >
            {sections.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </td>
      <td data-label={t.subject} className={`${cell} w-32`}>
        {row.fixed && row.draft.subjectId ? (
          subjectName(draft.subjectId)
        ) : (
          <select
            className="control control-sm text-sm"
            aria-label={`${t.subject} · ${label}`}
            value={draft.subjectId ?? ''}
            onChange={e => set({subjectId: e.target.value || null})}
          >
            <option value="">—</option>
            {subjects.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </td>
      <td data-label={t.lesson} className={`${cell} w-40`}>
        <textarea
          rows={2}
          className={`${area} font-semibold`}
          maxLength={200}
          aria-label={`${t.lesson} · ${label}`}
          placeholder={t.lessonHint}
          value={draft.title}
          onChange={e => set({title: e.target.value})}
        />
        <p
          className={`min-h-4 text-[11px] ${state === 'error' ? 'text-danger' : 'text-muted-foreground'}`}
          role={state === 'error' ? 'alert' : 'status'}
        >
          {state === 'saving' ? t.saving : state === 'saved' ? t.saved : state === 'error' ? message : ''}
          {state === 'saved' && <Check className="ms-1 inline size-3" aria-hidden />}
        </p>
      </td>
      {planFields.map(f => (
        <td key={f} data-label={t.fields[f]} className={`${cell} ${wide.includes(f) ? 'w-56' : 'w-40'}`}>
          <textarea
            rows={3}
            className={area}
            maxLength={maxOf(f)}
            aria-label={`${t.fields[f]} · ${label}`}
            value={draft[f]}
            onChange={e => set({[f]: e.target.value} as Partial<Draft>)}
          />
        </td>
      ))}
      <td className={`${cell} plan-actions w-10 text-center`}>
        {(draft.id || !row.fixed) && (
          <button className="icon-button" aria-label={`${t.remove} · ${label}`} onClick={() => onRemove(draft)}>
            <Trash2 className="size-4" />
          </button>
        )}
      </td>
    </tr>
  );
}
