'use client';
import {useMemo, useState} from 'react';
import {CalendarDays, Loader2, Plus, Trash2, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  weekdayNames,
  type CalendarCommandBody,
  type CalendarSnapshot,
  type Holiday,
  type Slot,
} from '@/domain/calendar';
import type {AcademicSnapshot} from '@/domain/academic';

const t = ar.timetable;
type Draft = {
  weekday: number;
  period: number;
  sectionId: string;
  subjectId: string;
  startsAt: string;
  endsAt: string;
  note: string;
};
const errorText = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
// «جدول الحصص»: the teacher's week (day × period → section and subject), the school's working days and periods, and
// its holidays. Everything here is on every plan.
export function TimetableManager({
  workspaceId,
  initial,
  academic,
  demo = false,
}: {
  workspaceId: string;
  initial: CalendarSnapshot;
  academic: AcademicSnapshot;
  demo?: boolean;
}) {
  const [cal, setCal] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [draft, setDraft] = useState<Draft | null>(null),
    [days, setDays] = useState<number[]>(initial.weekdays),
    [periods, setPeriods] = useState(initial.periods),
    [holiday, setHoliday] = useState({name: '', startsOn: '', endsOn: ''});
  const year = academic.years.find(y => y.isCurrent) ?? academic.years[0];
  const sections = useMemo(
    () =>
      academic.sections
        .filter(
          s => !s.archived && academic.classes.some(c => c.id === s.classId && c.yearId === year?.id && !c.archived)
        )
        .map(s => {
          const c = academic.classes.find(k => k.id === s.classId)!;
          const single = academic.sections.filter(x => x.classId === c.id && !x.archived).length < 2;
          return {id: s.id, label: single ? c.name : `${c.name} · ${s.name}`, order: c.sortOrder * 100 + s.sortOrder};
        })
        .sort((a, b) => a.order - b.order),
    [academic, year?.id]
  );
  const subjects = academic.subjects.filter(s => !s.archived);
  const sectionName = (id: string) => sections.find(s => s.id === id)?.label ?? t.archivedSection;
  const subjectName = (id: string | null) => (id ? (subjects.find(s => s.id === id)?.name ?? '') : '');
  const slotAt = (weekday: number, period: number) => cal.slots.find(s => s.weekday === weekday && s.period === period);
  async function send(cmd: CalendarCommandBody, done: string, local: (c: CalendarSnapshot) => CalendarSnapshot) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (demo) setCal(local);
      else {
        const r = await fetch('/api/calendar', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({...cmd, workspaceId, operationId: crypto.randomUUID()}),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code ?? '');
        setCal(body);
      }
      setNotice(done);
      return true;
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : ''));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const open = (weekday: number, period: number) => {
    const s = slotAt(weekday, period);
    setDraft({
      weekday,
      period,
      sectionId: s?.sectionId ?? sections[0]?.id ?? '',
      subjectId: s?.subjectId ?? '',
      startsAt: s?.startsAt ?? '',
      endsAt: s?.endsAt ?? '',
      note: s?.note ?? '',
    });
  };
  async function saveSlot() {
    if (!draft) return;
    if (!draft.sectionId) return setError(t.errors.INVALID_PLACEMENT);
    if (draft.startsAt && draft.endsAt && draft.endsAt <= draft.startsAt) return setError(t.errors.TIME);
    const d = draft;
    const ok = await send(
      {
        action: 'slot.save',
        weekday: d.weekday,
        period: d.period,
        sectionId: d.sectionId,
        subjectId: d.subjectId || null,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        note: d.note,
      },
      t.saved,
      c => {
        const old = c.slots.find(s => s.weekday === d.weekday && s.period === d.period);
        const slot: Slot = {
          id: old?.id ?? crypto.randomUUID(),
          weekday: d.weekday,
          period: d.period,
          sectionId: d.sectionId,
          subjectId: d.subjectId || null,
          startsAt: d.startsAt || null,
          endsAt: d.endsAt || null,
          note: d.note.trim(),
          version: (old?.version ?? 0) + 1,
        };
        return {...c, slots: [...c.slots.filter(s => s !== old), slot]};
      }
    );
    if (ok) setDraft(null);
  }
  async function deleteSlot() {
    if (!draft) return;
    const d = draft;
    const ok = await send({action: 'slot.delete', weekday: d.weekday, period: d.period}, t.removed, c => ({
      ...c,
      slots: c.slots.filter(s => !(s.weekday === d.weekday && s.period === d.period)),
    }));
    if (ok) setDraft(null);
  }
  const shownDays = [...cal.weekdays].sort((a, b) => a - b);
  return (
    <div className="space-y-6">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div className="page-head">
        <div>
          <h1 className="flex items-center gap-2">
            <CalendarDays className="size-7 text-primary" />
            {t.title}
          </h1>
          <p>{t.hint}</p>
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
      <section aria-labelledby="week-title" className="panel overflow-hidden">
        <h2 id="week-title" className="border-b border-border p-4 text-lg font-bold">
          {t.week}
        </h2>
        {!sections.length && <p className="p-4 text-sm text-muted-foreground">{t.noSections}</p>}
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.week}>
          <table className="w-full min-w-[560px] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-16 border border-border bg-muted p-2 text-xs">
                  {t.period}
                </th>
                {shownDays.map(d => (
                  <th key={d} scope="col" className="border border-border bg-muted p-2">
                    {weekdayNames[d]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({length: cal.periods}, (_, i) => i + 1).map(p => (
                <tr key={p}>
                  <th scope="row" className="border border-border bg-muted/50 p-2 text-center">
                    {p}
                  </th>
                  {shownDays.map(d => {
                    const s = slotAt(d, p);
                    return (
                      <td key={d} className="border border-border p-0">
                        <button
                          className={`flex min-h-16 w-full flex-col items-start justify-center gap-0.5 p-2 text-start hover:bg-primary/6 disabled:opacity-60 ${s ? 'bg-primary/8' : ''}`}
                          disabled={busy || !sections.length}
                          aria-label={`${weekdayNames[d]} · ${t.period} ${p}: ${s ? `${sectionName(s.sectionId)} ${subjectName(s.subjectId)}` : t.empty}`}
                          onClick={() => open(d, p)}
                        >
                          {s ? (
                            <>
                              <span className="font-semibold">{sectionName(s.sectionId)}</span>
                              {s.subjectId && (
                                <span className="text-xs text-muted-foreground">{subjectName(s.subjectId)}</span>
                              )}
                              {s.startsAt && (
                                <span className="text-[11px] text-muted-foreground" dir="ltr">
                                  {s.startsAt}
                                  {s.endsAt ? `–${s.endsAt}` : ''}
                                </span>
                              )}
                            </>
                          ) : (
                            <Plus className="size-4 text-muted-foreground" aria-hidden />
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {draft && (
        <section aria-labelledby="slot-title" className="panel space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="slot-title" className="text-lg font-bold">
              {weekdayNames[draft.weekday]} · {t.period} {draft.period}
            </h2>
            <button className="icon-button" aria-label={ar.close} onClick={() => setDraft(null)}>
              <X className="size-4" />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field">
              <span>{t.section}</span>
              <select
                className="control"
                value={draft.sectionId}
                onChange={e => setDraft({...draft, sectionId: e.target.value})}
              >
                {sections.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.subject}</span>
              <select
                className="control"
                value={draft.subjectId}
                onChange={e => setDraft({...draft, subjectId: e.target.value})}
              >
                <option value="">{t.noSubject}</option>
                {subjects.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.from}</span>
              <input
                className="control"
                type="time"
                dir="ltr"
                value={draft.startsAt}
                onChange={e => setDraft({...draft, startsAt: e.target.value})}
              />
            </label>
            <label className="field">
              <span>{t.to}</span>
              <input
                className="control"
                type="time"
                dir="ltr"
                value={draft.endsAt}
                onChange={e => setDraft({...draft, endsAt: e.target.value})}
              />
            </label>
            <label className="field sm:col-span-2">
              <span>{t.note}</span>
              <input
                className="control"
                maxLength={100}
                value={draft.note}
                onChange={e => setDraft({...draft, note: e.target.value})}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary gap-2" disabled={busy} onClick={saveSlot}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t.save}
            </button>
            {slotAt(draft.weekday, draft.period) && (
              <button className="btn-secondary gap-2" disabled={busy} onClick={deleteSlot}>
                <Trash2 className="size-4" />
                {t.remove}
              </button>
            )}
          </div>
        </section>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="days-title" className="panel space-y-4 p-5">
          <h2 id="days-title" className="text-lg font-bold">
            {t.days}
          </h2>
          <fieldset>
            <legend className="mb-2 text-sm text-muted-foreground">{t.daysHint}</legend>
            <div className="flex flex-wrap gap-2">
              {weekdayNames.map((n, i) => (
                <label
                  key={n}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${days.includes(i) ? 'border-primary bg-primary/8' : 'border-border'}`}
                >
                  <input
                    type="checkbox"
                    checked={days.includes(i)}
                    onChange={e => setDays(e.target.checked ? [...days, i] : days.filter(x => x !== i))}
                  />
                  {n}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field max-w-48">
            <span>{t.periods}</span>
            <input
              className="control"
              type="number"
              min={1}
              max={12}
              value={periods}
              onChange={e => setPeriods(Number(e.target.value))}
            />
          </label>
          <button
            className="btn-primary"
            disabled={busy || !days.length || periods < 1 || periods > 12}
            onClick={() =>
              send(
                {action: 'days.save', weekdays: [...days].sort(), periods, baseVersion: cal.version},
                t.saved,
                c => ({
                  ...c,
                  weekdays: [...days].sort(),
                  periods,
                  version: c.version + 1,
                })
              )
            }
          >
            {t.save}
          </button>
        </section>
        <section aria-labelledby="holidays-title" className="panel space-y-4 p-5">
          <h2 id="holidays-title" className="text-lg font-bold">
            {t.holidays}
          </h2>
          <p className="text-sm text-muted-foreground">{t.holidaysHint}</p>
          {cal.holidays.length ? (
            <ul className="space-y-2">
              {cal.holidays.map((h: Holiday) => (
                <li key={h.id} className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <b>{h.name}</b>{' '}
                    <span className="text-muted-foreground" dir="ltr">
                      {h.startsOn}
                      {h.endsOn !== h.startsOn ? ` → ${h.endsOn}` : ''}
                    </span>
                  </span>
                  <button
                    className="icon-button"
                    aria-label={`${t.remove}: ${h.name}`}
                    disabled={busy}
                    onClick={() =>
                      send({action: 'holiday.delete', id: h.id}, t.removed, c => ({
                        ...c,
                        holidays: c.holidays.filter(x => x.id !== h.id),
                      }))
                    }
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">{t.noHolidays}</p>
          )}
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={async e => {
              e.preventDefault();
              const h = {...holiday, name: holiday.name.trim(), endsOn: holiday.endsOn || holiday.startsOn};
              if (!h.name || !h.startsOn) return setError(t.errors.INVALID_INPUT);
              if (h.endsOn < h.startsOn) return setError(t.errors.DATES);
              const ok = await send({action: 'holiday.create', ...h}, t.saved, c => ({
                ...c,
                holidays: [...c.holidays, {id: crypto.randomUUID(), ...h}].sort((a, b) =>
                  a.startsOn.localeCompare(b.startsOn)
                ),
              }));
              if (ok) setHoliday({name: '', startsOn: '', endsOn: ''});
            }}
          >
            <label className="field sm:col-span-3">
              <span>{t.holidayName}</span>
              <input
                className="control"
                maxLength={100}
                value={holiday.name}
                onChange={e => setHoliday({...holiday, name: e.target.value})}
              />
            </label>
            <label className="field">
              <span>{t.from}</span>
              <input
                className="control"
                type="date"
                value={holiday.startsOn}
                onChange={e => setHoliday({...holiday, startsOn: e.target.value})}
              />
            </label>
            <label className="field">
              <span>{t.to}</span>
              <input
                className="control"
                type="date"
                value={holiday.endsOn}
                onChange={e => setHoliday({...holiday, endsOn: e.target.value})}
              />
            </label>
            <button className="btn-secondary self-end" disabled={busy}>
              {t.addHoliday}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
