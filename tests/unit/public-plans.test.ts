import {it, expect, vi, beforeEach} from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ready: vi.fn(), transaction: vi.fn(), query: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/db', () => ({transaction: m.transaction}));
import {publicPlans} from '@/server/public-plans';
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(false);
  m.transaction.mockImplementation(async (_actor: string, fn: (client: unknown) => Promise<unknown>) =>
    fn({query: m.query})
  );
});
it('unconfigured local preview presents the approved four initial offers', async () => {
  const plans = await publicPlans();
  expect(plans.map(p => p.priceIqd)).toEqual([5000, 12000, 21000, 36000]);
  expect(m.transaction).not.toHaveBeenCalled();
});
it('configured landing uses published authoritative prices without an actor context', async () => {
  m.ready.mockReturnValue(true);
  const rows = [{code: 'subscription_1m', name: 'شهري', priceIqd: 5500, periodMonths: 1}];
  m.query.mockResolvedValue({rows});
  expect(await publicPlans()).toEqual(rows);
  expect(m.transaction).toHaveBeenCalledWith('', expect.any(Function));
  expect(m.query).toHaveBeenCalledWith(expect.stringContaining('active AND published AND price_iqd IS NOT NULL'), [
    ['subscription_1m', 'subscription_3m', 'subscription_6m', 'subscription_12m'],
  ]);
});
it('configured database failure does not substitute outdated advertised prices', async () => {
  m.ready.mockReturnValue(true);
  m.query.mockRejectedValue(new Error('private database error'));
  expect(await publicPlans()).toEqual([]);
});
