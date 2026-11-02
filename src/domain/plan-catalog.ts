import {z} from 'zod';
import {featureKeys, limitKeys, type FeatureKey, type LimitKey} from './billing';

// The plans as the admin edits them (migration 0056): one card per plan; a paid plan's monthly and yearly rows are saved
// together. The database validates everything again; this schema only rejects obvious mistakes before sending.
export const catalogTiers = ['free', 'trial', 'grades', 'exams', 'pro'] as const;
export type CatalogTierKey = (typeof catalogTiers)[number];
export const paidTiers: CatalogTierKey[] = ['grades', 'exams', 'pro'];
export type CatalogPeriod = {price: number | null; published: boolean};
export type CatalogTier = {
  tier: CatalogTierKey;
  name: string;
  tagline: string;
  highlight: boolean;
  version: number;
  maxSections: number | null;
  periods: Partial<Record<'1' | '12', CatalogPeriod>>;
  features: Partial<Record<FeatureKey, boolean>>;
  limits: Partial<Record<LimitKey, number>>;
  schools: number;
};

const period = z.object({price: z.int().min(1).max(100_000_000), published: z.boolean()}).strict();
export const tierSaveSchema = z
  .object({
    operationId: z.uuid(),
    tier: z.enum(catalogTiers),
    baseVersion: z.int().positive(),
    name: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .refine(s => !/ · (شهري|سنوي)$/.test(s)),
    tagline: z.string().trim().max(150),
    highlight: z.boolean(),
    maxSections: z.int().min(1).max(1000),
    features: z
      .object(Object.fromEntries(featureKeys.map(k => [k, z.boolean()])) as Record<FeatureKey, z.ZodBoolean>)
      .strict(),
    limits: z
      .object(Object.fromEntries(limitKeys.map(k => [k, z.int().min(1).max(1_000_000)])) as Record<LimitKey, z.ZodInt>)
      .strict(),
    periods: z.union([z.object({'1': period, '12': period}).strict(), z.object({}).strict()]),
    reason: z.string().trim().min(5).max(500),
  })
  .strict()
  .refine(c => paidTiers.includes(c.tier) === Object.keys(c.periods).length > 0);
export type TierSave = z.infer<typeof tierSaveSchema>;

// The plans stack: each paid plan should include everything in the one below it and allow at least as much.
// Returns plain-language warnings for the editor; nothing is blocked.
export function stackingWarnings(tiers: CatalogTier[], names: Record<FeatureKey, string>): string[] {
  const order: CatalogTierKey[] = ['free', 'grades', 'exams', 'pro'];
  const byKey = new Map(tiers.map(t => [t.tier, t]));
  const out: string[] = [];
  for (let i = 1; i < order.length; i++) {
    const low = byKey.get(order[i - 1]),
      high = byKey.get(order[i]);
    if (!low || !high) continue;
    for (const k of featureKeys)
      if (low.features[k] && !high.features[k])
        out.push(`«${high.name}» لا تشمل «${names[k]}» الموجودة في «${low.name}».`);
    if ((high.maxSections ?? 0) < (low.maxSections ?? 0)) out.push(`حد الشعب في «${high.name}» أقل من «${low.name}».`);
    const lowPrice = low.periods['1']?.price,
      highPrice = high.periods['1']?.price;
    if (lowPrice && highPrice && highPrice < lowPrice) out.push(`سعر «${high.name}» الشهري أقل من «${low.name}».`);
  }
  return out;
}
