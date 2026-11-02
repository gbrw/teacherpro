import 'server-only';
import {transaction} from './db';
import {readiness} from './config';
import {freeCard, tiers, toPricedTiers, type FreeCard, type PlanRow, type PricedTier} from '@/domain/plan-tiers';

// Published plans grouped into the three tiers, and the FREE card, as the admin set them. Without services the
// catalogue itself is shown.
export async function publicPlans(): Promise<{tiers: PricedTier[]; free: FreeCard}> {
  if (!readiness()) return {tiers, free: freeCard};
  try {
    return await transaction('', async client => {
      const rows = (
        await client.query<PlanRow>(
          `SELECT p.code,p.price_iqd AS "priceIqd",p.name,p.tagline,p.highlight,p.max_sections AS "maxSections",
            COALESCE(jsonb_object_agg(f.feature_key,f.enabled) FILTER (WHERE f.enabled IS NOT NULL),'{}') AS features,
            COALESCE(jsonb_object_agg(f.feature_key,f.limit_value) FILTER (WHERE f.limit_value IS NOT NULL),'{}') AS limits
           FROM subscription_plans p LEFT JOIN plan_features f ON f.plan_id=p.id
           WHERE p.active AND p.published AND p.price_iqd IS NOT NULL AND p.code ~ '^(grades|exams|pro)_(1|12)m$'
           GROUP BY p.id ORDER BY p.period_months`
        )
      ).rows;
      // Readable by anyone since 0056 (policy free_plan_public).
      const f = (
        await client.query<{name: string; tagline: string | null; sections: number | null}>(
          "SELECT name,tagline,max_sections AS sections FROM subscription_plans WHERE code='free'"
        )
      ).rows[0];
      return {
        tiers: toPricedTiers(rows),
        free: f
          ? {name: f.name, tagline: f.tagline ?? freeCard.tagline, sections: f.sections ?? freeCard.sections}
          : freeCard,
      };
    });
  } catch {
    return {tiers: [], free: freeCard};
  }
}
