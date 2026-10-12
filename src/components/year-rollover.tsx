'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft, CalendarPlus, CircleCheck, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {GradeSnapshot} from '@/domain/grades';
import {
  applyDemoRollover,
  rolloverCommandSchema,
  rolloverPlan,
  rolloverStudents,
  type RolloverResult,
} from '@/domain/rollover';

const t = ar.rollover;
function errorText(code: string) {
  return (t.errors as Record<string, string>)[code] ?? t.errors.default;
}
// One button to start the new school year (see domain/rollover.ts for what happens).
export function YearRollover({initial, demo = false}: {initial: GradeSnapshot; demo?: boolean}) {
  const [state, setState] = useState(initial),
    plan = useMemo(() => rolloverPlan(state), [state]),
    [targets, setTargets] = useState<Record<string, string | null>>({}),
    [name, setName] = useState(plan?.next.name ?? ''),
    [startsOn, setStartsOn] = useState(plan?.next.startsOn ?? ''),
    [endsOn, setEndsOn] = useState(plan?.next.endsOn ?? ''),
    [confirming, setConfirming] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState<RolloverResult | null>(null),
    operation = useRef(crypto.randomUUID());
  const ws = state.roster.academic.workspace;
  const href = (path: string) => `${demo ? '/demo' : ''}/${path}${demo ? '' : `?workspace=${ws.id}`}`;
  if (done)
    return (
      <section className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-emerald-500/30 bg-card p-6 text-center">
        <CircleCheck className="mx-auto size-12 text-emerald-600" />
        <h1 className="text-2xl font-bold">{t.doneTitle(name)}</h1>
        <p className="text-sm leading-7 text-muted-foreground">{t.doneText}</p>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          {(
            [
              [t.promoted, done.promoted],
              [t.repeated, done.repeated],
              [t.leaving, done.left],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="rounded-xl bg-muted p-3">
              <dd className="text-2xl font-bold">{n}</dd>
              <dt className="text-xs text-muted-foreground">{label}</dt>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap justify-center gap-2">
          <Link className="btn-primary" href={demo ? '/demo' : `/dashboard?workspace=${ws.id}`}>
            {t.toDashboard}
          </Link>
          <Link className="btn-secondary" href={href('students')}>
            {t.toStudents}
          </Link>
        </div>
      </section>
    );
  if (!plan)
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p className="mt-3 text-sm leading-7">{t.noOpenYear}</p>
      </section>
    );
  const students = rolloverStudents(plan, targets);
  const count = (d: string) => students.filter(s => s.decision === d).length;
  async function start() {
    setBusy(true);
    setError('');
    const cmd = rolloverCommandSchema.safeParse({
      workspaceId: ws.id,
      workspaceVersion: ws.version,
      operationId: operation.current,
      sourceYearId: plan!.year.id,
      name: name.trim(),
      startsOn,
      endsOn,
      confirmed: true,
      students,
    });
    if (!cmd.success) {
      setError(t.errors.INVALID_INPUT);
      setBusy(false);
      return;
    }
    try {
      if (demo) {
        const next = applyDemoRollover(state, cmd.data);
        setState(next.state);
        setDone(next.result);
      } else {
        const r = await fetch('/api/rollover', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(cmd.data),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code);
        setDone(body.result);
      }
      setConfirming(false);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      // A refused request can be retried as a new operation.
      if (code !== 'OPERATION_CONFLICT') operation.current = crypto.randomUUID();
      setError(errorText(code));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <CalendarPlus className="size-7 text-primary" />
          {t.title}
        </h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{t.intro(plan.year.name)}</p>
      </div>
      <ul className="grid gap-3 text-sm sm:grid-cols-3">
        {t.steps.map((step, i) => (
          <li key={step} className="rounded-2xl border border-border bg-card p-4 leading-7">
            <b className="mb-1 block text-primary">{i + 1}</b>
            {step}
          </li>
        ))}
      </ul>
      {error && !confirming && (
        <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="rollover-year">
        <h2 id="rollover-year" className="font-bold">
          {t.newYear}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="field">
            <span>{t.yearName}</span>
            <input className="control" dir="ltr" value={name} maxLength={100} onChange={e => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>{t.startsOn}</span>
            <input className="control" type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)} />
          </label>
          <label className="field">
            <span>{t.endsOn}</span>
            <input className="control" type="date" value={endsOn} onChange={e => setEndsOn(e.target.value)} />
          </label>
        </div>
      </section>
      <section className="rounded-2xl border border-border bg-card" aria-labelledby="rollover-classes">
        <h2 id="rollover-classes" className="p-5 pb-0 font-bold">
          {t.classesTitle}
        </h2>
        <p className="px-5 pt-1 text-xs leading-6 text-muted-foreground">{t.classesHint}</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="px-4 py-3" scope="col">
                  {t.cls}
                </th>
                <th className="px-4 py-3" scope="col">
                  {t.passingGoTo}
                </th>
                <th className="px-4 py-3" scope="col">
                  {t.failingStay}
                </th>
              </tr>
            </thead>
            <tbody>
              {plan.classes.map(c => {
                const target = c.classId in targets ? targets[c.classId] : c.target;
                return (
                  <tr key={c.classId} className="border-t border-border">
                    <th scope="row" className="px-4 py-3 font-bold">
                      {c.name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {t.studentsCount(c.passing.length + c.failing.length)}
                      </span>
                    </th>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap">{t.passingCount(c.passing.length)}</span>
                        <ArrowLeft className="size-4 text-muted-foreground" />
                        <select
                          className="control min-w-40 flex-1"
                          aria-label={t.destinationFor(c.name)}
                          value={target ?? ''}
                          disabled={!c.passing.length}
                          onChange={e => setTargets(s => ({...s, [c.classId]: e.target.value || null}))}
                        >
                          <option value="">{t.leave}</option>
                          {c.options.map(o => (
                            <option key={o.id} value={o.id}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {c.failing.length ? t.failingCount(c.failing.length) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5">
        <p className="text-sm leading-7">{t.summary(count('promote'), count('repeat'), count('leave'))}</p>
        <button
          className="btn-primary gap-2"
          disabled={busy}
          onClick={() => {
            setError('');
            setConfirming(true);
          }}
        >
          <CalendarPlus className="size-4" />
          {t.start}
        </button>
      </section>
      {confirming && (
        <ConfirmDialog
          title={t.confirmTitle(name)}
          text={t.confirmText(plan.year.name)}
          busy={busy}
          error={error}
          onCancel={() => setConfirming(false)}
          onConfirm={start}
        />
      )}
    </div>
  );
}
function ConfirmDialog(props: {
  title: string;
  text: string;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={props.title}
      onCancel={e => {
        e.preventDefault();
        if (!props.busy) props.onCancel();
      }}
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/50"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-bold">{props.title}</h2>
        <button className="icon-button" aria-label={ar.cancel} disabled={props.busy} onClick={props.onCancel}>
          <X className="size-4" />
        </button>
      </div>
      <p className="mt-3 text-sm leading-7 text-muted-foreground">{props.text}</p>
      {props.error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {props.error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <button className="btn-primary" disabled={props.busy} onClick={props.onConfirm}>
          {props.busy ? t.working : t.confirm}
        </button>
        <button className="btn-secondary" disabled={props.busy} onClick={props.onCancel}>
          {ar.cancel}
        </button>
      </div>
    </dialog>
  );
}
