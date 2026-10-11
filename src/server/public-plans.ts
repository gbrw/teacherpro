import 'server-only';
import {transaction} from './db';
import {readiness} from './config';
import {standardPlans} from '@/domain/subscription-policy';
export async function publicPlans() {
  if (!readiness()) return standardPlans;
  try {
    return await transaction(
      '',
      async client =>
        (
          await client.query<{code: string; name: string; priceIqd: number; periodMonths: number}>(
            `SELECT code,name,price_iqd AS "priceIqd",period_months AS "periodMonths" FROM subscription_plans WHERE code=ANY($1::text[]) AND active AND published AND price_iqd IS NOT NULL ORDER BY period_months`,
            [standardPlans.map(p => p.code)]
          )
        ).rows
    );
  } catch {
    return [];
  }
}
