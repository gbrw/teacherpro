import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {OnboardingForm} from '@/components/onboarding-form';
import {ar} from '@/i18n/ar';
export const dynamic = 'force-dynamic';
export default async function DemoOnboarding() {
  if (!(await localDemoEnabled())) notFound();
  return (
    <main className="mx-auto max-w-3xl px-5 py-7">
      <p className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-7">
        {ar.demoNotice}
      </p>
      <h1 className="mb-8 text-3xl font-bold">{ar.onboarding}</h1>
      <OnboardingForm demo />
    </main>
  );
}
