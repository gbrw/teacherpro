import {redirect, notFound} from 'next/navigation';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {getAdminIdentity, getAdminSnapshot, syncProfileEmail} from '@/server/admin';
import {adminQuerySchema, adminTabs, tabPermission} from '@/domain/admin';
import {AdminManager} from '@/components/admin-manager';
export const dynamic = 'force-dynamic';
export default async function AdminPage({searchParams}: {searchParams: Promise<Record<string, string | undefined>>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor(),
    identity = await getAdminIdentity(user.id);
  if (!identity) notFound();
  await syncProfileEmail(user.id, user.email);
  const params = await searchParams;
  // Notifications link to «مركز الملاحظات والبلاغات» as ?tab=feedback; it opens beside the default tab.
  const feedback = params.tab === 'feedback';
  if (feedback) {
    delete params.tab;
    delete params.ticket;
  }
  const parsed = adminQuerySchema.safeParse({
    ...params,
    tab: params.tab ?? adminTabs.find(t => identity.permissions.includes(tabPermission[t])),
  });
  if (!parsed.success || !identity.permissions.includes(tabPermission[parsed.data.tab])) notFound();
  return (
    <AdminManager
      openFeedback={feedback}
      initial={await getAdminSnapshot(user.id, parsed.data.tab, parsed.data.page, parsed.data.q, parsed.data.filter)}
    />
  );
}
