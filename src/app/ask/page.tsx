import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {questionsLeft} from '@/server/ask';
import {WorkspaceShell} from '@/components/workspace-shell';
import {AskMasar} from '@/components/ask-masar';
export const dynamic = 'force-dynamic';
export default async function AskPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor(),
    spaces = await listWorkspaces(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const state = await questionsLeft(u.id, ws.id).catch(() => ({left: 0, aiConfigured: false}));
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <AskMasar key={ws.id} workspaceId={ws.id} left={state.left} aiReady={state.aiConfigured} />
    </WorkspaceShell>
  );
}
