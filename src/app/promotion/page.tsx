import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getPromotion} from '@/server/promotion';
import {WorkspaceShell} from '@/components/workspace-shell';
import {YearRollover} from '@/components/year-rollover';
export const dynamic = 'force-dynamic';
export default async function PromotionPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const u = await requireActor();
  const spaces = await listWorkspaceRefs(u.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(w => w.id === requested) : spaces[0];
  if (!ws) notFound();
  const s = await getPromotion(u.id, ws.id);
  return (
    <WorkspaceShell workspaceId={ws.id} name={ws.name} school={ws.school_name}>
      <YearRollover key={ws.id} initial={s.grades} />
    </WorkspaceShell>
  );
}
