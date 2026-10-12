import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {YearRollover} from '@/components/year-rollover';
export const dynamic = 'force-dynamic';
export default async function DemoPromotion() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoPromotion} = await import('@/demo/promotion-fixtures');
  const s = createDemoPromotion(false);
  return (
    <WorkspaceShell
      demo
      name={s.grades.roster.academic.workspace.name}
      school={s.grades.roster.academic.workspace.schoolName}
    >
      <YearRollover demo initial={s.grades} />
    </WorkspaceShell>
  );
}
