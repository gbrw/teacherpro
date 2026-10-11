import {redirect} from 'next/navigation';
import {Brand} from '@/components/brand';
import {ThemeToggle} from '@/components/theme-toggle';
import {OnboardingForm} from '@/components/onboarding-form';
import {PendingInviteBanner} from '@/components/pending-invite-banner';
import {ar} from '@/i18n/ar';
import {requireActor} from '@/server/auth';
import {readiness} from '@/server/config';
import {listWorkspaces} from '@/server/workspaces';
export const dynamic = 'force-dynamic';
export default async function Onboarding() {
  if (!readiness()) redirect('/setup');
  const user = await requireActor();
  const workspaces = await listWorkspaces(user.id);
  if (workspaces.length) redirect('/dashboard');
  return (
    <main className="mx-auto max-w-3xl px-5 py-7">
      <header className="flex items-center justify-between">
        <Brand />
        <ThemeToggle />
      </header>
      <div className="pb-8 pt-12">
        <p className="mb-3 text-xs text-primary">{ar.brandArabic}</p>
        <h1 className="text-3xl font-bold">{ar.onboarding}</h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.onboardingDescription}</p>
      </div>
      <PendingInviteBanner />
      <OnboardingForm />
      <footer className="py-8 text-center text-xs text-muted-foreground">{ar.privacy}</footer>
    </main>
  );
}
