import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AttendanceSheet} from '@/components/attendance-sheet';
export const dynamic = 'force-dynamic';
export default async function DemoAttendance() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAttendance} = await import('@/demo/attendance-fixtures');
  const s = createDemoAttendance();
  return (
    <WorkspaceShell demo name={s.roster.academic.workspace.name} school={s.roster.academic.workspace.schoolName}>
      <AttendanceSheet initial={s} demo />
    </WorkspaceShell>
  );
}
