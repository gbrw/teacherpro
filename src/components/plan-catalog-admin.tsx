'use client';
import {useEffect, useState} from 'react';
import {Loader2, Pencil, Star, TriangleAlert} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {formatNumber} from '@/lib/digits';
import {useDigits} from './digits-provider';
import {featureKeys, featureNames, limitKeys, limitNames, type FeatureKey, type LimitKey} from '@/domain/billing';
import {freeFeatures, sectionLimits, tiers as catalogue} from '@/domain/plan-tiers';
import {
  paidTiers,
  stackingWarnings,
  tierSaveSchema,
  type CatalogTier,
  type CatalogTierKey,
  type TierSave,
} from '@/domain/plan-catalog';

const t = ar.planCatalog;

// The demo admin edits a local copy built from the catalogue.
function demoCatalog(): CatalogTier[] {
  const limits = (s: number) => ({max_students: 1000, max_classes: s, max_academic_years: 50});
  return [
    {
      tier: 'free',
      name: 'المجانية',
      tagline: 'دائمة، لكل مدرّس',
      highlight: false,
      version: 1,
      maxSections: sectionLimits.free,
      periods: {},
      features: freeFeatures,
      limits: limits(sectionLimits.free),
      schools: 12,
    },
    {
      tier: 'trial',
      name: 'تجربة مجانية · 30 يومًا',
      tagline: '',
      highlight: false,
      version: 1,
      maxSections: 20,
      periods: {},
      features: {...catalogue[1].features},
      limits: limits(20),
      schools: 4,
    },
    ...catalogue.map(c => ({
      tier: c.key as CatalogTierKey,
      name: c.name,
      tagline: c.audience,
      highlight: c.highlight,
      version: 1,
      maxSections: c.limits.max_classes,
      periods: {'1': {price: c.prices[1], published: true}, '12': {price: c.prices[12], published: true}},
      features: c.features,
      limits: c.limits,
      schools: c.key === 'pro' ? 2 : 1,
    })),
  ];
}

