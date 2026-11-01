import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {HelpEntry} from '@/components/help-entry';
import {helpParams} from '@/app/help/help-params';
export const dynamic = 'force-dynamic';
// The demo keeps proposals, votes and reports in the page only.
export default async function DemoHelp({
  searchParams,
}: {
  searchParams: Promise<{tab?: string; idea?: string; ticket?: string; from?: string}>;
}) {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const {workspace} = createDemoAcademic();
  return (
    <WorkspaceShell demo name={workspace.name} school={workspace.schoolName}>
      <HelpEntry demo {...helpParams(await searchParams)} />
    </WorkspaceShell>
  );
}
