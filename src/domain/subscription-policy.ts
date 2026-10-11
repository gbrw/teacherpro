export const trialMonths = 3;
// Compatibility field only: initial expiry is calculated in calendar months.
export const trialDaysCompatibility = 90;
export const billingPeriods = [1, 3, 6, 12] as const;
export const periodLabels: Record<number, string> = {1: 'شهري', 3: '3 أشهر', 6: '6 أشهر', 12: 'سنوي'};
export const introductoryPrices: Record<number, number> = {1: 5000, 3: 12000, 6: 21000, 12: 36000};
export const standardPlans = billingPeriods.map(months => ({
  code: `subscription_${months}m`,
  name: periodLabels[months],
  periodMonths: months,
  priceIqd: introductoryPrices[months],
}));
export function addCalendarMonths(date: Date, months: number) {
  if (!Number.isFinite(date.getTime()) || !Number.isInteger(months) || months < 1) throw new Error('INVALID_PERIOD');
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, last));
  return result;
}
