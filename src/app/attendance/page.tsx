import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getAttendance} from '@/server/attendance';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AttendanceManager} from '@/components/attendance-manager';
export const dynamic = 'force-dynamic';
export default async function AttendancePage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaces(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const s = await getAttendance(u.id, ws.id);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <AttendanceManager key={ws.id} initial={s} />
    </WorkspaceShell>
  );
}
