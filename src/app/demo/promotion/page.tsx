import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {PromotionManager} from '@/components/promotion-manager';
export const dynamic = 'force-dynamic';
export default async function DemoPromotion() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoPromotion} = await import('@/demo/promotion-fixtures');
  const s = createDemoPromotion();
  return (
    <WorkspaceShell
      demo
      name={s.grades.roster.academic.workspace.name}
      school={s.grades.roster.academic.workspace.schoolName}
    >
      <PromotionManager demo initial={s} />
    </WorkspaceShell>
  );
}
