import 'server-only';
// Google and Apple buttons appear by themselves once the provider is switched on in Supabase (Authentication →
// Sign In / Providers). AUTH_GOOGLE_ENABLED / AUTH_APPLE_ENABLED=true still force them on.
export type OAuthProvider = 'google' | 'apple';
export async function oauthProviders(): Promise<Record<OAuthProvider, boolean>> {
  const forced = {
    google: process.env.AUTH_GOOGLE_ENABLED === 'true',
    apple: process.env.AUTH_APPLE_ENABLED === 'true',
  };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return forced;
  try {
    const r = await fetch(`${url}/auth/v1/settings`, {
      headers: {apikey: key},
      next: {revalidate: 300},
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return forced;
    const external = ((await r.json()) as {external?: Partial<Record<OAuthProvider, boolean>>}).external ?? {};
    return {google: forced.google || !!external.google, apple: forced.apple || !!external.apple};
  } catch {
    return forced;
  }
}
