import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getAttendance} from '@/server/attendance';
import {calendarOrDefault} from '@/server/calendar';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AttendanceSheet} from '@/components/attendance-sheet';
export const dynamic = 'force-dynamic';
export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{workspace?: string; section?: string}>;
}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const {workspace: requested, section} = await searchParams;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [s, calendar] = await Promise.all([getAttendance(u.id, ws.id), calendarOrDefault(u.id, ws.id)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <AttendanceSheet
        key={ws.id}
        initial={s}
        weekdays={calendar.weekdays}
        holidays={calendar.holidays}
        section={section}
      />
    </WorkspaceShell>
  );
}
