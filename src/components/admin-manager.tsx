'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  X,
  Users,
  School,
  Sparkles,
  Hourglass,
  CircleCheck,
  CircleX,
  UserX,
  Ban,
  Mail,
  LayoutDashboard,
  Tags,
  CreditCard,
  Receipt,
  History,
  ToggleRight,
  Info,
  MessagesSquare,
  Gauge,
  type LucideIcon,
} from 'lucide-react';
import {FeedbackAdmin} from './feedback-admin';
import {PlatformAdmin} from './platform-admin';
import {PlanCatalogAdmin} from './plan-catalog-admin';
import {feedbackAr} from '@/i18n/feedback-ar';
import {liveFeedbackApi} from '@/lib/feedback-client';
import {createFeedbackDemo} from '@/demo/feedback-demo';
import {Brand} from './brand';
import {ThemeToggle} from './theme-toggle';
import {adminAr as a} from '@/i18n/admin-ar';
import {
  adminTabs,
  tabPermission,
  adminCommandSchema,
  actionPermission,
  paymentMethods,
  adminFilters,
  type AdminFilter,
  type AdminOverview,
  type AdminSnapshot,
  type AdminTab,
  type AdminRow,
  type AdminCommand,
  type AdminPlan,
  type AdminFlag,
  type AdminAudit,
  type AdminUser,
  type AdminWorkspace,
  type AdminSubscription,
  type AdminPayment,
} from '@/domain/admin';
import {featureKeys, featureNames, limitKeys, limitNames, type FeatureKey, type LimitKey} from '@/domain/billing';
import {ar} from '@/i18n/ar';
import {billingPeriods, periodLabels, trialDaysCompatibility} from '@/domain/subscription-policy';
import {demoAdminSnapshot, mutateDemoAdmin, type AdminDemoData} from '@/demo/admin-fixtures';

