import {NextResponse, type NextRequest} from 'next/server';
import {createServerClient} from '@supabase/ssr';
import {isAuthRetryableFetchError} from '@supabase/supabase-js';
const protectedPages = [
  '/dashboard',
  '/students',
  '/grades',
  '/attendance',
  '/reports',
  '/stats',
  '/exams',
  '/files',
  '/academic',
  '/promotion',
  '/subscription',
  '/settings',
  '/onboarding',
  '/timetable',
  '/help',
  '/quizzes',
  '/plan-book',
];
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
      cookieOptions: {sameSite: 'lax', secure: process.env.APP_URL?.startsWith('https:'), path: '/', httpOnly: true},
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
      const {data, error} = await client.auth.getClaims();
      // Signed-out visitors to a teacher page are sent to the login page here, before any page is rendered. A dropped
      // connection is not a sign-out; the page itself checks again.
      const path = request.nextUrl.pathname;
      if (
        !data?.claims?.sub &&
        !(error && isAuthRetryableFetchError(error)) &&
        protectedPages.some(p => path === p || path.startsWith(`${p}/`))
      ) {
        const login = NextResponse.redirect(new URL('/login', request.url));
        login.headers.set('Cache-Control', 'private, no-store');
        return login;
      }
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
    '/((?!_next/static|_next/image|favicon.ico|offline-shell.html|offline-assets/|icons/|fonts/|sw.js|manifest.webmanifest).*)',
  ],
};
