import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {listFiles} from '@/server/files';
import {getAcademic} from '@/server/academic';
import {WorkspaceShell} from '@/components/workspace-shell';
import {FilesManager} from '@/components/files-manager';
import {LessonHelper} from '@/components/ai-tools';
export const dynamic = 'force-dynamic';
export default async function FilesPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  // Until the files tables exist on a server the page opens empty instead of failing.
  const [initial, academic] = await Promise.all([
    listFiles(u.id, ws.id).catch(() => ({files: [], aiLeft: 0, aiConfigured: false})),
    getAcademic(u.id, ws.id).catch(() => null),
  ]);
  const subjects = (academic?.subjects ?? []).filter(x => !x.archived).map(x => x.name);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <FilesManager key={ws.id} workspaceId={ws.id} initial={initial} />
      <div className="mt-6">
        <LessonHelper workspaceId={ws.id} subjects={subjects} demo={false} />
      </div>
    </WorkspaceShell>
  );
}
