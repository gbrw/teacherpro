import {redirect, notFound} from 'next/navigation';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AcademicManager} from '@/components/academic-manager';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getStudents} from '@/server/students';
import {studentCounts} from '@/domain/student-counts';
export const dynamic = 'force-dynamic';
export default async function AcademicPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor();
  const spaces = await listWorkspaceRefs(user.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(s => s.id === requested) : spaces[0];
  if (!ws) notFound();
  const state = await getStudents(user.id, ws.id);
  return (
    <WorkspaceShell name={ws.name} school={ws.school_name} workspaceId={ws.id}>
      <AcademicManager key={ws.id} initial={state.academic} studentCounts={studentCounts(state)} />
    </WorkspaceShell>
  );
}
