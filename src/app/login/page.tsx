import {AuthPage} from '@/components/auth-page';
export const dynamic = 'force-dynamic';
export default async function Page({searchParams}: {searchParams: Promise<{error?: string}>}) {
  return <AuthPage mode="login" authError={(await searchParams).error === 'auth'} />;
}
