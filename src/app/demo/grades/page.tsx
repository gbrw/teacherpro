import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {GradeManager} from '@/components/grade-manager';
export const dynamic = 'force-dynamic';
export default async function DemoGrades() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoGrades} = await import('@/demo/grade-fixtures');
  const s = createDemoGrades();
  return (
    <WorkspaceShell demo name={s.roster.academic.workspace.name} school={s.roster.academic.workspace.schoolName}>
      <GradeManager initial={s} demo />
    </WorkspaceShell>
  );
}
