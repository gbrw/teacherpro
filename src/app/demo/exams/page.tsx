import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ExamDesigner} from '@/components/exam-designer';
import {examDefaults} from '@/domain/exam-defaults';
export const dynamic = 'force-dynamic';
export default async function DemoExams() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const academic = createDemoAcademic();
  return (
    <WorkspaceShell demo name={academic.workspace.name} school={academic.workspace.schoolName}>
      <ExamDesigner
        demo
        enabled
        workspaceId={academic.workspace.id}
        initialExams={[]}
        defaults={examDefaults(academic)}
      />
    </WorkspaceShell>
  );
}
