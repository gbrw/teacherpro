import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getAcademic} from '@/server/academic';
import {getQuizzes} from '@/server/quiz';
import {WorkspaceShell} from '@/components/workspace-shell';
import {QuizManager} from '@/components/quiz-manager';
export const dynamic = 'force-dynamic';
export default async function QuizzesPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const [academic, quizzes] = await Promise.all([
    getAcademic(u.id, ws.id),
    getQuizzes(u.id, ws.id).catch(() => ({enabled: false, quizzes: []})),
  ]);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <QuizManager key={ws.id} workspaceId={ws.id} initial={quizzes} academic={academic} />
    </WorkspaceShell>
  );
}
