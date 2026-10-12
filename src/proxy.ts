import {NextResponse, type NextRequest} from 'next/server';
import {createServerClient} from '@supabase/ssr';
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV !== 'production';
  // «ملفاتي» uploads files from the browser straight to Supabase Storage.
  let storage = '';
  try {
    storage = process.env.NEXT_PUBLIC_SUPABASE_URL ? ' ' + new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : '';
  } catch {
    storage = '';
  }
  const csp = `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'${storage} ${dev ? 'ws:' : ''}; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  let response = NextResponse.next({request: {headers: requestHeaders}});
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key && request.nextUrl.pathname !== '/api/payments/wayl/webhook') {
    const client = createServerClient(url, key, {
      cookieOptions: {sameSite: 'lax', secure: process.env.APP_URL?.startsWith('https:'), path: '/'},
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: items => {
          for (const item of items) request.cookies.set(item.name, item.value);
          response = NextResponse.next({request: {headers: requestHeaders}});
          for (const item of items) response.cookies.set(item.name, item.value, item.options);
        },
      },
    });
    try {
      await client.auth.getClaims();
    } catch {
      /* Domain routes still verify independently. */
    }
  }
  response.headers.set('Content-Security-Policy', csp);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|offline-shell.html|offline-assets/|icons/|sw.js|manifest.webmanifest).*)',
  ],
};
