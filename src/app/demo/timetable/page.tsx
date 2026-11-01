import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {TimetableManager} from '@/components/timetable-manager';
import {emptyCalendar} from '@/domain/calendar';
export const dynamic = 'force-dynamic';
// The demo keeps the timetable in the page only.
export default async function DemoTimetable() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const academic = createDemoAcademic();
  const section = academic.sections.find(s => !s.archived);
  const initial = {
    ...emptyCalendar,
    holidays: [
      {
        id: '00000000-0000-4000-8000-000000000071',
        name: 'عطلة نصف السنة',
        startsOn: '2027-01-24',
        endsOn: '2027-02-04',
      },
    ],
    slots: section
      ? [
          {
            id: '00000000-0000-4000-8000-000000000072',
            weekday: 0,
            period: 1,
            sectionId: section.id,
            subjectId: academic.subjects[0]?.id ?? null,
            startsAt: '08:00',
            endsAt: '08:45',
            note: '',
            version: 1,
          },
        ]
      : [],
  };
  return (
    <WorkspaceShell demo name={academic.workspace.name} school={academic.workspace.schoolName}>
      <TimetableManager workspaceId="demo" initial={initial} academic={academic} demo />
    </WorkspaceShell>
  );
}
