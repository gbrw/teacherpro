import {redirect, notFound} from 'next/navigation';
import {WorkspaceShell} from '@/components/workspace-shell';
import {DashboardView} from '@/components/dashboard-view';
import {TodayLessons} from '@/components/today-lessons';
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
  const admin = await getAdminIdentity(user.id);
  const spaces = await listWorkspaces(user.id).catch(e => {
    if (admin && e instanceof Error && e.message === 'WORKSPACE_UNAVAILABLE') redirect('/admin');
    throw e;
  });
  if (!spaces.length) redirect('/onboarding');
  await syncProfileEmail(user.id, user.email);
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [calendar, academic] = await Promise.all([
    calendarOrDefault(user.id, ws.id),
    getAcademic(user.id, ws.id).catch(() => null),
  ]);
  return (
    <WorkspaceShell name={ws.name} school={ws.school_name} workspaceId={ws.id}>
      <TodayLessons
        calendar={calendar}
        academic={academic}
        href={`/timetable?workspace=${ws.id}`}
        // eslint-disable-next-line react-hooks/purity -- server render: the request time decides which day is today.
        now={Date.now()}
      />
      <DashboardView
        // eslint-disable-next-line react-hooks/purity -- server render: the request time decides the subscription notice.
        now={Date.now()}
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
        }}
      />
    </WorkspaceShell>
  );
}
