import {redirect} from 'next/navigation';
import type {Metadata} from 'next';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {WorkspaceShell} from '@/components/workspace-shell';
import {HelpEntry} from '@/components/help-entry';
import {helpParams} from './help-params';
export const dynamic = 'force-dynamic';
// Signed-in only and never indexed: unpublished proposals and reports must not reach search engines or caches.
export const metadata: Metadata = {title: 'المساعدة وتطوير مسار', robots: {index: false, follow: false}};
export default async function HelpPage({
  searchParams,
}: {
  searchParams: Promise<{tab?: string; idea?: string; ticket?: string; from?: string; workspace?: string}>;
}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const q = await searchParams;
  const ws = spaces.find(w => w.id === q.workspace) ?? spaces[0];
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <HelpEntry {...helpParams(q)} />
    </WorkspaceShell>
  );
}
