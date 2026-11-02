'use client';
import {useState, type ReactNode} from 'react';
import Link from 'next/link';
import {Check, Minus} from 'lucide-react';
import {formatNumber} from '@/lib/digits';
import {useDigits} from './digits-provider';
import {billingPeriods} from '@/domain/subscription-policy';
import {
  featureDescriptions,
  freeIncludes,
  periodNames,
  planName,
  savingAmount,
  savingPercent,
  freeCard,
  tierFeatureOrder,
  type Period,
  type FreeCard,
  type PricedTier,
} from '@/domain/plan-tiers';

// FREE, then the three paid plans with a monthly/yearly switch. `cta` renders each card's action (e.g. a WhatsApp request);
// without it the card links to `ctaHref`.
export function PricingTable({
  tiers,
  cta,
  ctaHref = '/register',
  ctaLabel = 'ابدأ تجربتك المجانية',
  current,
  showFree = true,
  free = freeCard,
}: {
  tiers: PricedTier[];
  cta?: (tier: PricedTier, months: Period) => ReactNode;
  ctaHref?: string;
  ctaLabel?: string;
  current?: string;
  // The FREE card (hidden where only paid upgrades are offered).
  showFree?: boolean;
  free?: FreeCard;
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
          className="inline-grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1"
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
                {p === 12 ? 'سنوي' : 'شهري'}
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
      <div className={`grid gap-5 sm:grid-cols-2 ${showFree ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {showFree && (
          <article aria-label={free.name} className="flex flex-col rounded-3xl border border-border bg-card p-6 sm:p-7">
            <h3 className="text-xl font-bold">{free.name}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{free.tagline}</p>
            <div className="my-6">
              <p className="text-4xl font-extrabold tracking-tight">
                {number(0)} <span className="text-base font-semibold text-muted-foreground">د.ع</span>
              </p>
              <p className="mt-2 text-sm text-muted-foreground">بلا مدة، ولا تتوقف</p>
            </div>
            <ul className="mb-7 flex-1 space-y-3 border-t border-border pt-5 text-sm">
              {freeIncludes.map(x => (
                <li key={x} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="متاح" />
                  {x}
                </li>
              ))}
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="متاح" />
                حتى {number(free.sections)} شعب نشطة
              </li>
            </ul>
            {!cta && (
              <Link href={ctaHref} className="btn-secondary">
                {ctaLabel}
              </Link>
            )}
          </article>
        )}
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
                        توفّر {number(savingAmount(t.prices as Record<Period, number>, months))} د.ع ({number(saving)}%)
                        مقارنة بالدفع الشهري
                      </p>
                    )}
                  </>
                )}
              </div>
              <p className="mb-5 border-y border-border py-4 text-sm">
                {t.key === 'grades'
                  ? 'كل ما في المجانية'
                  : t.key === 'exams'
                    ? 'كل ما في الدرجات'
                    : 'كل ما في الامتحانات'}
                ، وحتى <b>{number(t.sections)}</b> شعبة نشطة
              </p>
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
