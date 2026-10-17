import {redirect, notFound} from 'next/navigation';
import {SettingsManager} from '@/components/settings-manager';
import {readiness} from '@/server/config';
import {requireActor, supabase} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getSettings} from '@/server/settings';
export const dynamic = 'force-dynamic';
// Google or Apple accounts have no password to re-enter before deleting the account.
async function hasPassword() {
  const {data} = await (await supabase()).auth.getClaims();
  const meta = data?.claims?.app_metadata as {providers?: string[]; provider?: string} | undefined;
  return (meta?.providers ?? [meta?.provider ?? 'email']).includes('email');
}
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
      email={user.email}
      hasPassword={await hasPassword()}
    />
  );
}
