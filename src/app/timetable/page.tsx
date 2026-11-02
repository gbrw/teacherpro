import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getAcademic} from '@/server/academic';
import {calendarOrDefault} from '@/server/calendar';
import {schoolProfileOrDefault} from '@/server/school-profile';
import {getSettings} from '@/server/settings';
import {WorkspaceShell} from '@/components/workspace-shell';
import {TimetableManager} from '@/components/timetable-manager';
export const dynamic = 'force-dynamic';
export default async function TimetablePage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [academic, calendar, profile, settings] = await Promise.all([
    getAcademic(u.id, ws.id),
    calendarOrDefault(u.id, ws.id),
    schoolProfileOrDefault(u.id, ws.id),
    getSettings(u.id, ws.id).catch(() => null),
  ]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <TimetableManager
        key={ws.id}
        workspaceId={ws.id}
        initial={calendar}
        academic={academic}
        profile={profile}
        teacher={settings?.profile.fullName ?? ''}
      />
    </WorkspaceShell>
  );
}
