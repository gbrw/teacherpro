import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getAcademic} from '@/server/academic';
import {calendarOrDefault} from '@/server/calendar';
import {planBook} from '@/server/plan-book';
import {schoolProfileOrDefault} from '@/server/school-profile';
import {getSettings} from '@/server/settings';
import {addDays, weekStart} from '@/domain/plan-book';
import {WorkspaceShell} from '@/components/workspace-shell';
import {PlanBook} from '@/components/plan-book';
export const dynamic = 'force-dynamic';
export default async function PlanBookPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const week = weekStart(new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date()));
  const [academic, calendar, plans, profile, settings] = await Promise.all([
    getAcademic(u.id, ws.id),
    calendarOrDefault(u.id, ws.id),
    planBook(u.id, ws.id, week, addDays(week, 6)).catch(() => []),
    schoolProfileOrDefault(u.id, ws.id),
    getSettings(u.id, ws.id).catch(() => null),
  ]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <PlanBook
        key={ws.id}
        workspaceId={ws.id}
        academic={academic}
        calendar={calendar}
        initial={plans}
        initialWeek={week}
        profile={profile}
        teacher={settings?.profile.fullName ?? ''}
      />
    </WorkspaceShell>
  );
}
