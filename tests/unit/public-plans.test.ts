import {it, expect, vi, beforeEach} from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ready: vi.fn(), transaction: vi.fn(), query: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/db', () => ({transaction: m.transaction}));
import {publicPlans} from '@/server/public-plans';
import {parsePlanCode, planCode, savingPercent, tiers} from '@/domain/plan-tiers';
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(false);
  m.transaction.mockImplementation(async (_actor: string, fn: (client: unknown) => Promise<unknown>) =>
    fn({query: m.query})
  );
});
it('unconfigured local preview presents the three plans with the approved basic prices', async () => {
  const plans = await publicPlans();
  expect(plans.map(p => p.key)).toEqual(['basic', 'plus', 'pro']);
  expect(plans[0].prices).toEqual({1: 5000, 3: 12000, 6: 22000, 12: 40000});
  expect(m.transaction).not.toHaveBeenCalled();
});
it('each higher plan costs more and offers at least as much as the one below it', () => {
  for (let i = 1; i < tiers.length; i++) {
    const [low, high] = [tiers[i - 1], tiers[i]];
    for (const months of [1, 3, 6, 12] as const) expect(high.prices[months]).toBeGreaterThan(low.prices[months]);
    for (const k of Object.keys(low.features) as (keyof typeof low.features)[])
      if (low.features[k]) expect(high.features[k]).toBe(true);
    for (const k of Object.keys(low.limits) as (keyof typeof low.limits)[])
      expect(high.limits[k]).toBeGreaterThan(low.limits[k]);
    expect(Object.values(high.features).filter(Boolean).length).toBeGreaterThan(
      Object.values(low.features).filter(Boolean).length
    );
  }
  expect(savingPercent(tiers[0].prices, 12)).toBe(33);
  expect(parsePlanCode(planCode('plus', 6))).toEqual({tier: 'plus', months: 6});
  expect(parsePlanCode('subscription_1m')).toBeNull();
});
it('configured landing groups published plans by tier, with features and limits from the database', async () => {
  m.ready.mockReturnValue(true);
  m.query.mockResolvedValue({
    rows: [
      {code: 'basic_1m', priceIqd: 5500, features: {export_pdf: true}, limits: {max_students: 120}},
      {code: 'basic_12m', priceIqd: 41000, features: {export_pdf: true}, limits: {max_students: 120}},
      {code: 'pro_1m', priceIqd: 13000, features: {export_pdf: true, advanced_analytics: true}, limits: {}},
      {code: 'other_1m', priceIqd: 1, features: {}, limits: {}},
    ],
  });
  const plans = await publicPlans();
  expect(plans.map(p => p.key)).toEqual(['basic', 'pro']);
  expect(plans[0].prices).toEqual({1: 5500, 12: 41000});
  expect(plans[0].limits.max_students).toBe(120);
  expect(plans[0].features.export_excel).toBe(false);
  expect(plans[1].features.advanced_analytics).toBe(true);
  expect(m.transaction).toHaveBeenCalledWith('', expect.any(Function));
  expect(m.query).toHaveBeenCalledWith(expect.stringContaining('p.active AND p.published AND p.price_iqd IS NOT NULL'));
});
it('configured database failure does not substitute outdated advertised prices', async () => {
  m.ready.mockReturnValue(true);
  m.query.mockRejectedValue(new Error('private database error'));
  expect(await publicPlans()).toEqual([]);
});
