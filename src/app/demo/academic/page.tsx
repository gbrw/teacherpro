import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AcademicManager} from '@/components/academic-manager';
import {studentCounts} from '@/domain/student-counts';
export const dynamic = 'force-dynamic';
export default async function DemoAcademicPage() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoStudents} = await import('@/demo/student-fixtures');
  const state = createDemoStudents();
  return (
    <WorkspaceShell demo name={state.academic.workspace.name} school={state.academic.workspace.schoolName}>
      <AcademicManager initial={state.academic} demo studentCounts={studentCounts(state)} />
    </WorkspaceShell>
  );
}
