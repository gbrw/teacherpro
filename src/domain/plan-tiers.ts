import {featureKeys, type FeatureKey, type LimitKey} from './billing';
import {billingPeriods} from './subscription-policy';

// FREE plus three paid plans (2026-11 plan), each sold monthly or yearly. In the database every paid plan-and-duration
// is one row coded `<tier>_<months>m` (e.g. grades_12m); FREE is the row `free`, never sold. Prices below are the
// initial catalogue (still to be confirmed by the market) and can be changed from the admin panel.
export const tierKeys = ['grades', 'exams', 'pro'] as const;
export type TierKey = (typeof tierKeys)[number];
export type Period = (typeof billingPeriods)[number];
// Active sections allowed on each plan (its «max_classes» limit); the plans stack, so each allows more than the one
// below. sectionLimit is FREE's value, also the platform fallback (platform_limits.max_active_sections).
export const sectionLimits = {free: 10, grades: 15, exams: 20, pro: 30} as const;
export const sectionLimit = sectionLimits.free;

export type Tier = {
  key: TierKey;
  name: string;
  audience: string;
  highlight: boolean;
  prices: Record<Period, number>;
  features: Record<FeatureKey, boolean>;
  limits: Record<LimitKey, number>;
  // Active sections allowed (subscription_plans.max_sections).
  sections: number;
};
// FREE as shown on the pricing page; the admin can change its name, description and section limit.
export type FreeCard = {name: string; tagline: string; sections: number};
export const freeCard: FreeCard = {name: 'المجانية', tagline: 'دائمة، لكل مدرّس', sections: sectionLimits.free};
// Drops « · شهري» / « · سنوي» from a plan row's name.
export const tierName = (name: string) => name.replace(/ · (شهري|سنوي)$/, '');

const off = Object.fromEntries(featureKeys.map(k => [k, false])) as Record<FeatureKey, boolean>;
const base = {
  ...off,
  export_pdf: true,
  export_excel: true,
  offline_mode: true,
  backup_export: true,
  academic_rollover: true,
};
const limits = (sections: number) => ({max_students: 1000, max_classes: sections, max_academic_years: 50});
// What FREE always includes; shown as the first card.
export const freeFeatures: Record<FeatureKey, boolean> = base;
export const tiers: Tier[] = [
  {
    key: 'grades',
    name: 'الدرجات',
    audience: 'الدرجات والمعدلات والكشوف',
    highlight: false,
    prices: {1: 5000, 12: 45000},
    features: {...base, grades: true, advanced_reports: true, advanced_analytics: true},
    limits: limits(sectionLimits.grades),
    sections: sectionLimits.grades,
  },
  {
    key: 'exams',
    name: 'الامتحانات',
    audience: 'كل ما في الدرجات، مع الامتحانات والاختبارات',
    highlight: false,
    prices: {1: 7000, 12: 60000},
    features: {...base, grades: true, advanced_reports: true, advanced_analytics: true, exam_designer: true},
    limits: limits(sectionLimits.exams),
    sections: sectionLimits.exams,
  },
  {
    key: 'pro',
    name: 'الشاملة PRO',
    audience: 'كل المزايا مع الذكاء الاصطناعي',
    highlight: true,
    prices: {1: 12000, 12: 100000},
    features: Object.fromEntries(featureKeys.map(k => [k, true])) as Record<FeatureKey, boolean>,
    limits: limits(sectionLimits.pro),
    sections: sectionLimits.pro,
  },
];

export const periodNames: Record<Period, string> = {1: 'شهر', 12: 'سنة'};
export const planCode = (tier: TierKey, months: Period) => `${tier}_${months}m`;
export function parsePlanCode(code: string): {tier: TierKey; months: Period} | null {
  const m = /^(grades|exams|pro)_(1|12)m$/.exec(code);
  return m ? {tier: m[1] as TierKey, months: Number(m[2]) as Period} : null;
}
export const planName = (tier: {name: string}, months: Period) => `${tier.name} · ${months === 12 ? 'سنوي' : 'شهري'}`;
// Saving against paying monthly for the same time, as a whole percentage (0 for the monthly price itself).
export const savingPercent = (prices: Record<Period, number>, months: Period) =>
  Math.max(0, Math.round((1 - prices[months] / (prices[1] * months)) * 100));
// The same saving in dinars.
export const savingAmount = (prices: Record<Period, number>, months: Period) =>
  Math.max(0, prices[1] * months - prices[months]);

// What each feature means for a teacher, in plain words (shown on the pricing cards).
export const featureDescriptions: Record<FeatureKey, string> = {
  export_pdf: 'طباعة التقارير وحفظها PDF',
  export_excel: 'تصدير Excel وCSV',
  offline_mode: 'العمل دون إنترنت',
  backup_export: 'نسخة احتياطية كاملة لبياناتك',
  academic_rollover: 'ترحيل الطلاب للسنة الجديدة',
  grades: 'الدرجات اليومية والشهرية والفصلية والمعدلات',
  advanced_reports: 'الكشوف الرسمية وتقارير الطالب والنتائج',
  advanced_analytics: 'الإحصائيات وتقرير النجاح والرسوب',
  exam_designer: 'منشئ الأسئلة وطباعة الامتحانات',
  ai: 'الذكاء الاصطناعي: اسأل مسار، وتلخيص الملفات وحلّها',
};
export const tierFeatureOrder: FeatureKey[] = [
  'grades',
  'advanced_reports',
  'advanced_analytics',
  'exam_designer',
  'ai',
];
// Always included, on every plan including FREE.
export const freeIncludes = [
  'إدارة الطلاب والصفوف والشعب',
  'الحضور والغياب وتقاريره',
  'استيراد الطلاب من Excel',
  'طباعة PDF وتصدير Excel',
  'العمل دون إنترنت',
];

// Public pricing table rows: one per tier, with the published price of each duration (missing durations are absent).
export type PricedTier = Omit<Tier, 'prices'> & {prices: Partial<Record<Period, number>>};

// Groups plan rows (one per tier and duration) into tiers. Everything the admin edits (name, description, badge, prices,
// features, limits, sections) comes from the rows; the catalogue fills what a row does not carry. Rows outside the three
// tiers are ignored.
export type PlanRow = {
  code: string;
  priceIqd: number | null;
  features: Partial<Record<FeatureKey, boolean | null>>;
  limits: Partial<Record<LimitKey, number | null>>;
  name?: string | null;
  tagline?: string | null;
  highlight?: boolean | null;
  maxSections?: number | null;
};
export function toPricedTiers(rows: PlanRow[]): PricedTier[] {
  return tiers
    .map(tier => {
      const own = rows.filter(r => parsePlanCode(r.code)?.tier === tier.key && r.priceIqd !== null);
      const sample = own[0];
      return {
        ...tier,
        name: sample?.name ? tierName(sample.name) : tier.name,
        audience: sample?.tagline ?? tier.audience,
        highlight: sample?.highlight ?? tier.highlight,
        sections: sample?.maxSections ?? tier.sections,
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
