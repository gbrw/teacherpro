import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {PlanBook} from '@/components/plan-book';
import {emptyCalendar} from '@/domain/calendar';
import {weekStart} from '@/domain/plan-book';
export const dynamic = 'force-dynamic';
// The demo keeps plans in the page only.
export default async function DemoPlanBook() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const academic = createDemoAcademic();
  const section = academic.sections.find(s => !s.archived)!;
  const calendar = {
    ...emptyCalendar,
    slots: [0, 1, 2, 3, 4].map((weekday, i) => ({
      id: `00000000-0000-4000-8000-00000000009${i}`,
      weekday,
      period: 1 + (i % 3),
      sectionId: section.id,
      subjectId: academic.subjects[0]?.id ?? null,
      startsAt: null,
      endsAt: null,
      note: '',
      version: 1,
    })),
  };
  const week = weekStart(new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date()));
  return (
    <WorkspaceShell demo name={academic.workspace.name} school={academic.workspace.schoolName}>
      <PlanBook workspaceId="demo" academic={academic} calendar={calendar} initial={[]} initialWeek={week} demo />
    </WorkspaceShell>
  );
}
