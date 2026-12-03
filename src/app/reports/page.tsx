import {getEntitlements} from '@/server/billing';
import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getReports} from '@/server/reports';
import {getReportTemplates} from '@/server/report-templates';
import {getSettings} from '@/server/settings';
import {z} from 'zod';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ReportsManager} from '@/components/reports-manager';
export const dynamic = 'force-dynamic';
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{workspace?: string; student?: string}>;
}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor(),
    spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const query = await searchParams,
    requested = query.workspace,
    ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  // Independent reads run together instead of one after another.
  const [state, entitlements, templates, settings] = await Promise.all([
    getReports(u.id, ws.id),
    getEntitlements(u.id, ws.id),
    getReportTemplates(u.id, ws.id),
    getSettings(u.id, ws.id),
  ]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <ReportsManager
        key={ws.id}
        initial={state}
        initialEntitlements={entitlements}
        initialTemplates={templates}
        teacher={ws.teacher_name}
        principal={settings.workspace.principalName ?? ''}
        generatedAt={new Date().toISOString()}
        openStudent={z.uuid().safeParse(query.student).success ? query.student : undefined}
      />
    </WorkspaceShell>
  );
}
