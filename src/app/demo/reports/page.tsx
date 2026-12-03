import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ReportsManager} from '@/components/reports-manager';
export const dynamic = 'force-dynamic';
export default async function DemoReports({searchParams}: {searchParams: Promise<{student?: string}>}) {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoReports} = await import('@/demo/report-fixtures');
  const state = createDemoReports();
  return (
    <WorkspaceShell
      demo
      name={state.grades.roster.academic.workspace.name}
      school={state.grades.roster.academic.workspace.schoolName}
    >
      <ReportsManager
        demo
        initial={state}
        generatedAt={new Date().toISOString()}
        openStudent={(await searchParams).student}
      />
    </WorkspaceShell>
  );
}
