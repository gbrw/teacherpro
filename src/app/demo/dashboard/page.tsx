import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {DashboardView} from '@/components/dashboard-view';
import {createDemoStudents} from '@/demo/student-fixtures';
import {ar} from '@/i18n/ar';
import {emptyCalendar} from '@/domain/calendar';
import {dayPlan} from '@/domain/day-plan';
export const dynamic = 'force-dynamic';
export default async function DemoDashboard() {
  if (!(await localDemoEnabled())) notFound();
  const s = createDemoStudents();
  const a = s.academic;
  const year = a.years.find(y => y.isCurrent) ?? a.years[0];
  const classes = a.classes.filter(c => c.yearId === year.id && !c.archived);
  // A demo week: the first sections in turn, four lessons every working day.
  const sections = a.sections.filter(x => x.yearId === year.id && !x.archived);
  const times = [['08:00', '08:45'], ['08:50', '09:35'], ['09:50', '10:35'], ['10:40', '11:25']];
  const calendar = {
    ...emptyCalendar,
    slots: sections.length
      ? emptyCalendar.weekdays.flatMap(weekday =>
          times.map(([startsAt, endsAt], i) => ({
            id: `00000000-0000-4000-8000-0000000009${weekday}${i}`,
            weekday,
            period: i + 1,
            sectionId: sections[(weekday + i) % sections.length].id,
            subjectId: a.subjects[i % Math.max(a.subjects.length, 1)]?.id ?? null,
            startsAt,
            endsAt,
            note: '',
            version: 1,
          }))
        )
      : [],
  };
  return (
    <WorkspaceShell demo name={a.workspace.name} school={a.workspace.schoolName}>
      <p className="demo-banner mb-5">{ar.demoNotice}</p>
      <DashboardView
        demo
        // eslint-disable-next-line react-hooks/purity -- server render for the local demo.
        now={Date.now()}
        // eslint-disable-next-line react-hooks/purity -- server render for the local demo.
        plan={calendar.slots.length ? dayPlan(calendar, Date.now()) : null}
        academic={a}
        data={{
          workspaceId: a.workspace.id,
          teacher: 'أحمد علي',
          school: a.workspace.schoolName,
          yearName: year.name,
          status: 'trialing',
          periodEnd: a.workspace.subscriptionEndsAt,
          studentCount: s.enrollments.filter(e => e.yearId === year.id && e.status === 'active').length,
          classCount: classes.length,
          sectionCount: a.sections.filter(x => x.yearId === year.id && !x.archived).length,
          subjectCount: a.subjects.filter(x => !x.archived).length,
          classes: classes.map(c => ({
            id: c.id,
            name: c.name,
            sections: a.sections.filter(x => x.classId === c.id && !x.archived).map(x => x.name),
            students: s.enrollments.filter(e => e.classId === c.id && e.status === 'active').length,
            rate: 92,
          })),
          weekAttendance: {total: 40, present: 36, absent: 4},
          gradesEntered: 64,
          examCount: 2,
          todayAttendance: sections[0] ? [{section: sections[0].id, total: 24, absent: 2}] : [],
          absenceAlerts: [{name: 'زينب حسن', class_name: classes[0]?.name ?? '', section_name: 'أ', absent: 6}],
        }}
      />
    </WorkspaceShell>
  );
}
