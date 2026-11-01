import {it, expect, vi, beforeEach} from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ready: vi.fn(), transaction: vi.fn(), query: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/db', () => ({transaction: m.transaction}));
import {publicPlans} from '@/server/public-plans';
import {parsePlanCode, planCode, savingAmount, savingPercent, sectionLimit, tiers} from '@/domain/plan-tiers';
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(false);
  m.transaction.mockImplementation(async (_actor: string, fn: (client: unknown) => Promise<unknown>) =>
    fn({query: m.query})
  );
});
it('unconfigured local preview presents GRADES, EXAMS and PRO with the proposed prices', async () => {
  const plans = await publicPlans();
  expect(plans.map(p => p.key)).toEqual(['grades', 'exams', 'pro']);
  expect(plans.map(p => p.prices)).toEqual([
    {1: 5000, 12: 45000},
    {1: 7000, 12: 60000},
    {1: 12000, 12: 100000},
  ]);
  expect(m.transaction).not.toHaveBeenCalled();
});
it('PRO includes everything in GRADES and EXAMS; only PRO has AI; yearly saves money', () => {
  const [grades, exams, pro] = tiers;
  for (const low of [grades, exams]) {
    for (const k of Object.keys(low.features) as (keyof typeof low.features)[])
      if (low.features[k]) expect(pro.features[k]).toBe(true);
    expect(low.features.ai).toBe(false);
    expect(pro.prices[1]).toBeGreaterThan(low.prices[1]);
  }
  expect(pro.features.ai).toBe(true);
  expect(grades.features.grades).toBe(true);
  expect(grades.features.exam_designer).toBe(false);
  expect(exams.features.exam_designer).toBe(true);
  expect(exams.features.grades).toBe(false);
  expect(savingAmount(grades.prices, 12)).toBe(15000);
  expect(savingPercent(grades.prices, 12)).toBe(25);
  expect(savingAmount(exams.prices, 12)).toBe(24000);
  expect(savingAmount(pro.prices, 12)).toBe(44000);
  expect(tiers.every(t => t.limits.max_classes === sectionLimit)).toBe(true);
  expect(parsePlanCode(planCode('exams', 12))).toEqual({tier: 'exams', months: 12});
  expect(parsePlanCode('basic_1m')).toBeNull();
  expect(parsePlanCode('pro_6m')).toBeNull();
});
it('configured landing groups published plans by tier, with features and limits from the database', async () => {
  m.ready.mockReturnValue(true);
  m.query.mockResolvedValue({
    rows: [
      {code: 'grades_1m', priceIqd: 5500, features: {export_pdf: true}, limits: {max_students: 120}},
      {code: 'grades_12m', priceIqd: 41000, features: {export_pdf: true}, limits: {max_students: 120}},
      {code: 'pro_1m', priceIqd: 13000, features: {export_pdf: true, advanced_analytics: true}, limits: {}},
      {code: 'other_1m', priceIqd: 1, features: {}, limits: {}},
    ],
  });
  const plans = await publicPlans();
  expect(plans.map(p => p.key)).toEqual(['grades', 'pro']);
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
