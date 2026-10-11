import {featureKeys, type BillingSnapshot, type Entitlements} from '@/domain/billing';
import {addCalendarMonths, standardPlans, trialMonths} from '@/domain/subscription-policy';
export function createDemoBilling(now = new Date()): BillingSnapshot {
  const features = Object.fromEntries(featureKeys.map(k => [k, true])) as Entitlements['features'];
  return {
    workspace: {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'مساحة تجريبية',
      schoolName: 'مدرسة المستقبل',
      version: 1,
      role: 'owner',
    },
    subscription: {
      id: '10000000-0000-4000-8000-000000000091',
      version: 1,
      planName: 'تجربة مجانية · 3 أشهر',
      entitlements: {
        status: 'trialing',
        endsAt: addCalendarMonths(now, trialMonths).toISOString(),
        features,
        limits: {max_students: 100, max_classes: 10, max_academic_years: 5},
      },
    },
    usage: {max_students: 4, max_classes: 3, max_academic_years: 2},
    plans: standardPlans.map((p, i) => ({
      ...p,
      id: `10000000-0000-4000-8000-${String(92 + i).padStart(12, '0')}`,
      features,
      limits: {max_students: 500, max_classes: 20, max_academic_years: 10},
    })),
    checkouts: [],
    providerReady: false,
  };
}
