import {redirect, notFound} from 'next/navigation';
import {SettingsManager} from '@/components/settings-manager';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getSettings} from '@/server/settings';
import {getMembers} from '@/server/members';
export const dynamic = 'force-dynamic';
export default async function SettingsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor(),
    spaces = await listWorkspaces(user.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(s => s.id === requested) : spaces[0];
  if (!ws) notFound();
  return (
    <SettingsManager
      key={ws.id}
      initial={await getSettings(user.id, ws.id)}
      members={await getMembers(user.id, ws.id)}
      email={user.email}
    />
  );
}
