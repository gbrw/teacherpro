'use client';
import {useEffect, useState} from 'react';
import {Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {LimitKey, PlatformLimits, UsageReport} from '@/server/platform-admin';

const t = ar.platformAdmin;
const keys: LimitKey[] = [
  'max_active_sections',
  'ai_text_monthly',
  'ai_vision_monthly',
  'ai_cost_text_iqd',
  'ai_cost_vision_iqd',
];
const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit'}).format(new Date());
const demoLimits: PlatformLimits = Object.fromEntries(
  keys.map(k => [
    k,
    {
      value: {
        max_active_sections: 10,
        ai_text_monthly: 100,
        ai_vision_monthly: 20,
        ai_cost_text_iqd: 0,
        ai_cost_vision_iqd: 0,
      }[k],
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ])
) as PlatformLimits;
const demoUsage = (month: string): UsageReport => ({
  month,
  costText: 0,
  costVision: 0,
  kinds: {query: 42, summary: 8, generate: 5, roster: 3},
  schools: [{workspaceId: 'demo', name: 'مساحة أحمد', school: 'مدرسة المستقبل', text: 55, vision: 3, cost: 0}],
});
// «الحدود واستهلاك الذكاء الاصطناعي»: the platform limits (with a reason for every change) and the month's AI use.
export function PlatformAdmin({
  canRead,
  canWrite,
  canUsage,
  demo,
}: {
  canRead: boolean;
  canWrite: boolean;
  canUsage: boolean;
  demo: boolean;
}) {
  const [limits, setLimits] = useState<PlatformLimits | null>(demo ? demoLimits : null),
    [drafts, setDrafts] = useState<Partial<Record<LimitKey, string>>>({}),
    [reason, setReason] = useState(''),
    [month, setMonth] = useState(thisMonth()),
    [fetched, setUsage] = useState<UsageReport | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useEffect(() => {
    if (demo || !canRead) return;
    let alive = true;
    fetch('/api/admin/platform?view=limits', {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        d => alive && setLimits(d),
        () => alive && setError(t.error)
      );
    return () => {
      alive = false;
    };
  }, [demo, canRead]);
  useEffect(() => {
    if (!canUsage) return;
    if (demo) return;
    let alive = true;
    fetch(`/api/admin/platform?view=usage&month=${month}`, {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        d => alive && setUsage(d),
        () => alive && setError(t.error)
      );
    return () => {
      alive = false;
    };
  }, [demo, canUsage, month]);
  async function save(key: LimitKey) {
    const value = Number(drafts[key]);
    if (!Number.isInteger(value) || value < 0) return setError(t.invalid);
    if (reason.trim().length < 5) return setError(t.reasonNeeded);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (!demo) {
        const r = await fetch('/api/admin/platform', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({operationId: crypto.randomUUID(), key, value, reason: reason.trim()}),
        });
        if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error?.code ?? '');
      }
      setLimits(l => (l ? {...l, [key]: {value, updatedAt: new Date().toISOString()}} : l));
      setDrafts(d => ({...d, [key]: undefined}));
      setNotice(t.saved);
    } catch (e) {
      setError(e instanceof Error && e.message === 'INVALID_INPUT' ? t.invalid : t.error);
    } finally {
      setBusy(false);
    }
  }
  // The demo shows a fixed example for any month.
  const usage = demo ? demoUsage(month) : fetched;
  const totalText = usage
    ? Object.entries(usage.kinds)
        .filter(([k]) => k !== 'roster')
        .reduce((n, [, v]) => n + v, 0)
    : 0;
  const totalVision = usage?.kinds.roster ?? 0;
  return (
    <div className="space-y-6">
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
      {canRead && (
        <section aria-labelledby="limits-title" className="panel space-y-4 p-5">
          <h2 id="limits-title" className="text-lg font-bold">
            {t.limits}
          </h2>
          <p className="text-sm leading-7 text-muted-foreground">{t.limitsHint}</p>
          {!limits ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <ul className="space-y-3">
                {keys.map(k => (
                  <li key={k} className="flex flex-wrap items-end gap-3 rounded-xl bg-muted p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{t.names[k]}</p>
                      <p className="text-xs text-muted-foreground">{t.hints[k]}</p>
                    </div>
                    <p className="font-bold tabular-nums">{limits[k]?.value}</p>
                    {canWrite && (
                      <>
                        <input
                          className="control w-28"
                          type="number"
                          min={0}
                          aria-label={`${t.newValue}: ${t.names[k]}`}
                          value={drafts[k] ?? ''}
                          onChange={e => setDrafts(d => ({...d, [k]: e.target.value}))}
                        />
                        <button className="btn-secondary" disabled={busy || !drafts[k]} onClick={() => void save(k)}>
                          {t.save}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {canWrite && (
                <label className="field">
                  <span>{t.reason}</span>
                  <input className="control" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
                </label>
              )}
            </>
          )}
        </section>
      )}
      {canUsage && (
        <section aria-labelledby="usage-title" className="panel space-y-4 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="usage-title" className="text-lg font-bold">
              {t.usage}
            </h2>
            <label className="field">
              <span>{t.month}</span>
              <input
                className="control"
                type="month"
                value={month}
                onChange={e => e.target.value && setMonth(e.target.value)}
              />
            </label>
          </div>
          {!usage ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <>
              <dl className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-muted p-3">
                  <dt className="text-xs text-muted-foreground">{t.textRequests}</dt>
                  <dd className="text-xl font-bold tabular-nums">{totalText}</dd>
                </div>
                <div className="rounded-xl bg-muted p-3">
                  <dt className="text-xs text-muted-foreground">{t.visionRequests}</dt>
                  <dd className="text-xl font-bold tabular-nums">{totalVision}</dd>
                </div>
                <div className="rounded-xl bg-muted p-3">
                  <dt className="text-xs text-muted-foreground">{t.estimatedCost}</dt>
                  <dd className="text-xl font-bold tabular-nums">
                    {usage.costText || usage.costVision
                      ? `${(totalText * usage.costText + totalVision * usage.costVision).toLocaleString('ar-IQ')} ${t.iqd}`
                      : t.costUnset}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-muted-foreground">
                {Object.entries(usage.kinds)
                  .map(([k, v]) => `${(t.kinds as Record<string, string>)[k] ?? k}: ${v}`)
                  .join(' · ') || t.none}
              </p>
              {usage.schools.length > 0 && (
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.school}>
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground">
                        <th scope="col" className="p-2 text-start">
                          {t.school}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {t.textRequests}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {t.visionRequests}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {t.estimatedCost}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {usage.schools.map(s => (
                        <tr key={s.workspaceId} className="border-t border-border">
                          <td className="p-2">
                            {s.school}
                            <span className="block text-xs text-muted-foreground">{s.name}</span>
                          </td>
                          <td className="p-2 tabular-nums">{s.text}</td>
                          <td className="p-2 tabular-nums">{s.vision}</td>
                          <td className="p-2 tabular-nums">
                            {s.cost ? `${s.cost.toLocaleString('ar-IQ')} ${t.iqd}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
