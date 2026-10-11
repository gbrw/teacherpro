import 'server-only';
import {transaction} from './db';
import {readiness} from './config';
import {tiers, toPricedTiers, type PricedTier} from '@/domain/plan-tiers';

// Published plans grouped into the three tiers. Without services the catalogue itself is shown.
export async function publicPlans(): Promise<PricedTier[]> {
  if (!readiness()) return tiers;
  try {
    const rows = await transaction(
      '',
      async client =>
        (
          await client.query<{
            code: string;
            priceIqd: number;
            features: Record<string, boolean | null>;
            limits: Record<string, number | null>;
          }>(
            `SELECT p.code,p.price_iqd AS "priceIqd",
            COALESCE(jsonb_object_agg(f.feature_key,f.enabled) FILTER (WHERE f.enabled IS NOT NULL),'{}') AS features,
            COALESCE(jsonb_object_agg(f.feature_key,f.limit_value) FILTER (WHERE f.limit_value IS NOT NULL),'{}') AS limits
           FROM subscription_plans p LEFT JOIN plan_features f ON f.plan_id=p.id
           WHERE p.active AND p.published AND p.price_iqd IS NOT NULL AND p.code ~ '^(basic|plus|pro)_(1|3|6|12)m$'
           GROUP BY p.id ORDER BY p.period_months`
          )
        ).rows
    );
    return toPricedTiers(rows);
  } catch {
    return [];
  }
}
