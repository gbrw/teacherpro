'use client';
import {dayText} from '@/lib/digits';
import {StageGroups} from './class-options';
import {groupByStage, suggestedClasses} from '@/domain/school-stages';
import Link from 'next/link';
import {useRef, useEffect, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {academicCommandSchema, AcademicError, type AcademicCommand, type AcademicSnapshot} from '@/domain/academic';
import {ar} from '@/i18n/ar';
import dynamic from 'next/dynamic';
import {DateInput} from './date-input';
// The delete dialog opens from a button.
const DeleteDialog = dynamic(() => import('./delete-dialog').then(m => m.DeleteDialog));
type Draft = {
  action: AcademicCommand['action'];
  targetId?: string;
  baseVersion?: number;
  yearId?: string;
  classId?: string;
  name?: string;
  startsOn?: string;
  endsOn?: string;
  reason?: string;
  subjectIds?: string[];
};
const errors: Record<string, string> = {
  ATTENDANCE_YEAR_DATES: ar.attendanceYearDatesDependency,
  ENTITY_IN_USE: ar.entityInUse,
  VERSION_CONFLICT: ar.academicConflict,
  OPERATION_CONFLICT: ar.academicConflict,
  ENTITLEMENT_LIMIT: ar.academicQuota,
  SECTION_LIMIT: ar.sectionLimit,
  SUBJECT_IN_USE: ar.subjectInUse,
  DUPLICATE_NAME: ar.duplicateName,
  INVALID_INPUT: ar.academicInvalid,
  YEAR_CLOSED: ar.closedHint,
  RATE_LIMITED: ar.rateLimited,
  UNAUTHENTICATED: ar.sessionExpired,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  FORBIDDEN: ar.academicDenied,
  INVALID_TRANSITION: ar.academicDenied,
  ENTITY_ARCHIVED: ar.academicDenied,
  ARCHIVE_CURRENT_YEAR: ar.academicDenied,
  INVALID_SUBJECT: ar.academicInvalid,
};
const btn = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-40';
const dangerBtn =
  'min-h-11 rounded-lg border border-danger/40 px-3 text-sm text-danger hover:bg-danger/10 disabled:opacity-40';
type Deleting = {kind: 'year' | 'subject' | 'class' | 'section'; id: string; name: string};
// Demo: the same removal the server does, on the page's own data.
function removeLocally(state: AcademicSnapshot, d: Deleting): AcademicSnapshot {
  const years = d.kind === 'year' ? state.years.filter(y => y.id !== d.id) : state.years;
  const classes = state.classes
    .filter(c => !(d.kind === 'class' && c.id === d.id) && !(d.kind === 'year' && c.yearId === d.id))
    .map(c => (d.kind === 'subject' ? {...c, subjectIds: c.subjectIds.filter(x => x !== d.id)} : c));
  const sections = state.sections.filter(
    x => !(d.kind === 'section' && x.id === d.id) && classes.some(c => c.id === x.classId)
  );
  const subjects = d.kind === 'subject' ? state.subjects.filter(x => x.id !== d.id) : state.subjects;
  return {...state, years, classes, sections, subjects};
}
const field = 'control';
export function AcademicManager({
  initial,
  demo = false,
  studentCounts = {},
}: {
  initial: AcademicSnapshot;
  demo?: boolean;
  studentCounts?: Record<string, number>;
}) {
  const [state, setState] = useState(initial);
  const [yearId, setYearId] = useState(initial.years.find(y => y.isCurrent)?.id ?? initial.years[0]?.id ?? '');
  const [archived, setArchived] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{body: string; command: AcademicCommand} | null>(null);
  const params = useSearchParams();
  const tab = params.get('tab') === 'subjects' ? 'subjects' : params.get('tab') === 'classes' ? 'classes' : 'years';
  const [now] = useState(() => Date.now());
  const year = state.years.find(y => y.id === yearId);
  const canWrite =
    ['owner', 'admin'].includes(state.workspace.role) &&
    ['trialing', 'active'].includes(state.workspace.subscriptionStatus) &&
    Date.parse(state.workspace.subscriptionEndsAt) > now;
  const editable = canWrite && year?.status === 'open';
  const base = demo ? '/demo/academic' : '/academic';
  useEffect(() => {
    if (draft) {
      dialog.current?.showModal();
    } else {
      dialog.current?.close();
    }
  }, [draft]);
  function open(value: Draft) {
    setError('');
    setMessage('');
    retry.current = null;
    setDraft(value);
  }
  async function refresh() {
    setBusy(true);
    try {
      const response = await fetch(`/api/academic?workspace=${state.workspace.id}`, {cache: 'no-store'});
      const data = await response.json();
      if (!response.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
      setState(data.state);
      setConflict(false);
      setDraft(null);
      setError('');
      retry.current = null;
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  async function submit(value: Draft | Record<string, unknown>) {
    const parsed = academicCommandSchema.safeParse({
      ...value,
      operationId: crypto.randomUUID(),
      workspaceId: state.workspace.id,
      workspaceVersion: state.workspace.version,
    });
    if (!parsed.success) {
      setError(ar.academicInvalid);
      return;
    }
    const body = JSON.stringify({...parsed.data, operationId: undefined});
    const command = retry.current?.body === body ? retry.current.command : parsed.data;
    retry.current = {body, command};
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let next: AcademicSnapshot;
      if (demo) {
        if (
          (command.action === 'class.archive' || command.action === 'section.archive') &&
          (studentCounts[command.targetId] ?? 0) > 0
        )
          throw new AcademicError('ENTITY_IN_USE');
        const {applyDemoAcademic} = await import('@/demo/academic-reducer');
        next = applyDemoAcademic(state, command);
      } else {
        const response = await fetch('/api/academic', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(command),
        });
        const data = await response.json();
        if (!response.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
        next = data.state;
      }
      setState(next);
      setDraft(null);
      setConflict(false);
      setMessage(ar.academicSaved);
      retry.current = null;
    } catch (e) {
      const code = e instanceof AcademicError ? e.code : '';
      setError(errors[code] ?? ar.servicesUnavailable);
      if (code === 'VERSION_CONFLICT' || code === 'OPERATION_CONFLICT') setConflict(true);
      if (code) retry.current = null;
    } finally {
      setBusy(false);
    }
  }
  const target = (row: {id: string; version: number}) => ({targetId: row.id, baseVersion: row.version});
  const classes = state.classes
    .filter(c => c.yearId === yearId && (archived || !c.archived))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  function actions(
    row: {id: string; name: string; version: number; archived: boolean},
    kind: 'subject' | 'class' | 'section',
    allowed: boolean
  ) {
    return (
      <div className="flex flex-wrap gap-2">
        {row.archived ? (
          <button
            className={btn}
            disabled={!allowed || busy || conflict}
            onClick={() => open({action: `${kind}.restore`, ...target(row)})}
          >
            {ar.restore}
          </button>
        ) : (
          <>
            <button
              className={btn}
              disabled={!allowed || busy || conflict}
              onClick={() => open({action: `${kind}.update`, ...target(row), name: row.name})}
            >
              {ar.edit}
            </button>
            <button
              className={btn}
              disabled={!allowed || busy || conflict}
              onClick={() => open({action: `${kind}.archive`, ...target(row)})}
            >
              {ar.archive}
            </button>
          </>
        )}
        <button
          className={dangerBtn}
          disabled={!canWrite || busy || conflict}
          onClick={() => setDeleting({kind, id: row.id, name: row.name})}
        >
          {ar.deletePermanent}
        </button>
      </div>
    );
  }
  function move(
    row: {id: string; version: number},
    kind: 'class' | 'section',
    direction: 'up' | 'down',
    disabled: boolean
  ) {
    return (
      <button
        className={btn}
        disabled={disabled || busy || conflict}
        onClick={() => submit({action: `${kind}.move`, ...target(row), direction})}
      >
        {direction === 'up' ? ar.moveUp : ar.moveDown}
      </button>
    );
  }
  return (
    <div className="space-y-6">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div>
        <h1 className="text-2xl font-bold">{ar.organizing}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{ar.academicDescription}</p>
      </div>
      <nav className="flex flex-wrap gap-2" aria-label={ar.organizing}>
        {(['years', 'subjects', 'classes'] as const).map(t => (
          <Link
            key={t}
            href={`${base}?workspace=${state.workspace.id}&tab=${t}`}
            aria-current={t === tab ? 'page' : undefined}
            className={`${btn} flex items-center ${tab === t ? 'bg-primary/10 text-primary' : ''}`}
          >
            {ar[t]}
          </Link>
        ))}
      </nav>
      {!canWrite && <p className="rounded-xl bg-muted p-4 text-sm">{ar.readOnly}</p>}
      {message && (
        <p role="status" className="text-sm text-success">
          {message}
        </p>
      )}
      {error && !draft && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {conflict && !demo && (
        <button className={btn} disabled={busy} onClick={refresh}>
          {ar.refresh}
        </button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />
          {ar.showArchived}
        </label>
        {tab !== 'classes' && (
          <button
            className={`${btn} bg-primary text-primary-foreground`}
            disabled={!canWrite || busy || conflict}
            onClick={() =>
              open(
                tab === 'years'
                  ? {action: 'year.create', name: '', startsOn: '', endsOn: ''}
                  : {action: 'subject.create', name: ''}
              )
            }
          >
            {ar.add} {tab === 'years' ? ar.year : ar.subjects}
          </button>
        )}
      </div>
      {tab === 'years' && !state.years.some(y => archived || y.status !== 'archived') && (
        <p className="panel p-8 text-center text-muted-foreground">{ar.noAcademicRows}</p>
      )}
      {tab === 'subjects' && !state.subjects.some(s => archived || !s.archived) && (
        <p className="panel p-8 text-center text-muted-foreground">{ar.noAcademicRows}</p>
      )}
      {tab === 'classes' && (
        <div className="flex flex-wrap gap-3">
          {classes.map(c => (
            <Link
              key={c.id}
              className={btn}
              href={`${demo ? '/demo/students' : '/students'}?workspace=${state.workspace.id}&year=${yearId}&class=${c.id}`}
            >
              {c.name} · {ar.students}: {studentCounts[c.id] ?? 0}
            </Link>
          ))}
        </div>
      )}
      {tab === 'years' && (
        <div className="grid gap-4 md:grid-cols-2">
          {state.years
            .filter(y => archived || y.status !== 'archived')
            .map(y => (
              <article className="panel space-y-4 p-5" key={y.id}>
                <div className="flex justify-between gap-3">
                  <h2 className="font-bold" dir="ltr">
                    {y.name}
                  </h2>
                  <span className="text-xs">
                    {ar[y.status]} {y.isCurrent && `· ${ar.current}`}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {dayText(y.startsOn)} {ar.until} {dayText(y.endsOn)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {y.status !== 'archived' && (
                    <>
                      <button
                        className={btn}
                        disabled={!canWrite || busy || conflict || y.status !== 'open'}
                        onClick={() =>
                          open({
                            action: 'year.update',
                            ...target(y),
                            name: y.name,
                            startsOn: y.startsOn,
                            endsOn: y.endsOn,
                          })
                        }
                      >
                        {ar.edit}
                      </button>
                      <button
                        className={btn}
                        disabled={!canWrite || busy || conflict || y.isCurrent}
                        onClick={() => open({action: 'year.current', ...target(y)})}
                      >
                        {ar.makeCurrent}
                      </button>
                      <button
                        className={btn}
                        disabled={!canWrite || busy || conflict}
                        onClick={() =>
                          open({
                            action: y.status === 'open' ? 'year.close' : 'year.reopen',
                            ...target(y),
                            ...(y.status === 'closed' ? {reason: ''} : {}),
                          })
                        }
                      >
                        {y.status === 'open' ? ar.closeYear : ar.reopenYear}
                      </button>
                      <button
                        className={btn}
                        disabled={!canWrite || busy || conflict || y.status !== 'closed' || y.isCurrent}
                        onClick={() => open({action: 'year.archive', ...target(y), reason: ''})}
                      >
                        {ar.archive}
                      </button>
                      <button
                        className={dangerBtn}
                        disabled={!canWrite || busy || conflict || y.isCurrent}
                        title={y.isCurrent ? ar.deleteCurrentYearHint : undefined}
                        onClick={() => setDeleting({kind: 'year', id: y.id, name: y.name})}
                      >
                        {ar.deletePermanent}
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
        </div>
      )}
      {tab === 'subjects' && (
        <div className="space-y-3">
          {state.subjects
            .filter(s => archived || !s.archived)
            .map(s => (
              <article className="panel flex flex-wrap items-center justify-between gap-4 p-5" key={s.id}>
                <h2 className="font-bold">
                  {s.name} {s.archived && <span className="text-xs text-muted-foreground">· {ar.archived}</span>}
                </h2>
                {actions(s, 'subject', canWrite)}
              </article>
            ))}
        </div>
      )}
      {tab === 'classes' && (
        <>
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex-1 space-y-2 text-sm">
              {ar.year}
              <select aria-label={ar.year} className={field} value={yearId} onChange={e => setYearId(e.target.value)}>
                {state.years.map(y => (
                  <option key={y.id} value={y.id}>
                    {y.name} · {ar[y.status]}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={btn}
              disabled={!editable || busy || conflict}
              onClick={() => open({action: 'class.create', yearId, name: ''})}
            >
              {ar.add} {ar.classes}
            </button>
          </div>
          {year?.status !== 'open' && <p className="rounded-xl bg-muted p-4 text-sm">{ar.closedHint}</p>}
          {!classes.length && <p className="panel p-8 text-center text-muted-foreground">{ar.noAcademicRows}</p>}
          <div className="space-y-5">
            <StageGroups items={classes} nameOf={c => c.name}>
              {list =>
                list.map(c => {
                  const index = classes.indexOf(c);
                  const sections = state.sections
                    .filter(s => s.classId === c.id && (archived || !s.archived))
                    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
                  return (
                    <article key={c.id} className="panel space-y-5 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <h2 className="text-lg font-bold">
                          {c.name} {c.archived && <span className="text-xs">· {ar.archived}</span>}
                        </h2>
                        {actions(c, 'class', !!editable)}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {ar.subjects}:{' '}
                        {c.subjectIds.map(id => state.subjects.find(s => s.id === id)?.name).join('، ') ||
                          ar.noSubjects}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          className={btn}
                          disabled={!editable || c.archived || busy || conflict}
                          onClick={() => open({action: 'class.subjects', ...target(c), subjectIds: [...c.subjectIds]})}
                        >
                          {ar.assignSubjects}
                        </button>
                        <button
                          className={btn}
                          disabled={!editable || c.archived || busy || conflict}
                          onClick={() => open({action: 'section.create', classId: c.id, name: ''})}
                        >
                          {ar.add} {ar.sections}
                        </button>
                        {move(c, 'class', 'up', !editable || c.archived || index === 0)}
                        {move(c, 'class', 'down', !editable || c.archived || index === classes.length - 1)}
                      </div>
                      <div className="space-y-3 border-t border-border pt-4">
                        <h3 className="text-sm font-semibold">
                          {ar.sections} ({sections.filter(s => !s.archived).length})
                        </h3>
                        {sections.map((s, i) => (
                          <div
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 p-3"
                            key={s.id}
                          >
                            <span className="text-sm">
                              {s.name} · {ar.students}: {studentCounts[s.id] ?? 0}
                              {s.archived && ` · ${ar.archived}`}
                            </span>
                            <div className="flex flex-wrap gap-2">
                              <Link
                                className={`${btn} inline-flex items-center`}
                                href={`${demo ? '/demo/attendance' : '/attendance'}?workspace=${state.workspace.id}&year=${yearId}&class=${c.id}&section=${s.id}`}
                              >
                                {ar.attendance}
                              </Link>
                              <Link
                                className={`${btn} inline-flex items-center`}
                                href={`${demo ? '/demo/grades' : '/grades'}?workspace=${state.workspace.id}&year=${yearId}&class=${c.id}&section=${s.id}`}
                              >
                                {ar.grades}
                              </Link>
                              {actions(s, 'section', !!editable && !c.archived)}
                              {move(s, 'section', 'up', !editable || c.archived || s.archived || i === 0)}
                              {move(
                                s,
                                'section',
                                'down',
                                !editable || c.archived || s.archived || i === sections.length - 1
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })
              }
            </StageGroups>
          </div>
        </>
      )}
      {deleting && (
        <DeleteDialog
          workspaceId={state.workspace.id}
          kind={deleting.kind}
          targetId={deleting.id}
          name={deleting.name}
          demo={demo}
          demoCounts={
            deleting.kind === 'class'
              ? {
                  sections: state.sections.filter(x => x.classId === deleting.id).length,
                  enrollments: studentCounts[deleting.id] ?? 0,
                }
              : deleting.kind === 'section'
                ? {enrollments: studentCounts[deleting.id] ?? 0}
                : deleting.kind === 'year'
                  ? {classes: state.classes.filter(c => c.yearId === deleting.id).length}
                  : {}
          }
          onDeleted={async () => {
            if (demo) setState(st => removeLocally(st, deleting));
            else await refresh();
            setMessage(ar.deletedDone);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
      <dialog
        ref={dialog}
        onCancel={e => {
          if (busy) e.preventDefault();
          else setDraft(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
        aria-labelledby="academic-dialog-title"
      >
        {draft && (
          <form
            className="space-y-5"
            onSubmit={e => {
              e.preventDefault();
              submit(draft);
            }}
          >
            <h2 id="academic-dialog-title" className="text-lg font-bold">
              {draft.action.endsWith('create')
                ? ar.add
                : draft.action.endsWith('update')
                  ? ar.edit
                  : draft.action === 'class.subjects'
                    ? ar.assignSubjects
                    : ar.confirm}
            </h2>
            {draft.action === 'class.create' && (
              <ClassPicker
                existing={state.classes.filter(c => c.yearId === yearId).map(c => c.name)}
                value={draft.name ?? ''}
                onPick={name => setDraft({...draft, name})}
              />
            )}
            {'name' in draft && (
              <label className="block space-y-2 text-sm">
                {draft.action === 'class.create' ? ar.classNameOrType : ar.name}
                <input
                  autoFocus={draft.action !== 'class.create'}
                  required
                  maxLength={100}
                  className={field}
                  value={draft.name}
                  onChange={e => setDraft({...draft, name: e.target.value})}
                />
              </label>
            )}
            {'startsOn' in draft && (
              <>
                <label className="block space-y-2 text-sm">
                  {ar.startsOn}
                  <DateInput
                    required
                    className={field}
                    value={draft.startsOn}
                    onChange={e => setDraft({...draft, startsOn: e.target.value})}
                  />
                </label>
                <label className="block space-y-2 text-sm">
                  {ar.endsOn}
                  <DateInput
                    required
                    min={draft.startsOn}
                    className={field}
                    value={draft.endsOn}
                    onChange={e => setDraft({...draft, endsOn: e.target.value})}
                  />
                </label>
              </>
            )}
            {'reason' in draft && (
              <label className="block space-y-2 text-sm">
                {ar.reason}
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  className={`${field} py-3`}
                  value={draft.reason}
                  onChange={e => setDraft({...draft, reason: e.target.value})}
                />
              </label>
            )}
            {draft.action === 'class.subjects' && (
              <fieldset className="space-y-2">
                <legend className="mb-3 text-sm">{ar.subjects}</legend>
                {state.subjects
                  .filter(s => !s.archived)
                  .map(s => (
                    <label className="flex min-h-11 items-center gap-3" key={s.id}>
                      <input
                        type="checkbox"
                        checked={draft.subjectIds?.includes(s.id) ?? false}
                        onChange={e =>
                          setDraft({
                            ...draft,
                            subjectIds: e.target.checked
                              ? [...(draft.subjectIds ?? []), s.id]
                              : (draft.subjectIds ?? []).filter(id => id !== s.id),
                          })
                        }
                      />
                      {s.name}
                    </label>
                  ))}
              </fieldset>
            )}
            {!('name' in draft) && draft.action !== 'class.subjects' && (
              <p className="text-sm leading-7 text-muted-foreground">{ar.confirmHint}</p>
            )}
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            {draft.targetId && (
              <p className="text-sm font-semibold">
                {
                  [...state.years, ...state.subjects, ...state.classes, ...state.sections].find(
                    r => r.id === draft.targetId
                  )?.name
                }
              </p>
            )}
            {draft.action === 'year.close' && (
              <p className="text-sm leading-7 text-muted-foreground">{ar.closeYearHint}</p>
            )}
            <div className="flex gap-3">
              <button type="submit" disabled={busy || conflict} className={`${btn} bg-primary text-primary-foreground`}>
                {busy ? ar.pending : ar.save}
              </button>
              <button type="button" disabled={busy} className={btn} onClick={() => setDraft(null)}>
                {ar.cancel}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
// Adding a class: only the classes of this school's own stages, branches and departments are offered (worked out
// from its current classes); «عرض كل المراحل» shows the whole list.
function ClassPicker({existing, value, onPick}: {existing: string[]; value: string; onPick: (name: string) => void}) {
  const [all, setAll] = useState(false);
  const offered = suggestedClasses(existing, all);
  const groups = groupByStage(offered, c => c.name);
  return (
    <div className="space-y-2 text-sm">
      <label className="block space-y-2">
        {ar.pickStageClass}
        <select
          className={field}
          value={offered.some(c => c.name === value) ? value : ''}
          onChange={e => onPick(e.target.value)}
        >
          <option value="">{offered.length ? ar.pickStageClassPlaceholder : ar.noMoreStageClasses}</option>
          {groups.map(g => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map(c => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />
        {ar.showAllStages}
      </label>
    </div>
  );
}
