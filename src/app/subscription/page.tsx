import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getBilling} from '@/server/billing';
import {getReferral} from '@/server/referral';
import {WorkspaceShell} from '@/components/workspace-shell';
import {BillingManager} from '@/components/billing-manager';
export const dynamic = 'force-dynamic';
export default async function SubscriptionPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor(),
    spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [initial, referral] = await Promise.all([getBilling(u.id, ws.id), getReferral(u.id, ws.id).catch(() => null)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <BillingManager
        key={ws.id}
        contact={{name: ws.teacher_name, email: u.email ?? ''}}
        initial={initial}
        referral={referral}
      />
    </WorkspaceShell>
  );
}
