import {getEntitlements} from '@/server/billing';
import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getReports} from '@/server/reports';
import {getReportTemplates} from '@/server/report-templates';
import {getSettings} from '@/server/settings';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ReportsManager} from '@/components/reports-manager';
export const dynamic = 'force-dynamic';
export default async function ReportsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor(),
    spaces = await listWorkspaces(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const state = await getReports(u.id, ws.id);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <ReportsManager
        key={ws.id}
        initial={state}
        initialEntitlements={await getEntitlements(u.id, ws.id)}
        initialTemplates={await getReportTemplates(u.id, ws.id)}
        teacher={ws.teacher_name}
        principal={(await getSettings(u.id, ws.id)).workspace.principalName ?? ''}
        generatedAt={new Date().toISOString()}
      />
    </WorkspaceShell>
  );
}