const field = 'control';
type Editor = {action: AdminCommand['action']; row: AdminRow | null; operationId: string; plans?: AdminPlan[]};
const statuses: Record<string, string> = {
  active: a.active,
  suspended: a.suspended,
  archived: a.archived,
  deleted: a.deleted,
  deleting: a.deleting,
  trialing: a.trialing,
  past_due: a.past_due,
  canceled: a.canceled,
  expired: a.expired,
  creating: a.creating,
  pending: a.pending,
  verified: a.verified,
  failed: a.failed,
};
const date = (value: string) => new Date(value).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'});
const number = (value: number) => value.toLocaleString('ar-IQ');
function errorMessage(code: string) {
  return ['VERSION_CONFLICT', 'OPERATION_CONFLICT'].includes(code)
    ? a.conflict
    : code === 'FORBIDDEN'
      ? a.denied
      : code === 'PROTECTED_ADMIN'
        ? a.protectedAdmin
        : code === 'NO_CHANGE'
          ? a.noChange
          : code === 'PLAN_UNAVAILABLE'
            ? a.planUnavailable
            : ['NOT_TRIAL', 'TRIAL_EXTENSION_LIMIT'].includes(code)
              ? a.notTrial
              : ['INVALID_INPUT', 'INVALID_CONFIGURATION', 'INVALID_TRANSITION', 'DUPLICATE_CODE'].includes(code)
                ? a.invalid
                : a.error;
}
function AdminEditor({
  editor,
  busy,
  serverError,
  onSubmit,
  onClose,
}: {
  editor: Editor;
  busy: boolean;
  serverError: string;
  onSubmit: (command: AdminCommand) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    plan = editor.row as AdminPlan | null;
  const isPlan = ['plan.create', 'plan.update', 'trial.configure'].includes(editor.action),
    isTrial = editor.action === 'trial.configure';
  const [name, setName] = useState(isPlan ? (plan?.name ?? '') : ''),
    [code, setCode] = useState(isPlan ? (plan?.code ?? '') : ''),
    [price, setPrice] = useState(isPlan && plan?.priceIqd !== null ? String(plan?.priceIqd ?? '') : ''),
    [period, setPeriod] = useState(isPlan && plan?.periodMonths !== null ? String(plan?.periodMonths ?? '') : ''),
    [published, setPublished] = useState(isPlan ? (plan?.published ?? false) : false),
    [days, setDays] = useState(''),
    [planId, setPlanId] = useState(''),
    [method, setMethod] = useState<(typeof paymentMethods)[number]>('zain_cash'),
    [reference, setReference] = useState(''),
    [confirmName, setConfirmName] = useState(''),
    [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState('');
  const [features, setFeatures] = useState(
    () =>
      Object.fromEntries(featureKeys.map(k => [k, isPlan ? (plan?.features[k] ?? false) : false])) as Record<
        FeatureKey,
        boolean
      >
  );
  const [limits, setLimits] = useState(
    () =>
      Object.fromEntries(limitKeys.map(k => [k, isPlan ? String(plan?.limits[k] ?? '') : ''])) as Record<
        LimitKey,
        string
      >
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const base = {operationId: editor.operationId, reason, confirmed},
      target = {targetId: editor.row?.id, baseVersion: editor.row?.version};
    let raw: unknown;
    if (editor.action === 'plan.create' || editor.action === 'plan.update')
      raw = {
        ...base,
        ...(editor.action === 'plan.update' ? target : {}),
        action: editor.action,
        config: {
          code,
          name,
          priceIqd: price === '' ? null : Number(price),
          periodMonths: period === '' ? null : Number(period),
          published,
          features,
          limits: Object.fromEntries(limitKeys.map(k => [k, limits[k] === '' ? null : Number(limits[k])])),
        },
      };
    else if (isTrial)
      raw = {
        ...base,
        ...target,
        action: 'trial.configure',
        name,
        trialDays: trialDaysCompatibility,
        features,
        limits: Object.fromEntries(limitKeys.map(k => [k, limits[k] === '' ? null : Number(limits[k])])),
      };
    else if (editor.action === 'trial.extend')
      raw = {...base, ...target, action: editor.action, days: days === '' ? null : Number(days)};
    else if (editor.action === 'workspace.erase') raw = {...base, ...target, action: editor.action, confirmName};
    else if (editor.action === 'subscription.activate')
      raw = {...base, ...target, action: editor.action, planId, paymentMethod: method, paymentReference: reference};
    else if (editor.action === 'subscription.cancel') raw = {...base, ...target, action: editor.action};
    else if (editor.action === 'flag.update')
      raw = {...base, ...target, action: editor.action, enabled: !(editor.row as AdminFlag).enabled};
    else
      raw = {
        ...base,
        ...target,
        action: editor.action,
        status: (editor.row as AdminUser | AdminWorkspace).status === 'active' ? 'suspended' : 'active',
      };
    const parsed = adminCommandSchema.safeParse(raw);
    if (
      !parsed.success ||
      (parsed.data.action === 'trial.configure' && Object.values(parsed.data.limits).some(v => v < 1))
    ) {
      setError(a.invalid);
      return;
    }
    setError('');
    await onSubmit(parsed.data);
  }
  const activeRow = (editor.row as AdminUser | AdminWorkspace | null)?.status === 'active';
  const title =
    editor.action === 'plan.create'
      ? a.createPlan
      : editor.action === 'trial.extend'
        ? a.extend
        : editor.action === 'subscription.activate'
          ? a.activate
          : editor.action === 'subscription.cancel'
            ? a.cancelSubscription
            : editor.action === 'workspace.erase'
              ? a.erase
              : editor.action === 'flag.update'
                ? `${(editor.row as AdminFlag).enabled ? a.turnOff : a.turnOn}: ${a.flags[(editor.row as AdminFlag).key]}`
                : isPlan
                  ? a.edit
                  : editor.action === 'user.status'
                    ? activeRow
                      ? a.suspendUser
                      : a.restoreUser
                    : activeRow
                      ? a.suspendSchool
                      : a.restoreSchool;
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={e => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/45"
    >
      <form onSubmit={submit} className="space-y-5 p-5 sm:p-7">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" className="icon-button" disabled={busy} aria-label={a.close} onClick={onClose}>
            <X className="size-4" />
          </button>
        </div>
        {editor.row && !isPlan && <TargetSummary action={editor.action} row={editor.row} />}
        <p
          className={`rounded-xl p-4 text-sm leading-7 ${['workspace.erase', 'subscription.cancel'].includes(editor.action) ? 'bg-red-500/8 text-red-800 dark:text-red-200' : 'bg-muted'}`}
        >
          {isTrial
            ? a.trialHint
            : isPlan
              ? a.planHint
              : editor.action === 'trial.extend'
                ? a.extensionHint
                : editor.action === 'subscription.activate'
                  ? a.activateHint
                  : editor.action === 'subscription.cancel'
                    ? a.cancelHint
                    : editor.action === 'workspace.erase'
                      ? a.eraseHint
                      : editor.action === 'flag.update'
                        ? `${a.flagDescriptions[(editor.row as AdminFlag).key]} ${a.flagsHint}`
                        : a.suspensionHint}
        </p>
        {isPlan && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="field">
                <span>{a.name}</span>
                <input
                  className={field}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  maxLength={100}
                  required
                />
              </label>
              <label className="field">
                <span>{a.code}</span>
                <input
                  className={field}
                  dir="ltr"
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  disabled={editor.action !== 'plan.create'}
                  maxLength={40}
                  required
                />
              </label>
              {isTrial ? (
                <p className="rounded-xl bg-muted p-4 text-sm">
                  التجربة الأولى: 30 يومًا مرة واحدة من تسجيل المدرسة، للدرجات والامتحانات دون الذكاء الاصطناعي. بعدها
                  ينتقل الحساب إلى المجانية.
                </p>
              ) : (
                <>
                  <label className="field">
                    <span>{a.price}</span>
                    <input
                      className={field}
                      type="number"
                      min={1}
                      max={100000000}
                      step={1}
                      value={price}
                      onChange={e => setPrice(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>{a.period}</span>
                    <select className={field} value={period} onChange={e => setPeriod(e.target.value)} required>
                      <option value="">اختر مدة الباقة</option>
                      {billingPeriods.map(months => (
                        <option key={months} value={months}>
                          {periodLabels[months]}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {limitKeys.map(k => (
                <label key={k} className="field">
                  <span>{limitNames[k]}</span>
                  <input
                    className={field}
                    type="number"
                    min={isTrial ? 1 : 0}
                    max={1000000}
                    step={1}
                    value={limits[k]}
                    onChange={e => setLimits(s => ({...s, [k]: e.target.value}))}
                    required
                  />
                </label>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {featureKeys.map(k => (
                <label key={k} className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={features[k]}
                    onChange={e => setFeatures(s => ({...s, [k]: e.target.checked}))}
                  />
                  {featureNames[k]}
                </label>
              ))}
            </div>
            {!isTrial && (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} />
                {a.published}
              </label>
            )}
          </>
        )}
        {editor.action === 'workspace.erase' && (
          <label className="field">
            <span>
              {a.confirmName}: <b>{(editor.row as AdminWorkspace).name}</b>
            </span>
            <input
              className={field}
              value={confirmName}
              onChange={e => setConfirmName(e.target.value)}
              required
              autoComplete="off"
            />
          </label>
        )}
        {editor.action === 'subscription.activate' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2">
              <span>{a.plan}</span>
              <select className={field} value={planId} onChange={e => setPlanId(e.target.value)} required>
                <option value="">{a.choosePlan}</option>
                {(editor.plans ?? [])
                  .filter(p => p.active && p.code !== 'trial' && p.priceIqd !== null && p.periodMonths !== null)
                  .map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {number(p.priceIqd!)} د.ع
                      {p.name === periodLabels[p.periodMonths!] ? '' : ` · ${periodLabels[p.periodMonths!]}`}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              <span>{a.paymentMethod}</span>
              <select
                className={field}
                value={method}
                onChange={e => setMethod(e.target.value as (typeof paymentMethods)[number])}
              >
                {paymentMethods.map(m => (
                  <option key={m} value={m}>
                    {a.paymentMethods[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{a.paymentReference}</span>
              <input
                className={field}
                value={reference}
                onChange={e => setReference(e.target.value)}
                minLength={2}
                maxLength={100}
                required
              />
            </label>
          </div>
        )}
        {editor.action === 'trial.extend' && (
          <label className="field">
            <span>{a.extendDays}</span>
            <input
              className={field}
              type="number"
              min={1}
              max={90}
              step={1}
              value={days}
              onChange={e => setDays(e.target.value)}
              required
            />
          </label>
        )}
        <label className="field">
          <span>{a.reason}</span>
          <textarea
            className={field}
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder={a.reasonPlaceholder}
            aria-describedby="admin-reason-hint"
            minLength={5}
            maxLength={500}
            required
            rows={2}
          />
          <small id="admin-reason-hint" className="text-xs text-muted-foreground">
            {a.reasonHint}
          </small>
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />
          {a.confirmation}
        </label>
        {(error || serverError) && (
          <p role="alert" className="text-sm text-red-600">
            {error || serverError}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button className="btn-primary" type="submit" disabled={busy}>
            {busy ? a.loading : a.save}
          </button>
          <button className="btn-secondary" type="button" disabled={busy} onClick={onClose}>
            {a.cancel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
const columns: Partial<Record<AdminTab, [string, string][]>> = {
  users: [
    ['teacher', a.teacher],
    ['status', a.status],
    ['workspaceCount', a.memberships],
    ['createdAt', a.createdAt],
  ],
  workspaces: [
    ['schoolName', a.school],
    ['owner', a.teacher],
    ['status', a.status],
    ['students', a.students],
    ['classes', a.classes],
    ['years', a.years],
  ],
  plans: [
    ['name', a.name],
    ['priceIqd', a.price],
    ['periodMonths', a.period],
    ['published', a.published],
  ],
  subscriptions: [
    ['owner', a.teacher],
    ['school', a.school],
    ['planName', a.plan],
    ['status', a.status],
    ['remaining', a.endsAt],
  ],
  payments: [
    ['owner', a.teacher],
    ['school', a.school],
    ['planName', a.plan],
    ['amountIqd', a.amount],
    ['method', a.method],
    ['createdAt', a.createdAt],
  ],
  audit: [
    ['createdAt', a.createdAt],
    ['action', a.action],
    ['reason', a.reason],
    ['actorName', a.actor],
  ],
  flags: [
    ['key', a.service],
    ['enabled', a.status],
  ],
};
const badgeTone: Record<string, string> = {
  active: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  trialing: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  verified: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  expired: 'bg-red-500/12 text-red-700 dark:text-red-300',
  suspended: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  past_due: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
};
function StatusBadge({status, label}: {status: string; label?: string}) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${badgeTone[status] ?? 'bg-muted text-muted-foreground'}`}
    >
      {label ?? statuses[status] ?? status}
    </span>
  );
}
function Person({name, email}: {name?: string; email?: string | null}) {
  return (
    <span className="block min-w-40">
      <bdi className="block font-bold">{name || '—'}</bdi>
      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
        <Mail className="size-3 shrink-0" />
        {email ? (
          <bdi dir="ltr" className="break-all">
            {email}
          </bdi>
        ) : (
          a.noEmail
        )}
      </span>
    </span>
  );
}
const live = (row: AdminSubscription) =>
  ['active', 'trialing'].includes(row.status) && Date.parse(row.endsAt) > Date.now();
const daysUntil = (value: string) => Math.ceil((Date.parse(value) - Date.now()) / 86400000);
function Remaining({endsAt}: {endsAt: string}) {
  const days = daysUntil(endsAt);
  return (
    <span className="block whitespace-nowrap">
      {date(endsAt)}
      <span
        className={`block text-xs ${days <= 0 ? 'text-red-600 dark:text-red-300' : days <= 7 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
      >
        {days <= 0 ? a.ended : a.daysLeft(days)}
      </span>
    </span>
  );
}
function cell(row: AdminRow, key: string) {
  if (key === 'teacher') return <Person name={(row as AdminUser).name} email={(row as AdminUser).email} />;
  if (key === 'owner') {
    const r = row as AdminWorkspace | AdminSubscription;
    return <Person name={r.ownerName} email={r.ownerEmail} />;
  }
  if (key === 'school') {
    const r = row as AdminSubscription;
    return (
      <span className="block min-w-32">
        <bdi className="block">{r.schoolName || r.workspaceName || '—'}</bdi>
      </span>
    );
  }
  if (key === 'remaining') return <Remaining endsAt={(row as AdminSubscription).endsAt} />;
  if (key === 'method') {
    const r = row as AdminPayment;
    return (
      <span className="block">
        {r.paymentMethod ? a.paymentMethods[r.paymentMethod] : '—'}
        {r.paymentReference && (
          <bdi dir="ltr" className="block text-xs text-muted-foreground">
            {r.paymentReference}
          </bdi>
        )}
      </span>
    );
  }
  if (key === 'key') {
    const r = row as AdminFlag;
    return (
      <span className="block max-w-md">
        <b className="block">{a.flags[r.key]}</b>
        <span className="mt-0.5 block text-xs leading-6 text-muted-foreground">{a.flagDescriptions[r.key]}</span>
      </span>
    );
  }
  if (key === 'enabled')
    return <StatusBadge status={(row as AdminFlag).enabled ? 'active' : 'suspended'} label={display(row, key)} />;
  if (key === 'published')
    return (
      <StatusBadge
        status={(row as AdminPlan).published ? 'active' : 'archived'}
        label={(row as AdminPlan).published ? a.shown : a.hidden}
      />
    );
  if (key === 'status') return <StatusBadge status={String(Reflect.get(row, key))} />;
  return <bdi>{display(row, key)}</bdi>;
}
function display(row: AdminRow, key: string) {
  const value = Reflect.get(row, key);
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? a.enabled : a.disabled;
  if (key === 'priceIqd' || key === 'amountIqd') return `${number(Number(value))} ${a.iqd}`;
  if (key === 'periodMonths') return periodLabels[Number(value) as keyof typeof periodLabels] ?? number(Number(value));
  if (key === 'action') return a.actionNames[String(value)] ?? String(value);
  if (typeof value === 'number') return number(value);
  if (['createdAt', 'endsAt'].includes(key)) return date(String(value));
  if (key === 'workspaceId') return String(value).slice(0, 8);
  if (key === 'status') return statuses[String(value)] ?? String(value);
  if (key === 'key') return a.flags[value as AdminFlag['key']];
  if (key === 'environment') return a.test;
  return String(value);
}
export function AdminManager({
  initial,
  demoData,
  openFeedback = false,
}: {
  initial: AdminSnapshot;
  demoData?: AdminDemoData;
  openFeedback?: boolean;
}) {
  // «مركز الملاحظات والبلاغات» has its own data and paging, so it sits beside the snapshot tabs.
  const canModerate = initial.identity.permissions.includes('feedback.moderate'),
    canTickets = initial.identity.permissions.includes('support.tickets');
  const [center, setCenter] = useState(openFeedback && (canModerate || canTickets));
  // «الحدود واستهلاك الذكاء الاصطناعي» (migration 0051): limits need plans.read, the usage report overview.read.
  const canLimits = initial.identity.permissions.includes('plans.read'),
    canWriteLimits = initial.identity.permissions.includes('plans.write'),
    canUsage = initial.identity.permissions.includes('overview.read');
  const [platform, setPlatform] = useState(false);
  const [feedbackApi] = useState(() => (demoData ? createFeedbackDemo() : liveFeedbackApi));
  const [state, setState] = useState(initial),
    [dataset, setDataset] = useState(demoData),
    [q, setQ] = useState(''),
    [appliedQ, setAppliedQ] = useState(''),
    [filter, setFilter] = useState<AdminFilter>(initial.filter ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [editor, setEditor] = useState<Editor | null>(null),
    [audit, setAudit] = useState<AdminAudit | null>(null),
    [details, setDetails] = useState<AdminPlan | null>(null);
  const allowed = (permission: (typeof actionPermission)[keyof typeof actionPermission]) =>
    state.identity.permissions.includes(permission);
  async function logout() {
    setError('');
    let clearCache = async () => {};
    try {
      const {localStore, clearLocal} = await import('@/offline/store');
      clearCache = clearLocal;
      if ((await localStore.queue.count()) && !confirm(ar.offlineClearConfirm)) return;
    } catch {
      /* Unavailable browser storage must not block sign-out. */
    }
    setBusy(true);
    try {
      const r = await fetch('/api/auth', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'logout'}),
      });
      if (!r.ok) throw new Error();
      await clearCache().catch(() => {});
      window.location.replace('/login');
    } catch {
      setError(a.error);
    } finally {
      setBusy(false);
    }
  }
  async function load(tab = state.tab, page = state.page, query = appliedQ, status = filter) {
    const f = tab === 'subscriptions' ? status : '';
    setBusy(true);
    setError('');
    try {
      if (dataset) {
        setState(demoAdminSnapshot(dataset, tab, page, query, undefined, f));
      } else {
        const r = await fetch('/api/admin?' + new URLSearchParams({tab, page: String(page), q: query, filter: f}), {
          cache: 'no-store',
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code);
        setState(body.state);
      }
      setAppliedQ(query);
      setFilter(f);
    } catch (e) {
      setError(errorMessage(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }
  function open(action: Editor['action'], row: AdminRow | null, plans?: AdminPlan[]) {
    setError('');
    setNotice('');
    setEditor({action, row, operationId: crypto.randomUUID(), plans});
  }
  async function openActivation(row: AdminRow) {
    setBusy(true);
    setError('');
    try {
      let plans: AdminPlan[];
      if (dataset) plans = dataset.plans;
      else {
        const r = await fetch('/api/admin?' + new URLSearchParams({tab: 'plans', page: '1', q: ''}), {
          cache: 'no-store',
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code);
        plans = body.state.rows;
      }
      open('subscription.activate', row, plans);
    } catch (e) {
      setError(errorMessage(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }
  async function save(command: AdminCommand) {
    setBusy(true);
    setError('');
    try {
      if (dataset) {
        const next = mutateDemoAdmin(dataset, command, new Date().toISOString());
        setDataset(next);
        setState(demoAdminSnapshot(next, state.tab, state.page, appliedQ, undefined, filter));
        setEditor(null);
        setNotice(a.saved);
      } else {
        const r = await fetch('/api/admin', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(command),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code);
        setEditor(null);
        setNotice(a.saved);
        await load();
      }
    } catch (e) {
      setError(errorMessage(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }
  // Every button a row offers, with a label that says exactly what it does.
  function rowButtons(row: AdminRow): {label: string; run: () => void; tone?: 'primary' | 'danger'}[] {
    const buttons: {label: string; run: () => void; tone?: 'primary' | 'danger'}[] = [];
    if (state.tab === 'users') {
      const r = row as AdminUser;
      if (
        allowed('users.suspend') &&
        !r.centralAdmin &&
        r.id !== state.identity.actorId &&
        ['active', 'suspended'].includes(r.status)
      )
        buttons.push({
          label: r.status === 'active' ? a.suspendUser : a.restoreUser,
          run: () => open('user.status', row),
          tone: r.status === 'active' ? 'danger' : undefined,
        });
    } else if (state.tab === 'workspaces') {
      const r = row as AdminWorkspace;
      if (allowed('workspaces.suspend') && ['active', 'suspended'].includes(r.status))
        buttons.push({
          label: r.status === 'active' ? a.suspendSchool : a.restoreSchool,
          run: () => open('workspace.status', row),
        });
      if (allowed('workspaces.erase') && r.status === 'suspended')
        buttons.push({label: a.erase, run: () => open('workspace.erase', row), tone: 'danger'});
    } else if (state.tab === 'subscriptions') {
      const r = row as AdminSubscription;
      if (allowed('subscriptions.activate'))
        buttons.push({label: a.activate, run: () => openActivation(row), tone: 'primary'});
      if (allowed('trials.extend') && r.planCode === 'trial' && ['trialing', 'expired'].includes(r.status))
        buttons.push({label: a.extend, run: () => open('trial.extend', row)});
      if (allowed('subscriptions.activate') && live(r))
        buttons.push({label: a.cancelSubscription, run: () => open('subscription.cancel', row), tone: 'danger'});
    } else if (state.tab === 'plans') {
      buttons.push({label: a.planDetails, run: () => setDetails(row as AdminPlan)});
      if (allowed('plans.write'))
        buttons.push({
          label: a.edit,
          run: () => open((row as AdminPlan).code === 'trial' ? 'trial.configure' : 'plan.update', row),
        });
    } else if (state.tab === 'flags') {
      if (allowed('flags.write'))
        buttons.push({
          label: (row as AdminFlag).enabled ? a.turnOff : a.turnOn,
          run: () => open('flag.update', row),
          tone: (row as AdminFlag).enabled ? 'danger' : 'primary',
        });
    } else if (state.tab === 'audit') buttons.push({label: a.details, run: () => setAudit(row as AdminAudit)});
    return buttons;
  }
  const tabs = adminTabs.filter(t => state.identity.permissions.includes(tabPermission[t]));
  const hint = state.tab === 'overview' ? a.overviewIntro : a.tabHints[state.tab];
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <Brand />
            <span className="hidden items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary sm:inline-flex">
              <ShieldCheck className="size-4" />
              {a.title}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link className="btn-secondary" href={dataset ? '/demo' : '/dashboard'}>
              {a.exit}
            </Link>
            {!dataset && (
              <button className="btn-secondary" disabled={busy} onClick={logout}>
                {a.logout}
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label={a.title} className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <p className="mb-2 hidden px-2 text-xs font-bold text-muted-foreground lg:block">{a.sections}</p>
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0">
            {tabs.map(t => {
              const Icon = tabIcons[t];
              const current = state.tab === t;
              return (
                <li key={t} className="shrink-0">
                  <button
                    aria-current={current && !center && !platform ? 'page' : undefined}
                    disabled={busy}
                    onClick={() => {
                      setCenter(false);
                      setPlatform(false);
                      setQ('');
                      setNotice('');
                      void load(t, 1, '', '');
                    }}
                    className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-right text-sm transition ${current && !center && !platform ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border bg-card hover:bg-muted lg:border-transparent lg:bg-transparent'}`}
                  >
                    <Icon className="size-5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap font-bold">{a.tabs[t]}</span>
                      <span
                        className={`hidden text-xs lg:block ${current && !center && !platform ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}
                      >
                        {a.tabDescriptions[t]}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {(canModerate || canTickets) && (
              <li className="shrink-0">
                <button
                  aria-current={center && !platform ? 'page' : undefined}
                  disabled={busy}
                  onClick={() => {
                    setPlatform(false);
                    setCenter(true);
                  }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-right text-sm transition ${center && !platform ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border bg-card hover:bg-muted lg:border-transparent lg:bg-transparent'}`}
                >
                  <MessagesSquare className="size-5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap font-bold">{feedbackAr.admin.title}</span>
                    <span
                      className={`hidden text-xs lg:block ${center && !platform ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}
                    >
                      {feedbackAr.admin.description}
                    </span>
                  </span>
                </button>
              </li>
            )}
            {(canLimits || canUsage) && (
              <li className="shrink-0">
                <button
                  aria-current={platform ? 'page' : undefined}
                  disabled={busy}
                  onClick={() => {
                    setCenter(false);
                    setPlatform(true);
                  }}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-right text-sm transition ${platform ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border bg-card hover:bg-muted lg:border-transparent lg:bg-transparent'}`}
                >
                  <Gauge className="size-5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap font-bold">{ar.platformAdmin.title}</span>
                    <span
                      className={`hidden text-xs lg:block ${platform ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}
                    >
                      {ar.platformAdmin.description}
                    </span>
                  </span>
                </button>
              </li>
            )}
          </ul>
        </nav>
        {platform ? (
          <main className="min-w-0 space-y-5">
            {dataset && <p className="rounded-xl bg-primary/8 p-4 text-sm leading-7">{a.demo}</p>}
            <h1 className="text-2xl font-bold">{ar.platformAdmin.title}</h1>
            <PlatformAdmin canRead={canLimits} canWrite={canWriteLimits} canUsage={canUsage} demo={!!dataset} />
          </main>
        ) : center ? (
          <main className="min-w-0 space-y-5">
            {dataset && <p className="rounded-xl bg-primary/8 p-4 text-sm leading-7">{a.demo}</p>}
            <h1 className="text-2xl font-bold">{feedbackAr.admin.title}</h1>
            <FeedbackAdmin api={feedbackApi} moderate={canModerate} tickets={canTickets} />
          </main>
        ) : (
          <main className="min-w-0 space-y-5">
            {dataset && <p className="rounded-xl bg-primary/8 p-4 text-sm leading-7">{a.demo}</p>}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold">{a.tabs[state.tab]}</h1>
                {hint && <p className="mt-1 max-w-3xl text-sm leading-7 text-muted-foreground">{hint}</p>}
              </div>
              <button className="btn-secondary gap-2" disabled={busy} onClick={() => load()}>
                <RefreshCw className="size-4" />
                {a.refresh}
              </button>
            </div>
            {error && !editor && (
              <p
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/8 p-4 text-sm text-red-600 dark:text-red-300"
              >
                {error}
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-4 text-sm text-emerald-800 dark:text-emerald-200"
              >
                {notice}
              </p>
            )}
            {state.tab === 'overview' && state.overview && (
              <Overview
                overview={state.overview}
                busy={busy}
                can={t => state.identity.permissions.includes(tabPermission[t])}
                go={(t, query = '', status: AdminFilter = '') => {
                  setQ(query);
                  setNotice('');
                  void load(t, 1, query, status);
                }}
              />
            )}
            {state.tab === 'support' && state.support && (
              <section className="panel space-y-4 p-5">
                <p className="text-sm leading-7">{a.supportHint}</p>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">{a.role}</dt>
                    <dd className="font-bold">{state.identity.roleName}</dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">{a.live}</dt>
                    <dd className="font-bold">{a.disabled}</dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">{a.runtime}</dt>
                    <dd>
                      <bdi dir="ltr">{state.support.runtimeRole}</bdi>
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted p-3">
                    <dt className="text-xs text-muted-foreground">{a.tabs.support}</dt>
                    <dd className="font-bold">{state.support.servicesConfigured ? a.configured : a.unconfigured}</dd>
                  </div>
                </dl>
                <h2 className="font-bold">{a.role}</h2>
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  {state.identity.permissions.map(p => (
                    <p key={p}>✓ {a.permissions[p]}</p>
                  ))}
                </div>
                <p className="text-xs leading-6 text-muted-foreground">{a.privacy}</p>
              </section>
            )}
            {state.tab === 'plans' && <PlanCatalogAdmin canWrite={allowed('plans.write')} demo={!!dataset} />}
            {!['overview', 'support'].includes(state.tab) && (
              <Advanced on={state.tab === 'plans'}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <form
                    className="flex w-full flex-wrap gap-2 sm:w-auto"
                    role="search"
                    onSubmit={e => {
                      e.preventDefault();
                      void load(state.tab, 1, q);
                    }}
                  >
                    <input
                      className={field + ' min-w-0 flex-1 sm:w-96 sm:flex-none'}
                      type="search"
                      aria-label={a.searchFor[state.tab] ?? a.search}
                      placeholder={a.searchFor[state.tab] ?? a.search}
                      maxLength={80}
                      value={q}
                      onChange={e => setQ(e.target.value)}
                    />
                    <button className="btn-primary gap-2" disabled={busy}>
                      <Search className="size-4" />
                      {a.applySearch}
                    </button>
                    {appliedQ && (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => {
                          setQ('');
                          void load(state.tab, 1, '');
                        }}
                      >
                        {a.clearSearch}
                      </button>
                    )}
                  </form>
                  {state.tab === 'plans' && allowed('plans.write') && (
                    <button className="btn-primary" disabled={busy} onClick={() => open('plan.create', null)}>
                      {a.createPlan}
                    </button>
                  )}
                </div>
                {state.tab === 'subscriptions' && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={a.filterLabel}>
                    {adminFilters.map(f => (
                      <button
                        key={f || 'all'}
                        type="button"
                        aria-pressed={filter === f}
                        disabled={busy}
                        className={`min-h-10 rounded-full border px-4 text-sm font-bold transition ${filter === f ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
                        onClick={() => load('subscriptions', 1, appliedQ, f)}
                      >
                        {a.filters[f]}
                      </button>
                    ))}
                  </div>
                )}
                {state.tab === 'payments' && (
                  <p className="text-sm leading-7 text-muted-foreground">{a.paymentsHint}</p>
                )}
                {state.tab === 'flags' && (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-4 text-sm leading-7">
                    {a.flagsHint}
                  </p>
                )}
                {busy ? (
                  <div className="panel space-y-3 p-5" role="status">
                    <p>{a.loading}</p>
                    {[1, 2, 3].map(n => (
                      <div key={n} className="h-10 animate-pulse rounded-xl bg-muted" />
                    ))}
                  </div>
                ) : !state.rows.length ? (
                  <p className="panel p-6 text-sm">{a.empty}</p>
                ) : (
                  <div className="panel max-w-full overflow-x-auto">
                    <table className="admin-table w-full text-right text-sm" aria-label={a.tabs[state.tab]}>
                      <thead className="bg-muted">
                        <tr>
                          {columns[state.tab]?.map(([k, label]) => (
                            <th key={k} className="whitespace-nowrap px-4 py-3" scope="col">
                              {label}
                            </th>
                          ))}
                          {state.tab !== 'payments' && (
                            <th className="px-4 py-3" scope="col">
                              <span className="sr-only">{a.action}</span>
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {state.rows.map(row => (
                          <tr key={row.id} className="border-t border-border">
                            {columns[state.tab]?.map(([k, label]) => (
                              <td key={k} data-label={label} className="min-w-28 max-w-xs px-4 py-3 align-top">
                                {cell(row, k)}
                              </td>
                            ))}
                            {state.tab !== 'payments' && (
                              <td className="admin-actions px-4 py-3 align-top">
                                <div className="flex flex-wrap gap-2">
                                  {rowButtons(row).map(b => (
                                    <button
                                      key={b.label}
                                      disabled={busy}
                                      className={`${b.tone === 'primary' ? 'btn-primary' : 'btn-secondary'} whitespace-nowrap ${b.tone === 'danger' ? 'text-red-600 dark:text-red-300' : ''}`}
                                      onClick={b.run}
                                    >
                                      {b.label}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {state.total > 25 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <p>
                      {a.total}: {number(state.total)} · {a.page}: {number(state.page)}
                    </p>
                    <div className="flex gap-2">
                      <button
                        className="btn-secondary"
                        disabled={busy || state.page <= 1}
                        onClick={() => load(state.tab, state.page - 1)}
                      >
                        {a.previous}
                      </button>
                      <button
                        className="btn-secondary"
                        disabled={busy || state.page * 25 >= state.total}
                        onClick={() => load(state.tab, state.page + 1)}
                      >
                        {a.next}
                      </button>
                    </div>
                  </div>
                ) : (
                  state.total > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {a.total}: {number(state.total)}
                    </p>
                  )
                )}
              </Advanced>
            )}
            {editor && (
              <AdminEditor
                key={editor.operationId}
                editor={editor}
                busy={busy}
                serverError={error}
                onClose={() => setEditor(null)}
                onSubmit={save}
              />
            )}
            {audit && <AuditDetails row={audit} onClose={() => setAudit(null)} />}
            {details && <PlanDetails plan={details} onClose={() => setDetails(null)} />}
          </main>
        )}
      </div>
    </div>
  );
}
const tabIcons: Record<AdminTab, LucideIcon> = {
  overview: LayoutDashboard,
  users: Users,
  workspaces: School,
  plans: Tags,
  subscriptions: CreditCard,
  payments: Receipt,
  audit: History,
  flags: ToggleRight,
  support: Info,
};
// On the plans tab the raw rows (old plans, monthly and yearly apart) sit under the plan cards, folded.
function Advanced({on, children}: {on: boolean; children: React.ReactNode}) {
  if (!on) return <>{children}</>;
  return (
    <details className="panel space-y-4 p-4">
      <summary className="cursor-pointer text-sm font-bold">{ar.planCatalog.advanced}</summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}
function TargetSummary({action, row}: {action: AdminCommand['action']; row: AdminRow}) {
  if (action === 'flag.update') {
    const f = row as AdminFlag;
    return (
      <p className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-4 text-sm font-bold">
        <StatusBadge status={f.enabled ? 'active' : 'suspended'} label={f.enabled ? a.enabled : a.disabled} />
        {f.enabled ? a.flagOn : a.flagOff}
      </p>
    );
  }
  const r = row as Partial<AdminUser & AdminWorkspace & AdminSubscription>;
  const person = action === 'user.status' ? {name: r.name, email: r.email} : {name: r.ownerName, email: r.ownerEmail};
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-4 text-sm">
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">{a.target}</p>
        <Person name={person.name} email={person.email} />
        {action !== 'user.status' && (
          <p className="text-xs text-muted-foreground">
            <bdi>{r.schoolName || r.workspaceName || r.name}</bdi>
          </p>
        )}
      </div>
      {r.status && (
        <div className="space-y-1 text-left">
          <StatusBadge status={r.status} />
          {r.planName && <p className="text-xs">{r.planName}</p>}
          {r.endsAt && <Remaining endsAt={r.endsAt} />}
        </div>
      )}
    </div>
  );
}
function AuditDetails({row, onClose}: {row: AdminAudit; onClose: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={a.details}
      onCancel={onClose}
      className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground backdrop:bg-black/45"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{a.details}</h2>
        <button className="icon-button" aria-label={a.close} onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <dl className="my-5 grid gap-3 text-sm sm:grid-cols-2">
        {[
          [a.action, a.actionNames[row.action] ?? row.action],
          [a.actor, row.actorName],
          [a.createdAt, date(row.createdAt)],
          [a.reason, row.reason],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <details className="rounded-xl border border-border p-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">{a.technical}</summary>
        <p className="mt-2 break-all text-xs">
          {a.operation}: <bdi dir="ltr">{row.operationId}</bdi>
        </p>
        <pre dir="ltr" className="mt-2 overflow-auto rounded-xl bg-muted p-4 text-xs">
          {JSON.stringify(row.metadata, null, 2)}
        </pre>
      </details>
    </dialog>
  );
}
function PlanDetails({plan, onClose}: {plan: AdminPlan; onClose: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={a.planDetails}
      onCancel={onClose}
      className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-6 text-foreground backdrop:bg-black/45"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{plan.name}</h2>
        <button className="icon-button" aria-label={a.close} onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <dl className="my-5 space-y-3 text-sm">
        {limitKeys.map(k => (
          <div key={k}>
            {limitNames[k]}:{' '}
            {plan.limits[k] === null || plan.limits[k] === undefined ? a.unconfiguredLimit : number(plan.limits[k])}
          </div>
        ))}
        {featureKeys.map(k => (
          <div key={k}>
            {featureNames[k]}: {plan.features[k] ? a.enabled : a.disabled}
          </div>
        ))}
        <div>
          {a.version}: {number(plan.version)}
        </div>
      </dl>
    </dialog>
  );
}
type Go = (tab: AdminTab, query?: string, status?: AdminFilter) => void;
function Overview({
  overview,
  busy,
  can,
  go,
}: {
  overview: AdminOverview;
  busy: boolean;
  can: (tab: AdminTab) => boolean;
  go: Go;
}) {
  const cards: {
    key: keyof typeof a.overviewLabels;
    icon: LucideIcon;
    tone: string;
    tab: AdminTab;
    filter?: AdminFilter;
  }[] = [
    {key: 'users', icon: Users, tone: 'text-primary', tab: 'users'},
    {key: 'workspaces', icon: School, tone: 'text-primary', tab: 'workspaces'},
    {key: 'newThisWeek', icon: Sparkles, tone: 'text-violet-600 dark:text-violet-300', tab: 'workspaces'},
    {
      key: 'trialSubscriptions',
      icon: Hourglass,
      tone: 'text-sky-600 dark:text-sky-300',
      tab: 'subscriptions',
      filter: 'trialing',
    },
    {
      key: 'activeSubscriptions',
      icon: CircleCheck,
      tone: 'text-emerald-600 dark:text-emerald-300',
      tab: 'subscriptions',
      filter: 'active',
    },
    {
      key: 'expiredSubscriptions',
      icon: CircleX,
      tone: 'text-red-600 dark:text-red-300',
      tab: 'subscriptions',
      filter: 'expired',
    },
    {key: 'suspendedUsers', icon: UserX, tone: 'text-amber-600 dark:text-amber-300', tab: 'users'},
    {key: 'suspendedWorkspaces', icon: Ban, tone: 'text-amber-600 dark:text-amber-300', tab: 'workspaces'},
  ];
  const ending = overview.endingSoon ?? [],
    recent = overview.recentWorkspaces ?? [];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({key, icon: Icon, tone, tab, filter}) => (
          <button
            key={key}
            type="button"
            disabled={busy || !can(tab)}
            onClick={() => go(tab, '', filter)}
            className="panel flex flex-col items-start gap-3 p-4 text-right transition hover:border-primary/50 hover:shadow-md disabled:cursor-default disabled:hover:shadow-none sm:p-5"
          >
            <Icon className={`size-6 ${tone}`} />
            <span className="text-3xl font-bold">{number(overview[key] ?? 0)}</span>
            <span className="text-sm leading-6 text-muted-foreground">{a.overviewLabels[key]}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-5" aria-labelledby="ending-soon">
          <h3 id="ending-soon" className="flex items-center gap-2 font-bold">
            <Hourglass className="size-5 text-amber-600 dark:text-amber-300" />
            {a.endingSoonTitle}
          </h3>
          <p className="mt-1 text-sm leading-7 text-muted-foreground">{a.endingSoonHint}</p>
          {!ending.length ? (
            <p className="mt-4 rounded-xl bg-muted p-4 text-sm">{a.endingSoonEmpty}</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {ending.map(s => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <Person name={s.ownerName} email={s.ownerEmail} />
                    <p className="text-xs text-muted-foreground">
                      <bdi>{s.schoolName || s.workspaceName}</bdi> · {s.planName}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={s.status} />
                    <Remaining endsAt={s.endsAt} />
                    {can('subscriptions') && (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => go('subscriptions', s.ownerEmail || s.ownerName || s.workspaceName)}
                      >
                        {a.open}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel p-5" aria-labelledby="recent-schools">
          <h3 id="recent-schools" className="flex items-center gap-2 font-bold">
            <School className="size-5 text-primary" />
            {a.recentTitle}
          </h3>
          {!recent.length ? (
            <p className="mt-4 rounded-xl bg-muted p-4 text-sm">{a.recentEmpty}</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {recent.map(w => (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-bold">
                      <bdi>{w.schoolName || w.name}</bdi>
                    </p>
                    <Person name={w.ownerName} email={w.ownerEmail} />
                  </div>
                  <div className="text-left text-xs leading-6 text-muted-foreground">
                    <p>{w.planName ?? a.noPlan}</p>
                    <p>
                      {a.students}: {number(w.students)} · {date(w.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
