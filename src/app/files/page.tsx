import {redirect, notFound} from 'next/navigation';
import {readiness, config} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {listFiles} from '@/server/files';
import {WorkspaceShell} from '@/components/workspace-shell';
import {FilesManager} from '@/components/files-manager';
export const dynamic = 'force-dynamic';
export default async function FilesPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaces(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  // Until the files tables exist on a server the page opens empty instead of failing.
  const initial = await listFiles(u.id, ws.id).catch(() => ({files: [], aiLeft: 0, aiConfigured: false}));
  const env = config();
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <FilesManager
        key={ws.id}
        workspaceId={ws.id}
        initial={initial}
        supabaseUrl={env.NEXT_PUBLIC_SUPABASE_URL}
        supabaseKey={env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
      />
    </WorkspaceShell>
  );
}
