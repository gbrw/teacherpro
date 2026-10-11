import {redirect} from 'next/navigation';
import {AuthPage} from '@/components/auth-page';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (readiness() && !(await actor())) redirect('/forgot-password');
  return <AuthPage mode="reset-password" />;
}
