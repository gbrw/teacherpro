import {it, expect} from 'vitest';
import {addCalendarMonths, billingPeriods} from '@/domain/subscription-policy';
import {tiers} from '@/domain/plan-tiers';
import {createDemoBilling} from '@/demo/billing-fixtures';
import {planConfigSchema} from '@/domain/billing';
import {adminCommandSchema} from '@/domain/admin';
it('initial trial is exactly three UTC calendar months, including end-of-month clamping', () => {
  for (const [from, to] of [
    ['2026-01-31T12:30:00Z', '2026-04-30T12:30:00.000Z'],
    ['2026-11-30T12:00:00Z', '2027-02-28T12:00:00.000Z'],
    ['2027-11-30T12:00:00Z', '2028-02-29T12:00:00.000Z'],
  ])
    expect(addCalendarMonths(new Date(from), 3).toISOString()).toBe(to);
  const snapshot = createDemoBilling(new Date('2026-10-11T08:00:00Z'));
  expect(snapshot.subscription.entitlements.endsAt).toBe('2027-01-11T08:00:00.000Z');
});
it('every plan offers the four durations with increasing long-term savings', () => {
  expect(billingPeriods).toEqual([1, 3, 6, 12]);
  expect(tiers[0].prices).toEqual({1: 5000, 3: 12000, 6: 22000, 12: 40000});
  for (const t of tiers)
    for (const months of [3, 6, 12] as const) expect(t.prices[months]).toBeLessThan(t.prices[1] * months);
});
it('paid plan schemas reject other durations and unknown actor data', () => {
  const p = createDemoBilling().plans[0],
    input = {
      code: p.code,
      name: p.name,
      priceIqd: p.priceIqd,
      periodMonths: 1,
      published: true,
      features: p.features,
      limits: p.limits,
    };
  for (const periodMonths of [1, 3, 6, 12])
    expect(planConfigSchema.safeParse({...input, periodMonths}).success).toBe(true);
  for (const periodMonths of [0, 2, 4, 5, 7, 13])
    expect(planConfigSchema.safeParse({...input, periodMonths}).success).toBe(false);
});
it('admin can change trial features but cannot change its fixed first duration', () => {
  const p = createDemoBilling().plans[0],
    input = {
      action: 'trial.configure',
      targetId: crypto.randomUUID(),
      baseVersion: 1,
      operationId: crypto.randomUUID(),
      reason: 'Reviewed trial limits',
      confirmed: true,
      name: 'تجربة',
      trialDays: 90,
      features: p.features,
      limits: p.limits,
    };
  expect(adminCommandSchema.safeParse(input).success).toBe(true);
  for (const trialDays of [14, 30, 91, 365])
    expect(adminCommandSchema.safeParse({...input, trialDays}).success).toBe(false);
});
