import 'server-only';
import {requireOperationalFlag} from './admin';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {
  requireFeature,
  type FeatureKey,
  type Entitlements,
  type BillingSnapshot,
  type BillingCommand,
} from '@/domain/billing';
import {PaymentError} from './payments/provider';
import {waylReady, waylProvider} from './payments/wayl';
export function getBilling(actorId: string, workspaceId: string) {
  return transaction(actorId, async client => {
    const {rows} = await client.query<{state: BillingSnapshot | null}>('SELECT private.billing_snapshot($1) state', [
      workspaceId,
    ]);
    if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
    const state = rows[0].state;
    // What the admin sets per plan (0056): description, badge and section limit, for the upgrade cards.
    const meta = new Map(
      (
        await client.query<{id: string; tagline: string | null; highlight: boolean; maxSections: number | null}>(
          'SELECT id,tagline,highlight,max_sections AS "maxSections" FROM subscription_plans WHERE id = ANY($1::uuid[])',
          [state.plans.map(p => p.id)]
        )
      ).rows.map(r => [r.id, r])
    );
    const plans = state.plans.map(p => ({...p, ...(meta.has(p.id) ? meta.get(p.id) : {})}));
    return {...state, plans, providerReady: waylReady()};
  });
}
export function getEntitlements(actorId: string, workspaceId: string) {
  return transaction(actorId, async client => {
    const {rows} = await client.query<{state: Entitlements | null}>('SELECT private.entitlements($1) state', [
      workspaceId,
    ]);
    if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
    return rows[0].state;
  });
}
export async function requireWorkspaceFeature(actorId: string, workspaceId: string, key: FeatureKey) {
  requireFeature(await getEntitlements(actorId, workspaceId), key);
}
export async function mutateBilling(actorId: string, command: BillingCommand) {
  if (command.action === 'subscription.cancel') {
    await transaction(actorId, c => c.query('SELECT private.billing_mutate($1::jsonb)', [JSON.stringify(command)]));
    return getBilling(actorId, command.workspaceId);
  }
  if (command.action === 'checkout.create') await requireOperationalFlag(actorId, 'allow_checkout');
  const provider = waylProvider();
  if (command.action === 'checkout.verify') {
    const state = await getBilling(actorId, command.workspaceId);
    if (!['owner', 'admin'].includes(state.workspace.role)) throw new AcademicError('FORBIDDEN');
    const checkout = state.checkouts.find(c => c.id === command.checkoutId);
    if (!checkout) throw new AcademicError('NOT_FOUND');
    const verified = await provider.verifyPayment(checkout.id);
    if (!verified) throw new PaymentError('CHECKOUT_UNRESOLVED');
    await transaction(actorId, c =>
      c.query('SELECT private.payment_test_record($1::jsonb)', [JSON.stringify(verified)])
    );
  } else {
    const claim = await transaction(
      actorId,
      async c =>
        (
          await c.query<{result: {id: string; claimed: boolean; amountIqd: number; planName: string}}>(
            'SELECT private.billing_mutate($1::jsonb) result',
            [JSON.stringify(command)]
          )
        ).rows[0].result
    );
    const payment = claim.claimed
      ? await provider.createCheckout({referenceId: claim.id, amountIqd: claim.amountIqd, label: claim.planName})
      : await provider.verifyPayment(claim.id);
    if (!payment) throw new PaymentError('CHECKOUT_UNRESOLVED');
    await transaction(actorId, c =>
      c.query('SELECT private.payment_test_record($1::jsonb)', [JSON.stringify(payment)])
    );
  }
  return getBilling(actorId, command.workspaceId);
}
export async function receiveWaylWebhook(raw: Uint8Array, signature: string | null) {
  const provider = waylProvider(),
    event = provider.handleWebhook(raw, signature),
    payment = await provider.verifyPayment(event.referenceId);
  if (!payment) throw new PaymentError('CHECKOUT_UNRESOLVED');
  // No actor is taken from the webhook. This procedure records sandbox receipts
  // only; it cannot access or grant subscriptions on behalf of a customer.
  await transaction('00000000-0000-4000-8000-000000000000', c =>
    c.query('SELECT private.payment_test_record($1::jsonb)', [JSON.stringify(payment)])
  );
}
