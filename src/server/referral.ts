import type {Referral} from '@/domain/referral';
import {transaction} from './db';
export function getReferral(actorId: string, workspaceId: string) {
  return transaction(
    actorId,
    async c => (await c.query<{r: Referral}>('SELECT private.referral_info($1) r', [workspaceId])).rows[0].r
  );
}
// Best effort, right after onboarding: an invalid or unusable code is simply ignored.
export async function claimReferral(actorId: string, code: string) {
  await transaction(actorId, c => c.query('SELECT private.referral_claim($1)', [code])).catch(() => {});
}
