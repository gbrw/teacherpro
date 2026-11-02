import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getReports} from '@/server/reports';
import {getSettings} from '@/server/settings';
import {WorkspaceShell} from '@/components/workspace-shell';
import {StatsView} from '@/components/stats-view';
export const dynamic = 'force-dynamic';
export default async function StatsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor(),
    spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [initial, settings] = await Promise.all([getReports(u.id, ws.id), getSettings(u.id, ws.id)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <StatsView
        key={ws.id}
        initial={initial}
        teacher={settings.profile.fullName}
      />
    </WorkspaceShell>
  );
}
