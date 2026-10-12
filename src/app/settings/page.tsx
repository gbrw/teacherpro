import {redirect, notFound} from 'next/navigation';
import {SettingsManager} from '@/components/settings-manager';
import {readiness} from '@/server/config';
import {requireActor, supabase} from '@/server/auth';
import {listWorkspaces} from '@/server/workspaces';
import {getSettings} from '@/server/settings';
export const dynamic = 'force-dynamic';
export default async function SettingsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor(),
    spaces = await listWorkspaces(user.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace,
    ws = requested ? spaces.find(s => s.id === requested) : spaces[0];
  if (!ws) notFound();
  // An email change waiting for confirmation (Supabase keeps it as new_email until every link is opened).
  let pendingEmail = '';
  try {
    pendingEmail = (await (await supabase()).auth.getUser()).data.user?.new_email ?? '';
  } catch {
    pendingEmail = '';
  }
  return (
    <SettingsManager
      key={ws.id}
      initial={await getSettings(user.id, ws.id)}
      email={user.email}
      pendingEmail={pendingEmail}
    />
  );
}
