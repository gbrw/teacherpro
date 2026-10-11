import {featureKeys, type FeatureKey, type LimitKey} from './billing';
import {billingPeriods} from './subscription-policy';

// Three plans, each with its own features and limits, each sold for 1, 3, 6 or 12 months.
// In the database every plan-and-duration is one row coded `<tier>_<months>m` (e.g. basic_3m); prices and limits
// below are the initial catalogue and can be changed later from the central admin panel.
export const tierKeys = ['basic', 'plus', 'pro'] as const;
export type TierKey = (typeof tierKeys)[number];
export type Period = (typeof billingPeriods)[number];

export type Tier = {
  key: TierKey;
  name: string;
  audience: string;
  highlight: boolean;
  prices: Record<Period, number>;
  features: Record<FeatureKey, boolean>;
  limits: Record<LimitKey, number>;
};

const off = Object.fromEntries(featureKeys.map(k => [k, false])) as Record<FeatureKey, boolean>;
export const tiers: Tier[] = [
  {
    key: 'basic',
    name: 'الباقة الأساسية',
    audience: 'لمدرّس يبدأ بصفوف قليلة',
    highlight: false,
    prices: {1: 5000, 3: 12000, 6: 22000, 12: 40000},
    features: {...off, export_pdf: true, export_excel: true, offline_mode: true, backup_export: true},
    limits: {max_students: 150, max_classes: 5, max_academic_years: 2},
  },
  {
    key: 'plus',
    name: 'الباقة المتقدمة',
    audience: 'لمدرّس متعدد الصفوف والمدارس',
    highlight: true,
    prices: {1: 8000, 3: 20000, 6: 38000, 12: 70000},
    features: {
      ...off,
      export_pdf: true,
      export_excel: true,
      offline_mode: true,
      backup_export: true,
      advanced_reports: true,
      academic_rollover: true,
      exam_designer: true,
    },
    limits: {max_students: 400, max_classes: 15, max_academic_years: 5},
  },
  {
    key: 'pro',
    name: 'الباقة الاحترافية',
    audience: 'لأعداد الطلاب الكبيرة وكل المزايا',
    highlight: false,
    prices: {1: 12000, 3: 30000, 6: 56000, 12: 100000},
    features: Object.fromEntries(featureKeys.map(k => [k, true])) as Record<FeatureKey, boolean>,
    limits: {max_students: 1500, max_classes: 40, max_academic_years: 10},
  },
];

export const periodNames: Record<Period, string> = {1: 'شهر', 3: '3 أشهر', 6: '6 أشهر', 12: 'سنة'};
export const planCode = (tier: TierKey, months: Period) => `${tier}_${months}m`;
export function parsePlanCode(code: string): {tier: TierKey; months: Period} | null {
  const m = /^(basic|plus|pro)_(1|3|6|12)m$/.exec(code);
  return m ? {tier: m[1] as TierKey, months: Number(m[2]) as Period} : null;
}
export const planName = (tier: {name: string}, months: Period) => `${tier.name} · ${periodNames[months]}`;
// Saving against paying monthly for the same time, as a whole percentage (0 for the monthly price itself).
export const savingPercent = (prices: Record<Period, number>, months: Period) =>
  Math.max(0, Math.round((1 - prices[months] / (prices[1] * months)) * 100));

// What each feature means for a teacher, in plain words (shown on the pricing cards).
export const featureDescriptions: Record<FeatureKey, string> = {
  export_pdf: 'طباعة التقارير وحفظها PDF',
  export_excel: 'تصدير Excel وCSV',
  offline_mode: 'العمل دون إنترنت',
  backup_export: 'نسخة احتياطية كاملة لبياناتك',
  advanced_reports: 'تقارير الطالب والنتائج والشهري والسنوي والكشف الرسمي',
  academic_rollover: 'ترحيل الطلاب للسنة الجديدة',
  advanced_analytics: 'الإحصائيات المتقدمة وتقرير النجاح والرسوب',
  exam_designer: 'تصميم أوراق الأسئلة الامتحانية وطباعتها',
};
export const tierFeatureOrder: FeatureKey[] = [
  'export_pdf',
  'export_excel',
  'offline_mode',
  'backup_export',
  'advanced_reports',
  'academic_rollover',
  'exam_designer',
  'advanced_analytics',
];

// Public pricing table rows: one per tier, with the published price of each duration (missing durations are absent).
export type PricedTier = Omit<Tier, 'prices'> & {prices: Partial<Record<Period, number>>};

// Groups plan rows (one per tier and duration) into tiers. Features and limits come from the rows, since the admin
// may change them; names and descriptions come from the catalogue. Rows outside the three tiers are ignored.
export function toPricedTiers(
  rows: {
    code: string;
    priceIqd: number | null;
    features: Partial<Record<FeatureKey, boolean | null>>;
    limits: Partial<Record<LimitKey, number | null>>;
  }[]
): PricedTier[] {
  return tiers
    .map(tier => {
      const own = rows.filter(r => parsePlanCode(r.code)?.tier === tier.key && r.priceIqd !== null);
      const sample = own[0];
      return {
        ...tier,
        prices: Object.fromEntries(own.map(r => [parsePlanCode(r.code)!.months, r.priceIqd!])),
        features: sample
          ? (Object.fromEntries(featureKeys.map(k => [k, sample.features[k] === true])) as Record<FeatureKey, boolean>)
          : tier.features,
        limits: sample
          ? (Object.fromEntries(
              (Object.keys(tier.limits) as LimitKey[]).map(k => [k, sample.limits[k] ?? tier.limits[k]])
            ) as Record<LimitKey, number>)
          : tier.limits,
      };
    })
    .filter(t => Object.keys(t.prices).length);
}
