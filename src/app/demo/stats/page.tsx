import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {StatsView} from '@/components/stats-view';
export const dynamic = 'force-dynamic';
export default async function DemoStats() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoReports} = await import('@/demo/report-fixtures');
  const state = createDemoReports();
  return (
    <WorkspaceShell
      demo
      name={state.grades.roster.academic.workspace.name}
      school={state.grades.roster.academic.workspace.schoolName}
    >
      <StatsView demo initial={state} />
    </WorkspaceShell>
  );
}
