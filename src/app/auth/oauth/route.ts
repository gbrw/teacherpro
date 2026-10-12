import {NextResponse} from 'next/server';
import {supabase} from '@/server/auth';
import {config, readiness} from '@/server/config';
import {rateLimit} from '@/server/http';
import {oauthProviders} from '@/server/oauth';
export async function GET(request: Request) {
  const fallback = new URL('/login?error=auth', request.url);
  if (!readiness()) return NextResponse.redirect(new URL('/setup', request.url));
  const provider = new URL(request.url).searchParams.get('provider');
  if ((provider !== 'google' && provider !== 'apple') || !(await oauthProviders())[provider])
    return NextResponse.redirect(fallback);
  try {
    if (!(await rateLimit(request, 'oauth'))) return NextResponse.redirect(fallback);
    const client = await supabase();
    const {data, error} = await client.auth.signInWithOAuth({
      provider,
      options: {redirectTo: `${config().APP_URL}/auth/callback`, skipBrowserRedirect: true},
    });
    if (error || !data.url) return NextResponse.redirect(fallback);
    return NextResponse.redirect(data.url);
  } catch {
    return NextResponse.redirect(fallback);
  }
}
