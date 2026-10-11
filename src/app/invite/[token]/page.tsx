import {redirect} from 'next/navigation';
import {readiness} from '@/server/config';
import {actor} from '@/server/auth';
import {hasProfile} from '@/server/members';
import {InviteAccept} from '@/components/invite-accept';
import {inviteTokenPattern} from '@/domain/members';
export const dynamic = 'force-dynamic';
export default async function InvitePage({params}: {params: Promise<{token: string}>}) {
  if (!readiness()) redirect('/setup');
  const {token} = await params;
  if (!inviteTokenPattern.test(token))
    return (
      <main className="mx-auto max-w-lg p-6">
        <h1 className="text-2xl font-bold">رابط غير صالح</h1>
        <p className="mt-4 leading-7">تحقق من نسخ الرابط كاملًا، أو اطلب رابطًا جديدًا من مالك المساحة.</p>
      </main>
    );
  const user = await actor();
  return <InviteAccept token={token} signedIn={!!user} needsName={user ? !(await hasProfile(user.id)) : false} />;
}
