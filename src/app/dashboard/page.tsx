import {redirect, notFound} from 'next/navigation';
import {WorkspaceShell} from '@/components/workspace-shell';
import {DashboardView} from '@/components/dashboard-view';
import {dayPlan} from '@/domain/day-plan';
import {calendarOrDefault} from '@/server/calendar';
import {getAcademic} from '@/server/academic';
import {requireActor} from '@/server/auth';
import {readiness} from '@/server/config';
import {listWorkspaces} from '@/server/workspaces';
import {getAdminIdentity, syncProfileEmail} from '@/server/admin';
export const dynamic = 'force-dynamic';
export default async function Dashboard({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor();
  // Read side by side; a platform admin without a school still goes to the admin panel.
  const [admin, listed] = await Promise.all([
    getAdminIdentity(user.id),
    listWorkspaces(user.id).then(
      rows => ({rows, error: null}),
      (error: unknown) => ({rows: null, error})
    ),
  ]);
  if (!listed.rows) {
    const e = listed.error;
    if (admin && e instanceof Error && e.message === 'WORKSPACE_UNAVAILABLE') redirect('/admin');
    throw e;
  }
  const spaces = listed.rows;
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [calendar, academic] = await Promise.all([
    calendarOrDefault(user.id, ws.id),
    getAcademic(user.id, ws.id).catch(() => null),
    syncProfileEmail(user.id, user.email),
  ]);
  return (
    <WorkspaceShell name={ws.name} school={ws.school_name} workspaceId={ws.id}>
      <DashboardView
        // eslint-disable-next-line react-hooks/purity -- server render: the request time decides the subscription notice.
        now={Date.now()}
        // Today's lessons until they are over, then the next school day's; none without a timetable.
        // eslint-disable-next-line react-hooks/purity -- server render: the request time decides which day is shown.
        plan={calendar.slots.length ? dayPlan(calendar, Date.now()) : null}
        academic={academic}
        admin={!!admin}
        spaces={spaces.map(s => ({id: s.id, name: s.name}))}
        data={{
          workspaceId: ws.id,
          teacher: ws.teacher_name,
          school: ws.school_name,
          yearName: ws.year_name,
          status: ws.subscription_status,
          periodEnd: new Date(ws.current_period_end).toISOString(),
          studentCount: ws.student_count,
          classCount: ws.class_count,
          sectionCount: ws.section_count,
          subjectCount: ws.subject_count,
          classes: ws.classes,
          weekAttendance: ws.week_attendance,
          gradesEntered: ws.grades_entered,
          examCount: ws.exam_count,
          todayAttendance: ws.today_attendance,
          absenceAlerts: ws.absence_alerts,
        }}
      />
    </WorkspaceShell>
  );
}
