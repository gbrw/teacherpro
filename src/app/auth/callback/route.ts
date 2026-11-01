import {NextResponse} from 'next/server';
import {safeNext} from '@/domain/validation';
import {supabase} from '@/server/auth';
import {config, readiness} from '@/server/config';
export async function GET(request: Request) {
  if (!readiness()) return NextResponse.redirect(new URL('/setup', request.url));
  const params = new URL(request.url).searchParams;
  try {
    const client = await supabase();
    const code = params.get('code');
    const hash = params.get('token_hash');
    const type = params.get('type');
    if (code) {
      const {error} = await client.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL(safeNext(params.get('next')), config().APP_URL));
    } else if (hash && (type === 'signup' || type === 'recovery' || type === 'email' || type === 'email_change')) {
      const {error} = await client.auth.verifyOtp({token_hash: hash, type});
      if (!error)
        return NextResponse.redirect(
          new URL(
            type === 'recovery'
              ? '/reset-password'
              : type === 'email_change'
                ? '/settings?email=changed'
                : '/dashboard',
            config().APP_URL
          )
        );
    }
  } catch {
    /* Provider details are intentionally not returned. */
  }
  return NextResponse.redirect(new URL('/login?error=auth', config().APP_URL));
}
