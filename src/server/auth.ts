import 'server-only';
import {createServerClient} from '@supabase/ssr';
import {isAuthRetryableFetchError} from '@supabase/supabase-js';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {config} from './config';
export async function supabase() {
  const env = config();
  const jar = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    // HttpOnly: page scripts never see the session; the browser talks to Supabase only through signed links.
    cookieOptions: {sameSite: 'lax', secure: env.APP_URL.startsWith('https:'), path: '/', httpOnly: true},
    cookies: {
      getAll: () => jar.getAll(),
      setAll: items => {
        try {
          for (const item of items) jar.set(item.name, item.value, item.options);
        } catch {
          /* Server Components refresh through proxy. */
        }
      },
    },
  });
}
// getClaims verifies the access token locally when the project uses asymmetric JWT keys (and falls back to the Auth server otherwise),
// removing a network round trip from every API call. Account and membership status are still rechecked in the database.
export type Actor = {id: string; email: string | undefined};
export async function actor(): Promise<Actor | null> {
  const client = await supabase();
  let {data, error} = await client.auth.getClaims();
  // A dropped connection while refreshing is not a sign-out: try once more, then show the error page instead of
  // sending the teacher to the login screen.
  if (error && isAuthRetryableFetchError(error)) {
    await new Promise(r => setTimeout(r, 400));
    ({data, error} = await client.auth.getClaims());
    if (error && isAuthRetryableFetchError(error)) throw error;
  }
  if (error || !data?.claims?.sub) return null;
  return {id: data.claims.sub, email: typeof data.claims.email === 'string' ? data.claims.email : undefined};
}
export async function requireActor() {
  const user = await actor();
  if (!user) redirect('/login');
  return user;
}
