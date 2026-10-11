import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {StudentManager} from '@/components/student-manager';
export const dynamic = 'force-dynamic';
export default async function DemoStudents() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoStudents} = await import('@/demo/student-fixtures');
  const s = createDemoStudents();
  return (
    <WorkspaceShell demo name={s.academic.workspace.name} school={s.academic.workspace.schoolName}>
      <StudentManager initial={s} demo />
    </WorkspaceShell>
  );
}
