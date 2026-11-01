import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getAcademic} from '@/server/academic';
import {calendarOrDefault} from '@/server/calendar';
import {WorkspaceShell} from '@/components/workspace-shell';
import {TimetableManager} from '@/components/timetable-manager';
export const dynamic = 'force-dynamic';
export default async function TimetablePage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaces(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [academic, calendar] = await Promise.all([getAcademic(u.id, ws.id), calendarOrDefault(u.id, ws.id)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <TimetableManager key={ws.id} workspaceId={ws.id} initial={calendar} academic={academic} />
    </WorkspaceShell>
  );
}
