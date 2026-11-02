import {redirect, notFound} from 'next/navigation';
import {SettingsManager} from '@/components/settings-manager';
import {readiness} from '@/server/config';
import {requireActor, supabase} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getSettings} from '@/server/settings';
import {schoolProfileOrDefault} from '@/server/school-profile';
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
    spaces = await listWorkspaceRefs(user.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(s => s.id === requested) : spaces[0];
  if (!ws) notFound();
  const [initial, profile, password] = await Promise.all([
    getSettings(user.id, ws.id),
    schoolProfileOrDefault(user.id, ws.id),
    hasPassword(),
  ]);
  return <SettingsManager key={ws.id} initial={initial} hasPassword={password} profile={profile} />;
}
