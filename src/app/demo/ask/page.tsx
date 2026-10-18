import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AskMasar} from '@/components/ask-masar';
export const dynamic = 'force-dynamic';
export default async function DemoAsk() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoReports} = await import('@/demo/report-fixtures');
  const state = createDemoReports();
  return (
    <WorkspaceShell
      demo
      name={state.grades.roster.academic.workspace.name}
      school={state.grades.roster.academic.workspace.schoolName}
    >
      <AskMasar demo snapshot={state} left={null} aiReady={false} />
    </WorkspaceShell>
  );
}
