// The first trial: 30 days, once per email, grades and exams without AI (migration 0045).
export const trialDays = 30;
export const trialDaysCompatibility = trialDays;
// Offers are monthly or yearly; the labels below also name older 3- and 6-month plans still on record.
export const billingPeriods = [1, 12] as const;
export const periodLabels: Record<number, string> = {1: 'شهري', 3: '3 أشهر', 6: '6 أشهر', 12: 'سنوي'};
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
