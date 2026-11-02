import {z} from 'zod';
import {AcademicError} from './academic';
import {billingPeriods} from './subscription-policy';

export const featureKeys = [
  'export_pdf',
  'export_excel',
  'advanced_reports',
  'academic_rollover',
  'offline_mode',
  'backup_export',
  'advanced_analytics',
  'exam_designer',
  'grades',
  'ai',
] as const;
export type FeatureKey = (typeof featureKeys)[number];
export const limitKeys = ['max_students', 'max_classes', 'max_academic_years'] as const;
export type LimitKey = (typeof limitKeys)[number];
// canceledAt: renewal stopped; the current period stays usable until endsAt. Status 'canceled' remains only for legacy rows.
export type Entitlements = {
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
  endsAt: string;
  canceledAt?: string | null;
  features: Record<FeatureKey, boolean>;
  limits: Record<LimitKey, number | null>;
  // From migration 0045: the plan's code and the active-section count against the platform limit.
  plan?: {
    planCode: string;
    planName: string;
    free: boolean;
    ai: 'pro' | 'legacy' | null;
    sectionLimit: number | null;
    activeSections: number;
  } | null;
};
export const featureNames: Record<FeatureKey, string> = {
  export_pdf: 'طباعة وحفظ PDF',
  export_excel: 'تصدير Excel وCSV',
  advanced_reports: 'التقارير المتقدمة',
  academic_rollover: 'الترحيل الأكاديمي',
  offline_mode: 'العمل دون إنترنت',
  backup_export: 'تصدير نسخة احتياطية',
  advanced_analytics: 'الإحصائيات المتقدمة',
  exam_designer: 'تصميم الأسئلة الامتحانية',
  grades: 'الدرجات والمعدلات والكشوف',
  ai: 'خدمات الذكاء الاصطناعي',
};
export const limitNames: Record<LimitKey, string> = {
  max_students: 'الطلاب',
  max_classes: 'الصفوف',
  max_academic_years: 'السنوات الدراسية',
};
export const statusNames: Record<Entitlements['status'], string> = {
  trialing: 'تجريبي',
  active: 'نشط',
  past_due: 'متأخر السداد',
  canceled: 'ملغى',
  expired: 'منتهي',
};
export function requireFeature(e: Entitlements, key: FeatureKey, now = Date.now()) {
  if (
    !['trialing', 'active'].includes(e.status) ||
    !Number.isFinite(Date.parse(e.endsAt)) ||
    Date.parse(e.endsAt) <= now
  )
    throw new AcademicError('SUBSCRIPTION_READ_ONLY');
  if (e.features[key] !== true) throw new AcademicError('FEATURE_NOT_ENABLED');
}
export function requireReportFeatures(e: Entitlements, format: 'csv' | 'xlsx' | 'print', kind: string) {
  requireFeature(e, format === 'print' ? 'export_pdf' : 'export_excel');
  if (['student', 'monthly', 'results', 'year', 'official'].includes(kind)) requireFeature(e, 'advanced_reports');
  if (kind === 'passFail') requireFeature(e, 'advanced_analytics');
}
const features = z
  .object(Object.fromEntries(featureKeys.map(k => [k, z.boolean()])) as Record<FeatureKey, z.ZodBoolean>)
  .strict();
const limits = z
  .object({
    max_students: z.int().min(0).max(1000000),
    max_classes: z.int().min(0).max(1000000),
    max_academic_years: z.int().min(0).max(1000000),
  })
  .strict();
export const planConfigSchema = z
  .object({
    code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    name: z.string().trim().min(2).max(100),
    priceIqd: z.int().min(1).max(100000000),
    periodMonths: z.union(billingPeriods.map(v => z.literal(v))),
    published: z.boolean(),
    features,
    limits,
  })
  .strict();
export type Plan = {
  id: string;
  code: string;
  name: string;
  priceIqd: number | null;
  periodMonths: number | null;
  features: Record<FeatureKey, boolean>;
  limits: Record<LimitKey, number | null>;
  tagline?: string | null;
  highlight?: boolean | null;
  maxSections?: number | null;
};
export type Checkout = {
  id: string;
  planName: string;
  amountIqd: number;
  periodMonths: number;
  status: 'creating' | 'pending' | 'verified' | 'failed';
  url: string | null;
  createdAt: string;
  verifiedAt: string | null;
  environment: 'test';
};
export type BillingSnapshot = {
  workspace: {id: string; name: string; schoolName: string; role: 'owner' | 'admin' | 'teacher'; version: number};
  subscription: {id: string; version: number; planName: string; entitlements: Entitlements};
  usage: Record<LimitKey, number>;
  plans: Plan[];
  checkouts: Checkout[];
  providerReady: boolean;
};
export const billingCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('checkout.create'),
      workspaceId: z.uuid(),
      workspaceVersion: z.int().positive(),
      operationId: z.uuid(),
      planId: z.uuid(),
    })
    .strict(),
  z.object({action: z.literal('checkout.verify'), workspaceId: z.uuid(), checkoutId: z.uuid()}).strict(),
  z
    .object({
      action: z.literal('subscription.cancel'),
      workspaceId: z.uuid(),
      workspaceVersion: z.int().positive(),
      operationId: z.uuid(),
      subscriptionVersion: z.int().positive(),
      reason: z.string().trim().min(5).max(500),
    })
    .strict(),
]);
export type BillingCommand = z.infer<typeof billingCommandSchema>;