// «الباقات»: one card per plan; editing a card saves the plan's monthly and yearly rows together, with a reason.
export function PlanCatalogAdmin({canWrite, demo}: {canWrite: boolean; demo: boolean}) {
  const [items, setItems] = useState<CatalogTier[] | null>(demo ? demoCatalog() : null),
    [editing, setEditing] = useState<CatalogTierKey | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const load = () =>
    fetch('/api/admin/plans', {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setItems, () => setError(t.error));
  useEffect(() => {
    if (demo) return;
    let alive = true;
    fetch('/api/admin/plans', {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        d => alive && setItems(d),
        () => alive && setError(t.error)
      );
    return () => {
      alive = false;
    };
  }, [demo]);
  const warnings = items ? stackingWarnings(items, featureNames) : [];
  async function save(cmd: TierSave): Promise<boolean> {
    setError('');
    setNotice('');
    if (demo) {
      setItems(list =>
        (list ?? []).map(x =>
          x.tier === cmd.tier
            ? {
                ...x,
                name: cmd.name,
                tagline: cmd.tagline,
                highlight: cmd.highlight,
                maxSections: cmd.maxSections,
                features: cmd.features,
                limits: cmd.limits,
                periods: cmd.periods,
                version: x.version + 1,
              }
            : x
        )
      );
      setNotice(t.saved(cmd.name));
      return true;
    }
    const r = await fetch('/api/admin/plans', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(cmd),
    }).catch(() => null);
    if (r?.ok) {
      const saved: CatalogTier = await r.json();
      setItems(list => (list ?? []).map(x => (x.tier === saved.tier ? saved : x)));
      setNotice(t.saved(saved.name));
      return true;
    }
    const code = r ? ((await r.json().catch(() => null))?.error ?? '') : '';
    if (code === 'VERSION_CONFLICT') {
      setError(t.conflict);
      await load();
      setEditing(null);
    } else setError(code === 'INVALID_INPUT' ? t.invalid : t.error);
    return false;
  }
  return (
    <section aria-labelledby="plan-catalog-title" className="space-y-4">
      <div>
        <h2 id="plan-catalog-title" className="text-lg font-bold">
          {t.title}
        </h2>
        <p className="mt-1 max-w-3xl text-sm leading-7 text-muted-foreground">{t.hint}</p>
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
      {warnings.length > 0 && (
        <div
          role="note"
          aria-label={t.warnings}
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100"
        >
          <p className="flex items-center gap-2 font-bold">
            <TriangleAlert className="size-4" aria-hidden />
            {t.warnings}
          </p>
          <ul className="mt-2 list-disc space-y-1 ps-5">
            {warnings.map(w => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {!items ? (
        <Loader2 className="size-5 animate-spin" aria-label="جارٍ التحميل" />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {items.map(p =>
            editing === p.tier ? (
              <TierEditor
                key={p.tier}
                tier={p}
                onCancel={() => setEditing(null)}
                onSave={save}
                close={() => setEditing(null)}
              />
            ) : (
              <TierCard key={p.tier} tier={p} canWrite={canWrite} onEdit={() => setEditing(p.tier)} />
            )
          )}
        </div>
      )}
    </section>
  );
}

function TierCard({tier: p, canWrite, onEdit}: {tier: CatalogTier; canWrite: boolean; onEdit: () => void}) {
  const paid = paidTiers.includes(p.tier);
  const digits = useDigits();
  const number = (n: number) => formatNumber(n, digits);
  return (
    <article aria-label={p.name} className="panel flex flex-col gap-4 p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{t.tiers[p.tier]}</p>
          <h3 className="flex items-center gap-2 text-lg font-bold">
            {p.name}
            {p.highlight && <Star className="size-4 fill-amber-400 text-amber-500" aria-label="الأكثر اختيارًا" />}
          </h3>
          {p.tagline && <p className="text-sm text-muted-foreground">{p.tagline}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{t.schools(p.schools)}</p>
        </div>
        {canWrite && (
          <button className="btn-secondary gap-2" onClick={onEdit} aria-label={`${t.edit}: ${p.name}`}>
            <Pencil className="size-4" />
            {t.edit}
          </button>
        )}
      </header>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {paid &&
          (['1', '12'] as const).map(k => (
            <div key={k} className="rounded-xl bg-muted p-3">
              <dt className="text-xs text-muted-foreground">{k === '1' ? t.monthly : t.yearly}</dt>
              <dd className="font-bold tabular-nums">
                {p.periods[k]?.price ? `${number(p.periods[k]!.price!)} د.ع` : t.noPrice}
              </dd>
              <dd className="text-xs text-muted-foreground">{p.periods[k]?.published ? t.offered : t.hidden}</dd>
            </div>
          ))}
        <div className="rounded-xl bg-muted p-3">
          <dt className="text-xs text-muted-foreground">{t.sections}</dt>
          <dd className="font-bold tabular-nums">{p.maxSections ? number(p.maxSections) : '—'}</dd>
        </div>
        {limitKeys.map(k => (
          <div key={k} className="rounded-xl bg-muted p-3">
            <dt className="text-xs text-muted-foreground">{limitNames[k]}</dt>
            <dd className="font-bold tabular-nums">{p.limits[k] ? number(p.limits[k]!) : '—'}</dd>
          </div>
        ))}
      </dl>
      <ul className="flex flex-wrap gap-2 text-xs" aria-label={`${t.features}: ${p.name}`}>
        {featureKeys.map(k => (
          <li
            key={k}
            className={`rounded-full px-3 py-1 ${p.features[k] ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100' : 'bg-muted text-muted-foreground line-through'}`}
          >
            {featureNames[k]}
          </li>
        ))}
      </ul>
    </article>
  );
}

function TierEditor({
  tier: p,
  onCancel,
  onSave,
  close,
}: {
  tier: CatalogTier;
  onCancel: () => void;
  onSave: (cmd: TierSave) => Promise<boolean>;
  close: () => void;
}) {
  const paid = paidTiers.includes(p.tier);
  const [name, setName] = useState(p.name),
    [tagline, setTagline] = useState(p.tagline),
    [highlight, setHighlight] = useState(p.highlight),
    [sections, setSections] = useState(String(p.maxSections ?? '')),
    [features, setFeatures] = useState<Record<FeatureKey, boolean>>(
      Object.fromEntries(featureKeys.map(k => [k, !!p.features[k]])) as Record<FeatureKey, boolean>
    ),
    [limits, setLimits] = useState<Record<LimitKey, string>>(
      Object.fromEntries(limitKeys.map(k => [k, String(p.limits[k] ?? '')])) as Record<LimitKey, string>
    ),
    [prices, setPrices] = useState({
      '1': String(p.periods['1']?.price ?? ''),
      '12': String(p.periods['12']?.price ?? ''),
    }),
    [offered, setOffered] = useState({'1': !!p.periods['1']?.published, '12': !!p.periods['12']?.published}),
    [reason, setReason] = useState(''),
    [problem, setProblem] = useState(''),
    [busy, setBusy] = useState(false);
  const label = (s: string) => `${s} · ${p.name}`;
  const monthly = Number(prices['1']),
    yearly = Number(prices['12']);
  const saving = paid && monthly > 0 && yearly > 0 ? Math.round((1 - yearly / (monthly * 12)) * 100) : 0;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setProblem(t.reasonNeeded);
    const cmd = tierSaveSchema.safeParse({
      operationId: crypto.randomUUID(),
      tier: p.tier,
      baseVersion: p.version,
      name,
      tagline,
      highlight: paid ? highlight : false,
      maxSections: Number(sections),
      features,
      limits: Object.fromEntries(limitKeys.map(k => [k, Number(limits[k])])),
      periods: paid
        ? {
            '1': {price: monthly, published: offered['1']},
            '12': {price: yearly, published: offered['12']},
          }
        : {},
      reason,
    });
    if (!cmd.success) return setProblem(t.invalid);
    setProblem('');
    setBusy(true);
    const ok = await onSave(cmd.data);
    setBusy(false);
    if (ok) close();
  }
  return (
    <form
      aria-label={`${t.edit}: ${p.name}`}
      className="panel space-y-5 border-primary p-5 xl:col-span-2"
      onSubmit={e => void submit(e)}
    >
      <header>
        <p className="text-xs text-muted-foreground">{t.tiers[p.tier]}</p>
        <h3 className="text-lg font-bold">
          {t.edit}: {p.name}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">{t.applies(p.schools)}</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          <span>{t.name}</span>
          <input className="control" required maxLength={60} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.tagline}</span>
          <input className="control" maxLength={150} value={tagline} onChange={e => setTagline(e.target.value)} />
        </label>
      </div>
      {paid && (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-bold">{t.price}</legend>
          {(['1', '12'] as const).map(k => (
            <div key={k} className="space-y-2 rounded-xl bg-muted p-3">
              <label className="field">
                <span>{k === '1' ? t.monthly : t.yearly}</span>
                <input
                  className="control"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  aria-label={label(`${t.price} ${k === '1' ? t.monthly : t.yearly}`)}
                  value={prices[k]}
                  onChange={e => setPrices(v => ({...v, [k]: e.target.value}))}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={offered[k]}
                  onChange={e => setOffered(v => ({...v, [k]: e.target.checked}))}
                />
                {t.offered} ({k === '1' ? t.monthly : t.yearly})
              </label>
              {k === '12' && saving > 0 && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">{t.saving(saving)}</p>
              )}
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={highlight} onChange={e => setHighlight(e.target.checked)} />
            {t.highlight}
          </label>
        </fieldset>
      )}
      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <legend className="mb-2 font-bold">{t.limits}</legend>
        <label className="field">
          <span>{t.sections}</span>
          <input
            className="control"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            required
            aria-label={label(t.sections)}
            value={sections}
            onChange={e => setSections(e.target.value)}
          />
        </label>
        {limitKeys.map(k => (
          <label key={k} className="field">
            <span>{limitNames[k]}</span>
            <input
              className="control"
              type="number"
              inputMode="numeric"
              min={1}
              required
              aria-label={label(limitNames[k])}
              value={limits[k]}
              onChange={e => setLimits(v => ({...v, [k]: e.target.value}))}
            />
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-bold">{t.features}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {featureKeys.map(k => (
            <label key={k} className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm">
              <input
                type="checkbox"
                checked={features[k]}
                aria-label={label(featureNames[k])}
                onChange={e => setFeatures(v => ({...v, [k]: e.target.checked}))}
              />
              {featureNames[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>{t.reason}</span>
        <input
          className="control"
          maxLength={500}
          aria-label={label(t.reason)}
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
      </label>
      {problem && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary gap-2" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t.save}
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
