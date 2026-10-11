'use client';
import {useState, useRef, useEffect, useSyncExternalStore} from 'react';
import {useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {ar} from '@/i18n/ar';
import {AcademicError} from '@/domain/academic';
import {
  promotionCommandSchema,
  promotionCandidates,
  type PromotionSnapshot,
  type PromotionChoice,
  type PromotionScope,
} from '@/domain/promotion';
const button = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-40';
const field = 'min-h-11 w-full rounded-lg border border-border bg-background px-3';
const subscribe = (fn: () => void) => {
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
};
const onlineSnapshot = () => navigator.onLine;
const serverOnline = () => true;
const errors: Record<string, string> = {
  FORBIDDEN: ar.promotionPermission,
  YEAR_CLOSED: ar.promotionClosed,
  INVALID_YEARS: ar.promotionYearsError,
  INVALID_REFERENCE: ar.promotionReferenceError,
  INVALID_PLACEMENT: ar.invalidPlacement,
  EMPTY_ROSTER: ar.promotionEmpty,
  ROSTER_CHANGED: ar.promotionStale,
  VERSION_CONFLICT: ar.promotionStale,
  OPERATION_CONFLICT: ar.promotionStale,
  PREVIEW_STALE: ar.promotionStale,
  DESTINATION_ENROLLMENT_EXISTS: ar.promotionExistingError,
  OVERRIDE_REASON: ar.promotionReasonError,
  NO_PROMOTIONS: ar.promotionNone,
  PROMOTION_LIMIT: ar.promotionLimit,
  BATCH_ALREADY_EXECUTED: ar.promotionAlreadyExecuted,
  FEATURE_DISABLED: ar.promotionFeatureDisabled,
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  INVALID_INPUT: ar.promotionInvalid,
  RATE_LIMITED: ar.rateLimited,
  NOT_FOUND: ar.academicDenied,
  CONFIRMATION_REQUIRED: ar.promotionConfirmText,
};
export function PromotionManager({initial, demo = false}: {initial: PromotionSnapshot; demo?: boolean}) {
  const params = useSearchParams();
  const a = initial.grades.roster.academic;
  const firstYear = params.get('year') ?? a.years.find(y => y.isCurrent)?.id ?? '';
  const firstClass = params.get('class') ?? a.classes.find(c => c.yearId === firstYear)?.id ?? '';
  const firstSection = params.get('section') ?? a.sections.find(sec => sec.classId === firstClass)?.id ?? '';
  const source = a.years.find(y => y.id === firstYear);
  const target = a.years
    .filter(y => y.status === 'open' && y.startsOn > (source?.endsOn ?? ''))
    .sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
  const [s, setS] = useState(initial);
  const [scope, setScope] = useState<PromotionScope>({
    sourceYearId: firstYear,
    sourceClassId: firstClass,
    sourceSectionId: firstSection,
    targetYearId: target?.id ?? '',
  });
  const [overrides, setOverrides] = useState<Record<string, PromotionChoice>>({});
  const [promoteClass, setPromoteClass] = useState('');
  const [repeatClass, setRepeatClass] = useState('');
  const [batchId, setBatchId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<{key: string; body: string} | null>(null);
  const online = useSyncExternalStore(subscribe, onlineSnapshot, serverOnline);
  const academic = s.grades.roster.academic,
    ws = academic.workspace;
  const sourceYear = academic.years.find(y => y.id === scope.sourceYearId);
  const sourceClass = academic.classes.find(c => c.id === scope.sourceClassId);
  const targetYear = academic.years.find(y => y.id === scope.targetYearId);
  const targetClasses = academic.classes
    .filter(c => c.yearId === scope.targetYearId && !c.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const promoteId = targetClasses.some(c => c.id === promoteClass) ? promoteClass : (targetClasses[0]?.id ?? '');
  const repeatId = targetClasses.some(c => c.id === repeatClass)
    ? repeatClass
    : (targetClasses.find(c => c.name === sourceClass?.name)?.id ?? targetClasses[0]?.id ?? '');
  const candidates = promotionCandidates(s, scope);
  const choices = candidates.map(
    r =>
      overrides[r.e.id] ?? {
        sourceEnrollmentId: r.e.id,
        decision: r.suggested,
        targetClassId: r.suggested === 'skip' ? null : r.suggested === 'promote' ? promoteId || null : repeatId || null,
        targetSectionId:
          r.suggested === 'skip'
            ? null
            : (academic.sections.find(
                sec =>
                  sec.yearId === scope.targetYearId &&
                  sec.classId === (r.suggested === 'promote' ? promoteId : repeatId) &&
                  !sec.archived
              )?.id ?? null),
        reason: '',
      }
  );
  const batch = s.batches.find(b => b.id === batchId);
  const rows = s.records.filter(r => r.batchId === batchId);
  const included = rows.filter(r => r.decision !== 'skip').length;
  const stale = batch?.status === 'preview' && batch.workspaceVersion !== ws.version;
  const roleAllowed = ['owner', 'admin'].includes(ws.role);
  const subscriptionAllowed =
    ['active', 'trialing'].includes(ws.subscriptionStatus) && Date.parse(ws.subscriptionEndsAt) > now;
  const disabled = busy || !online || !roleAllowed || !subscriptionAllowed || !s.enabled;
  useEffect(() => {
    if (confirmOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirmOpen]);
  function changeScope(next: Partial<PromotionScope>) {
    setScope({...scope, ...next});
    setOverrides({});
    setPromoteClass('');
    setRepeatClass('');
    setError('');
    setMessage('');
    retry.current = null;
  }
  function updateChoice(id: string, change: Partial<PromotionChoice>) {
    const current = choices.find(c => c.sourceEnrollmentId === id)!;
    setOverrides(o => ({...o, [id]: {...current, ...change}}));
    setError('');
  }
  async function commit(extra: Record<string, unknown>) {
    if (!online) {
      setError(ar.promotionOffline);
      return;
    }
    const parsed = promotionCommandSchema.safeParse({
      operationId: crypto.randomUUID(),
      workspaceId: ws.id,
      workspaceVersion: ws.version,
      ...extra,
    });
    if (!parsed.success) {
      setError(ar.promotionInvalid);
      return;
    }
    const key = JSON.stringify({...parsed.data, operationId: undefined});
    const body = retry.current?.key === key ? retry.current.body : JSON.stringify(parsed.data);
    retry.current = {key, body};
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let next: PromotionSnapshot;
      let id: string;
      if (demo) {
        const {applyDemoPromotion} = await import('@/demo/promotion-reducer');
        next = applyDemoPromotion(s, JSON.parse(body));
        id = parsed.data.action === 'promotion.execute' ? parsed.data.batchId : next.batches.at(-1)!.id;
      } else {
        const r = await fetch('/api/promotion', {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
        const data = await r.json();
        if (!r.ok) throw new AcademicError(data.error?.code ?? 'SERVICE_UNAVAILABLE');
        next = data.state;
        id = data.result.batchId;
      }
      setS(next);
      setBatchId(id);
      setConfirmed(false);
      setConfirmOpen(false);
      setMessage(parsed.data.action === 'promotion.execute' ? ar.promotionSuccess : ar.promotionPreviewSaved);
      retry.current = null;
    } catch (e) {
      const code = e instanceof AcademicError ? e.code : '';
      setError(errors[code] ?? ar.servicesUnavailable);
      if (code) retry.current = null;
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setBusy(true);
    try {
      if (!demo) {
        const r = await fetch(`/api/promotion?workspace=${ws.id}`, {cache: 'no-store'});
        const data = await r.json();
        if (!r.ok) throw new Error();
        setS(data.state);
      }
      setBatchId('');
      setOverrides({});
      setConfirmed(false);
      setError('');
      setMessage('');
      retry.current = null;
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  const studentName = (id: string) => s.grades.roster.students.find(st => st.id === id)?.name ?? '';
  const className = (id: string | null) => academic.classes.find(c => c.id === id)?.name ?? '—';
  const sectionName = (id: string | null) => academic.sections.find(sec => sec.id === id)?.name ?? '—';
  return (
    <div className="space-y-6">
      {demo && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-7">{ar.demoNotice}</p>
      )}
      <div>
        <p className="mb-2 text-xs text-muted-foreground">{ar.phase}</p>
        <h1 className="text-2xl font-bold">{ar.promotionTitle}</h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.promotionDescription}</p>
      </div>
      {!online && (
        <p role="alert" className="rounded-xl bg-muted p-4 text-sm">
          {ar.promotionOffline}
        </p>
      )}
      {!roleAllowed && <p className="rounded-xl bg-muted p-4 text-sm">{ar.promotionPermission}</p>}
      {!s.enabled && <p className="rounded-xl bg-muted p-4 text-sm">{ar.promotionFeatureDisabled}</p>}
      {!subscriptionAllowed && <p className="rounded-xl bg-muted p-4 text-sm">{ar.readOnly}</p>}
      {!batch ? (
        <>
          <div className="panel grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            <label className="space-y-2 text-sm">
              {ar.sourceYear}
              <select
                aria-label={ar.sourceYear}
                className={field}
                disabled={busy}
                value={scope.sourceYearId}
                onChange={e => {
                  const year = academic.years.find(y => y.id === e.target.value)!;
                  const cls = academic.classes.find(c => c.yearId === year.id);
                  const sec = academic.sections.find(s => s.classId === cls?.id);
                  const target = academic.years
                    .filter(y => y.status === 'open' && y.startsOn > year.endsOn)
                    .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
                  changeScope({
                    sourceYearId: year.id,
                    sourceClassId: cls?.id ?? '',
                    sourceSectionId: sec?.id ?? '',
                    targetYearId: target?.id ?? '',
                  });
                }}
              >
                {academic.years.map(y => (
                  <option value={y.id} key={y.id}>
                    {y.name} · {ar[y.status]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              {ar.sourceClass}
              <select
                aria-label={ar.sourceClass}
                className={field}
                disabled={busy}
                value={scope.sourceClassId}
                onChange={e =>
                  changeScope({
                    sourceClassId: e.target.value,
                    sourceSectionId: academic.sections.find(sec => sec.classId === e.target.value)?.id ?? '',
                  })
                }
              >
                {academic.classes
                  .filter(c => c.yearId === scope.sourceYearId)
                  .map(c => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              {ar.sourceSection}
              <select
                aria-label={ar.sourceSection}
                className={field}
                disabled={busy}
                value={scope.sourceSectionId}
                onChange={e => changeScope({sourceSectionId: e.target.value})}
              >
                {academic.sections
                  .filter(sec => sec.classId === scope.sourceClassId)
                  .map(sec => (
                    <option value={sec.id} key={sec.id}>
                      {sec.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              {ar.targetYear}
              <select
                aria-label={ar.targetYear}
                className={field}
                disabled={busy}
                value={scope.targetYearId}
                onChange={e => changeScope({targetYearId: e.target.value})}
              >
                <option value="">{ar.chooseTargetYear}</option>
                {academic.years
                  .filter(y => y.status === 'open' && y.startsOn > (sourceYear?.endsOn ?? ''))
                  .map(y => (
                    <option value={y.id} key={y.id}>
                      {y.name}
                    </option>
                  ))}
              </select>
            </label>
            <Link
              className={`${button} inline-flex items-center self-end`}
              href={`${demo ? '/demo/academic' : '/academic'}?workspace=${ws.id}&tab=years`}
            >
              {ar.prepareTargetYear}
            </Link>
          </div>
          <p className="text-sm leading-7 text-muted-foreground">{ar.promotionReferenceHint}</p>
          {!scope.targetYearId || !targetClasses.length ? (
            <p className="panel p-6 text-sm leading-7">{ar.promotionTargetMissing}</p>
          ) : (
            <div className="panel grid gap-4 p-5 sm:grid-cols-2">
              <label className="space-y-2 text-sm">
                {ar.defaultPromoteClass}
                <select
                  aria-label={ar.defaultPromoteClass}
                  className={field}
                  disabled={busy}
                  value={promoteId}
                  onChange={e => setPromoteClass(e.target.value)}
                >
                  {targetClasses.map(c => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2 text-sm">
                {ar.defaultRepeatClass}
                <select
                  aria-label={ar.defaultRepeatClass}
                  className={field}
                  disabled={busy}
                  value={repeatId}
                  onChange={e => setRepeatClass(e.target.value)}
                >
                  {targetClasses.map(c => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {!candidates.length ? (
            <p className="panel p-6 text-center">{ar.promotionEmpty}</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {candidates.map((r, i) => {
                const choice = choices[i];
                return (
                  <article className="panel space-y-4 p-5" key={r.e.id}>
                    <div className="flex justify-between gap-3">
                      <h2 className="font-semibold">{r.student.name}</h2>
                      <span className="text-sm" dir="ltr">
                        {r.student.code}
                      </span>
                    </div>
                    <p className="text-sm">
                      {ar.overallResult}: {ar.overallStatuses[r.overall.status]} · {ar.overallAverage}:{' '}
                      <bdi>{r.finalGrade ?? '—'}</bdi>
                      {r.overall.failedSubjects > 0 && (
                        <>
                          {' '}
                          · {ar.failedSubjects}: <bdi>{r.overall.failedSubjects}</bdi>
                        </>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {ar.suggestedDecision}: {ar.promotionDecisions[r.suggested]}
                    </p>
                    {r.existing && <p className="text-sm leading-7">{ar.promotionExistingHint}</p>}
                    <label className="block space-y-2 text-sm">
                      {ar.promotionDecision}
                      <select
                        aria-label={`${ar.promotionDecision} ${r.student.name}`}
                        className={field}
                        disabled={disabled || !!r.existing}
                        value={choice.decision}
                        onChange={e => {
                          const decision = e.target.value as PromotionChoice['decision'];
                          const cid = decision === 'promote' ? promoteId : repeatId;
                          updateChoice(r.e.id, {
                            decision,
                            targetClassId: decision === 'skip' ? null : cid || null,
                            targetSectionId:
                              decision === 'skip'
                                ? null
                                : (academic.sections.find(sec => sec.classId === cid && !sec.archived)?.id ?? null),
                          });
                        }}
                      >
                        {(['promote', 'repeat', 'skip'] as const).map(d => (
                          <option key={d} value={d}>
                            {ar.promotionDecisions[d]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {choice.decision !== 'skip' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block space-y-2 text-sm">
                          {ar.targetClass}
                          <select
                            aria-label={`${ar.targetClass} ${r.student.name}`}
                            className={field}
                            disabled={disabled}
                            value={choice.targetClassId ?? ''}
                            onChange={e =>
                              updateChoice(r.e.id, {
                                targetClassId: e.target.value,
                                targetSectionId:
                                  academic.sections.find(sec => sec.classId === e.target.value && !sec.archived)?.id ??
                                  null,
                              })
                            }
                          >
                            <option value="">{ar.targetClass}</option>
                            {targetClasses.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-2 text-sm">
                          {ar.targetSection}
                          <select
                            aria-label={`${ar.targetSection} ${r.student.name}`}
                            className={field}
                            disabled={disabled}
                            value={choice.targetSectionId ?? ''}
                            onChange={e => updateChoice(r.e.id, {targetSectionId: e.target.value || null})}
                          >
                            <option value="">{ar.targetSection}</option>
                            {academic.sections
                              .filter(sec => sec.classId === choice.targetClassId && !sec.archived)
                              .map(sec => (
                                <option key={sec.id} value={sec.id}>
                                  {sec.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                    )}
                    <label className="block space-y-2 text-sm">
                      {ar.promotionOverrideReason}
                      <textarea
                        aria-label={`${ar.promotionOverrideReason} ${r.student.name}`}
                        className={`${field} py-3`}
                        maxLength={500}
                        rows={2}
                        disabled={disabled}
                        value={choice.reason}
                        onChange={e => updateChoice(r.e.id, {reason: e.target.value})}
                      />
                    </label>
                  </article>
                );
              })}
            </div>
          )}
          {candidates.length > 200 && (
            <p role="alert" className="text-sm text-red-600">
              {ar.promotionLimit}
            </p>
          )}
          <button
            className={`${button} bg-primary text-primary-foreground`}
            disabled={
              disabled || !scope.targetYearId || !candidates.length || candidates.length > 200 || !targetClasses.length
            }
            onClick={() => commit({action: 'promotion.preview', ...scope, choices})}
          >
            {busy ? ar.pending : ar.savePromotionPreview}
          </button>
        </>
      ) : (
        <section className="panel space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">
              {batch.status === 'executed' ? ar.executedPromotion : ar.reviewPromotion}
            </h2>
            <span className="rounded-lg bg-muted px-3 py-2 text-xs">
              {included} {ar.promotionIncluded} · {rows.length - included} {ar.skipped}
            </span>
          </div>
          <p className="text-sm leading-7">
            {academic.years.find(y => y.id === batch.sourceYearId)?.name} ←{' '}
            {academic.years.find(y => y.id === batch.targetYearId)?.name}
          </p>
          <p className="text-sm leading-7 text-muted-foreground">{ar.promotionPreservesHistory}</p>
          {stale && (
            <p role="alert" className="text-sm text-red-600">
              {ar.promotionStale}
            </p>
          )}
          <div className="max-w-full overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <caption className="sr-only">{ar.reviewPromotion}</caption>
              <thead>
                <tr>
                  {[
                    ar.studentName,
                    ar.overallAverage,
                    ar.suggestedDecision,
                    ar.promotionDecision,
                    ar.targetClass,
                    ar.reason,
                    ar.promotionNewEnrollment,
                  ].map(t => (
                    <th className="border-b border-border p-3 text-start" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.sourceEnrollmentId}>
                    <th className="border-b border-border p-3 text-start font-normal">{studentName(r.studentId)}</th>
                    <td className="border-b border-border p-3" dir="ltr">
                      {r.finalGrade ?? '—'}
                    </td>
                    <td className="border-b border-border p-3">{ar.promotionDecisions[r.suggested]}</td>
                    <td className="border-b border-border p-3">{ar.promotionDecisions[r.decision]}</td>
                    <td className="border-b border-border p-3">
                      {r.decision === 'skip'
                        ? '—'
                        : `${className(r.targetClassId)} · ${sectionName(r.targetSectionId)}`}
                    </td>
                    <td className="max-w-64 whitespace-pre-wrap border-b border-border p-3">{r.reason || '—'}</td>
                    <td className="border-b border-border p-3">
                      {r.newEnrollmentId ? ar.promotionCreated : ar.promotionNotCreated}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {batch.status === 'preview' && !stale && (
            <>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={confirmed}
                  onChange={e => setConfirmed(e.target.checked)}
                />
                {ar.promotionConfirmText}
              </label>
              <button
                className={`${button} bg-primary text-primary-foreground`}
                disabled={disabled || !confirmed}
                onClick={() => setConfirmOpen(true)}
              >
                {ar.executePromotion}
              </button>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                setBatchId('');
                setOverrides({});
                setConfirmed(false);
                setError('');
                setMessage('');
              }}
            >
              {ar.newPromotionPreview}
            </button>
            <button className={button} disabled={busy || !online} onClick={refresh}>
              {ar.refresh}
            </button>
          </div>
          {batch.status === 'executed' && (
            <p role="status" className="text-sm text-emerald-600">
              {ar.promotionSuccess}
            </p>
          )}
        </section>
      )}
      {error && !confirmOpen && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <section className="space-y-4">
        <h2 className="text-lg font-bold">{ar.promotionHistory}</h2>
        {!s.batches.length ? (
          <p className="panel p-5 text-sm text-muted-foreground">{ar.noPromotionHistory}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {[...s.batches]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map(b => (
                <article className="panel space-y-3 p-5" key={b.id}>
                  <p className="text-sm">
                    {academic.years.find(y => y.id === b.sourceYearId)?.name} ←{' '}
                    {academic.years.find(y => y.id === b.targetYearId)?.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {b.status === 'executed' ? ar.executedPromotion : ar.reviewPromotion} ·{' '}
                    {academic.classes.find(c => c.id === b.sourceClassId)?.name} · {sectionName(b.sourceSectionId)}
                  </p>
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => {
                      setBatchId(b.id);
                      setConfirmed(false);
                      setError('');
                      setMessage('');
                    }}
                  >
                    {ar.viewPromotion}
                  </button>
                </article>
              ))}
          </div>
        )}
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="promotion-confirm-title"
        onCancel={e => {
          if (busy) e.preventDefault();
          else setConfirmOpen(false);
        }}
        className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
      >
        <div className="space-y-5">
          <h2 id="promotion-confirm-title" className="text-lg font-bold">
            {ar.executePromotion}
          </h2>
          <p className="text-sm leading-7">
            {ar.promotionFinalConfirm} {included} {ar.students} ·{' '}
            {batch ? academic.years.find(y => y.id === batch.targetYearId)?.name : targetYear?.name}
          </p>
          <p className="text-sm leading-7 text-muted-foreground">{ar.promotionPreservesHistory}</p>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              className={`${button} bg-primary text-primary-foreground`}
              disabled={disabled || !confirmed || !!stale || !batch || batch.status !== 'preview'}
              onClick={() =>
                batch &&
                commit({action: 'promotion.execute', batchId: batch.id, baseVersion: batch.version, confirmed: true})
              }
            >
              {busy ? ar.pending : ar.confirm}
            </button>
            <button className={button} disabled={busy} onClick={() => setConfirmOpen(false)}>
              {ar.cancel}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
