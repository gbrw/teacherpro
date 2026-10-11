'use client';
import {useState, type ReactNode} from 'react';
import Link from 'next/link';
import {Check, Minus} from 'lucide-react';
import {limitNames} from '@/domain/billing';
import {formatNumber} from '@/lib/digits';
import {useDigits} from './digits-provider';
import {billingPeriods} from '@/domain/subscription-policy';
import {
  featureDescriptions,
  periodNames,
  planName,
  savingPercent,
  tierFeatureOrder,
  type Period,
  type PricedTier,
} from '@/domain/plan-tiers';

// Three plan cards with a duration switch. `cta` renders each card's action (e.g. a WhatsApp request);
// without it the card links to `ctaHref`.
export function PricingTable({
  tiers,
  cta,
  ctaHref = '/register',
  ctaLabel = 'ابدأ تجربتك المجانية',
  current,
}: {
  tiers: PricedTier[];
  cta?: (tier: PricedTier, months: Period) => ReactNode;
  ctaHref?: string;
  ctaLabel?: string;
  current?: string;
}) {
  const digits = useDigits();
  const number = (v: number) => formatNumber(v, digits);
  const periods = billingPeriods.filter(p => tiers.some(t => t.prices[p] !== undefined));
  const [months, setMonths] = useState<Period>(periods.includes(1) ? 1 : (periods[0] ?? 1));
  if (!tiers.length) return null;
  const bestSaving = (p: Period) =>
    Math.max(
      ...tiers.map(t => (t.prices[1] && t.prices[p] ? savingPercent(t.prices as Record<Period, number>, p) : 0))
    );
  return (
    <div>
      <div className="mb-8 flex justify-center">
        <div
          role="radiogroup"
          aria-label="مدة الاشتراك"
          className="inline-grid grid-cols-4 gap-1 rounded-2xl border border-border bg-card p-1"
        >
          {periods.map(p => {
            const saving = bestSaving(p);
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={months === p}
                onClick={() => setMonths(p)}
                className={`min-h-12 rounded-xl px-3 text-sm font-semibold sm:px-5 ${months === p ? 'bg-primary text-white' : 'hover:bg-muted'}`}
              >
                {periodNames[p]}
                {saving > 0 && (
                  <span
                    className={`block text-[11px] font-normal ${months === p ? 'text-white/85' : 'text-emerald-700 dark:text-emerald-400'}`}
                  >
                    وفّر حتى {number(saving)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        {tiers.map(t => {
          const price = t.prices[months];
          const saving = price && t.prices[1] ? savingPercent(t.prices as Record<Period, number>, months) : 0;
          return (
            <article
              key={t.key}
              aria-label={t.name}
              className={`relative flex flex-col rounded-3xl border bg-card p-6 sm:p-7 ${t.highlight ? 'border-primary shadow-lg shadow-primary/10' : 'border-border'}`}
            >
              {t.highlight && (
                <span className="absolute -top-3 start-6 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white">
                  الأكثر اختيارًا
                </span>
              )}
              <h3 className="text-xl font-bold">{t.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{t.audience}</p>
              <div className="my-6">
                {price === undefined ? (
                  <p className="text-sm text-muted-foreground">غير متاحة لهذه المدة</p>
                ) : (
                  <>
                    <p className="text-4xl font-extrabold tracking-tight">
                      {number(price)} <span className="text-base font-semibold text-muted-foreground">د.ع</span>
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      لمدة {periodNames[months]}
                      {months > 1 && <> · ≈ {number(Math.round(price / months / 250) * 250)} د.ع شهريًا</>}
                    </p>
                    {saving > 0 && (
                      <p className="mt-2 inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                        توفير {number(saving)}% مقارنة بالدفع الشهري
                      </p>
                    )}
                  </>
                )}
              </div>
              <ul className="mb-5 space-y-2 border-y border-border py-5 text-sm">
                {(['max_students', 'max_classes', 'max_academic_years'] as const).map(k => (
                  <li key={k} className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{limitNames[k]}</span>
                    <b>حتى {number(t.limits[k])}</b>
                  </li>
                ))}
              </ul>
              <ul className="mb-7 flex-1 space-y-3 text-sm">
                {tierFeatureOrder.map(k => (
                  <li key={k} className={`flex items-start gap-2 ${t.features[k] ? '' : 'text-muted-foreground'}`}>
                    {t.features[k] ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="متاح" />
                    ) : (
                      <Minus className="mt-0.5 size-4 shrink-0" aria-label="غير متاح" />
                    )}
                    <span className={t.features[k] ? '' : 'line-through decoration-1'}>{featureDescriptions[k]}</span>
                  </li>
                ))}
              </ul>
              {current && price !== undefined && current === planName(t, months) ? (
                <p className="rounded-xl bg-muted p-3 text-center text-sm font-semibold">باقتك الحالية</p>
              ) : cta ? (
                price !== undefined && cta(t, months)
              ) : (
                <Link href={ctaHref} className={t.highlight ? 'btn-primary' : 'btn-secondary'}>
                  {ctaLabel}
                </Link>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
