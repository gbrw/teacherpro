import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getStudents} from '@/server/students';
import {schoolProfileOrDefault} from '@/server/school-profile';
import {WorkspaceShell} from '@/components/workspace-shell';
import {StudentManager} from '@/components/student-manager';
export const dynamic = 'force-dynamic';
export default async function StudentsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [s, profile] = await Promise.all([getStudents(u.id, ws.id), schoolProfileOrDefault(u.id, ws.id)]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <StudentManager key={ws.id} initial={s} profile={profile} />
    </WorkspaceShell>
  );
}
