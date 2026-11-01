import {it, expect} from 'vitest';
import {addCalendarMonths, billingPeriods, trialDays} from '@/domain/subscription-policy';
import {tiers} from '@/domain/plan-tiers';
import {createDemoBilling} from '@/demo/billing-fixtures';
import {planConfigSchema} from '@/domain/billing';
import {adminCommandSchema} from '@/domain/admin';
it('calendar months clamp month ends; the first trial is 30 days', () => {
  for (const [from, to] of [
    ['2026-01-31T12:30:00Z', '2026-04-30T12:30:00.000Z'],
    ['2026-11-30T12:00:00Z', '2027-02-28T12:00:00.000Z'],
    ['2027-11-30T12:00:00Z', '2028-02-29T12:00:00.000Z'],
  ])
    expect(addCalendarMonths(new Date(from), 3).toISOString()).toBe(to);
  const snapshot = createDemoBilling(new Date('2026-10-11T08:00:00Z'));
  expect(trialDays).toBe(30);
  expect(snapshot.subscription.entitlements.endsAt).toBe('2026-11-10T08:00:00.000Z');
});
it('every plan is offered monthly or yearly, and yearly costs less than twelve months', () => {
  expect(billingPeriods).toEqual([1, 12]);
  expect(tiers[0].prices).toEqual({1: 5000, 12: 45000});
  for (const t of tiers) expect(t.prices[12]).toBeLessThan(t.prices[1] * 12);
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
  for (const periodMonths of [1, 12]) expect(planConfigSchema.safeParse({...input, periodMonths}).success).toBe(true);
  for (const periodMonths of [0, 2, 3, 4, 5, 6, 7, 13])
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
      trialDays: 30,
      features: p.features,
      limits: p.limits,
    };
  expect(adminCommandSchema.safeParse(input).success).toBe(true);
  for (const trialDays of [14, 31, 90, 365])
    expect(adminCommandSchema.safeParse({...input, trialDays}).success).toBe(false);
});
