'use client';
import {dayText} from '@/lib/digits';
import {useMemo, useRef, useState} from 'react';
import {CalendarDays, Loader2, Plus, Printer, Trash2, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  periodsOn,
  weekdayNames,
  type CalendarCommandBody,
  type CalendarSnapshot,
  type Holiday,
  type Slot,
} from '@/domain/calendar';
import type {AcademicSnapshot} from '@/domain/academic';
import {defaultSchoolProfile, type SchoolProfile} from '@/domain/school-authority';
import {OfficialHeader} from './official-header';
import {printElement} from '@/lib/print';
import {DateInput} from './date-input';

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
// The periods as the school names them: «الأولى», «الثانية»…
const periodNames = [
  'الأولى',
  'الثانية',
  'الثالثة',
  'الرابعة',
  'الخامسة',
  'السادسة',
  'السابعة',
  'الثامنة',
  'التاسعة',
  'العاشرة',
  'الحادية عشرة',
  'الثانية عشرة',
];
const periodName = (p: number) => periodNames[p - 1] ?? String(p);
const errorText = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
// «جدول الحصص»: the teacher's week (day × period → section and subject), the school's working days and periods, and
// its holidays. Everything here is on every plan.
export function TimetableManager({
  workspaceId,
  initial,
  academic,
  profile = defaultSchoolProfile,
  teacher = '',
  demo = false,
}: {
  workspaceId: string;
  initial: CalendarSnapshot;
  academic: AcademicSnapshot;
  profile?: SchoolProfile;
  teacher?: string;
  demo?: boolean;
}) {
  const [cal, setCal] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [draft, setDraft] = useState<Draft | null>(null),
    [days, setDays] = useState<number[]>(initial.weekdays),
    [periods, setPeriods] = useState(initial.periods),
    // Lessons on each weekday (Sunday … Saturday), once migration 0058 lets the school save them.
    [counts, setCounts] = useState(() => weekdayNames.map((_, i) => periodsOn(initial, i))),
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
  const perDay = cal.dayPeriods !== undefined;
  const dayCount = (d: number) => periodsOn(cal, d);
  const periodList = Array.from({length: Math.max(1, ...shownDays.map(dayCount))}, (_, i) => i + 1);
  const load = cal.slots.filter(x => shownDays.includes(x.weekday) && x.period <= dayCount(x.weekday)).length;
  // A period's time is the one written on its lessons (the school bell is the same every day).
  const timeOf = (p: number) => {
    const x = cal.slots.find(v => v.period === p && v.startsAt);
    return x ? `${x.startsAt}${x.endsAt ? `–${x.endsAt}` : ''}` : '';
  };
  const sheet = useRef<HTMLDivElement>(null);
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
        <button
          className="btn-secondary gap-2"
          disabled={!cal.slots.length}
          onClick={() =>
            sheet.current &&
            void printElement(sheet.current, {pageCss: '@page { size: A4 landscape; margin: 0; }', padded: true})
          }
        >
          <Printer className="size-4" />
          {t.print}
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/8 p-3 text-sm text-danger"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-success/30 bg-success/8 p-3 text-sm text-success"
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
          <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-24 border border-border bg-muted p-2 text-xs">
                  {t.dayColumn}
                </th>
                {periodList.map(p => (
                  <th key={p} scope="col" className="border border-border bg-muted p-2">
                    <span className="block">{periodName(p)}</span>
                    {timeOf(p) && (
                      <span className="block text-[11px] font-normal text-muted-foreground" dir="ltr">
                        {timeOf(p)}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownDays.map(d => (
                <tr key={d}>
                  <th scope="row" className="border border-border bg-muted/50 p-2 text-center">
                    {weekdayNames[d]}
                  </th>
                  {dayCount(d) === 0 && (
                    <td
                      colSpan={periodList.length}
                      className="border border-border bg-muted/40 p-3 text-center text-sm text-muted-foreground"
                    >
                      {t.noLessonsDay}
                    </td>
                  )}
                  {periodList.map(p => {
                    const s = slotAt(d, p);
                    if (dayCount(d) === 0) return null;
                    if (p > dayCount(d))
                      return <td key={p} aria-hidden="true" className="border border-border bg-muted/40" />;
                    return (
                      <td key={p} className="border border-border p-0">
                        <button
                          className={`flex min-h-16 w-full flex-col items-center justify-center gap-0.5 p-2 text-center hover:bg-primary/6 disabled:opacity-60 ${s ? 'bg-primary/8' : ''}`}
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
        <p className="border-t border-border p-4 text-sm">
          {t.load(load)}
        </p>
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
            <div className={perDay ? 'space-y-2' : 'flex flex-wrap gap-2'}>
              {weekdayNames.map((n, i) => (
                <div
                  key={n}
                  className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm ${days.includes(i) ? 'border-primary bg-primary/8' : 'border-dashed border-border text-muted-foreground'}`}
                >
                  <label className={`flex cursor-pointer items-center gap-2 ${perDay ? 'min-w-24' : ''}`}>
                    <input
                      type="checkbox"
                      checked={days.includes(i)}
                      onChange={e => setDays(e.target.checked ? [...days, i] : days.filter(x => x !== i))}
                    />
                    {n}
                  </label>
                  {!days.includes(i) ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                      {t.dayOff}
                    </span>
                  ) : (
                    perDay && (
                      <label className="ms-auto flex items-center gap-2">
                        <input
                          className="control control-sm w-20! text-center"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={12}
                          aria-label={`${t.periods} · ${n}`}
                          value={counts[i]}
                          onChange={e => setCounts(c => c.map((v, k) => (k === i ? Number(e.target.value) : v)))}
                        />
                        <span className="text-xs text-muted-foreground">{t.lessonsUnit}</span>
                      </label>
                    )
                  )}
                </div>
              ))}
            </div>
            {perDay && <p className="mt-2 text-xs text-muted-foreground">{t.perDayHint}</p>}
          </fieldset>
          {!perDay && (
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
          )}
          <button
            className="btn-primary"
            disabled={
              busy ||
              !days.length ||
              (perDay ? counts.some(v => !Number.isInteger(v) || v < 0 || v > 12) : periods < 1 || periods > 12)
            }
            onClick={() => {
              const weekdays = [...days].sort();
              // A day cannot be shortened below a lesson already written in the timetable.
              if (perDay && cal.slots.some(x => weekdays.includes(x.weekday) && x.period > counts[x.weekday]))
                return setError(t.errors.PERIOD_HAS_LESSONS);
              const top = perDay ? Math.max(1, ...counts) : periods;
              void send(
                {
                  action: 'days.save',
                  weekdays,
                  periods: top,
                  ...(perDay ? {dayPeriods: counts} : {}),
                  baseVersion: cal.version,
                },
                t.saved,
                c => ({...c, weekdays, periods: top, ...(perDay ? {dayPeriods: counts} : {}), version: c.version + 1})
              );
            }}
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
                    <span className="text-muted-foreground">
                      {dayText(h.startsOn)}
                      {h.endsOn !== h.startsOn ? ` ${ar.until} ${dayText(h.endsOn)}` : ''}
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
              <DateInput
                className="control"
                value={holiday.startsOn}
                onChange={e => setHoliday({...holiday, startsOn: e.target.value})}
              />
            </label>
            <label className="field">
              <span>{t.to}</span>
              <DateInput
                className="control"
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
      {/* The printed timetable: the official heading, then the week as the school prints it. */}
      <div className="hidden">
        <div ref={sheet} className="text-black">
          <OfficialHeader
            profile={profile}
            school={academic.workspace.schoolName}
            title={[t.printTitle, year ? `${t.year}: ${year.name}` : '']}
            left={[teacher && `${t.teacher}: ${teacher}`]}
          />
          <table className="w-full border-collapse text-[10pt]" style={{tableLayout: 'fixed'}}>
            <thead>
              <tr>
                <th className="w-[12%] border border-black bg-neutral-100 p-1.5">{t.dayColumn}</th>
                {periodList.map(p => (
                  <th key={p} className="border border-black bg-neutral-100 p-1.5">
                    {periodName(p)}
                    {timeOf(p) && (
                      <span className="block text-[8pt] font-normal" dir="ltr">
                        {timeOf(p)}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownDays.map(d => (
                <tr key={d}>
                  <th className="border border-black p-1.5">{weekdayNames[d]}</th>
                  {periodList.map(p => {
                    const x = slotAt(d, p);
                    return (
                      <td
                        key={p}
                        className="h-14 border border-black p-1.5 text-center"
                        style={p > dayCount(d) ? {background: '#eee'} : undefined}
                      >
                        {x && (
                          <>
                            <span className="block font-semibold">{sectionName(x.sectionId)}</span>
                            <span className="block text-[9pt]">{subjectName(x.subjectId)}</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 flex justify-between text-[10pt]">
            <p>{t.load(load)}</p>
            <p>{t.principalSign}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
