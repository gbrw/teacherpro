import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {BillingManager} from '@/components/billing-manager';
import {createDemoBilling} from '@/demo/billing-fixtures';
export const dynamic = 'force-dynamic';
export default async function DemoSubscription() {
  if (!(await localDemoEnabled())) notFound();
  const state = createDemoBilling();
  return (
    <WorkspaceShell demo name={state.workspace.name} school={state.workspace.schoolName}>
      <BillingManager
        demo
        contact={{name: 'أحمد علي', email: 'teacher@example.com'}}
        initial={state}
        referral={{code: state.workspace.id.replace(/-/g, '').slice(0, 8).toUpperCase(), joined: 0, rewardedAt: null}}
      />
    </WorkspaceShell>
  );
}
