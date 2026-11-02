import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getGrades} from '@/server/grades';
import {getEntitlements} from '@/server/billing';
import {WorkspaceShell} from '@/components/workspace-shell';
import {GradeSheet} from '@/components/grade-sheet';
export const dynamic = 'force-dynamic';
export default async function GradesPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [s, entitlements] = await Promise.all([getGrades(u.id, ws.id), getEntitlements(u.id, ws.id).catch(() => null)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <GradeSheet key={ws.id} initial={s} gradesEnabled={entitlements?.features.grades !== false} />
    </WorkspaceShell>
  );
}
