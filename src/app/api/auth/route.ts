import {NextResponse} from 'next/server';
import {z} from 'zod';
import {loginSchema, registerSchema} from '@/domain/validation';
import {supabase} from '@/server/auth';
import {config, readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
const envelope = z
  .object({
    action: z.enum(['login', 'register', 'forgot-password', 'reset-password', 'logout', 'change-email']),
    email: z.string().optional(),
    password: z.string().optional(),
  })
  .strict();
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const input = envelope.safeParse(await readJson(request, 4096));
    if (!input.success) return apiError('INVALID_INPUT', 400);
    if (!(await rateLimit(request, 'auth'))) return apiError('RATE_LIMITED', 429);
    const client = await supabase();
    const env = config();
    if (input.data.action === 'logout') {
      const {error} = await client.auth.signOut({scope: 'local'});
      if (error) return apiError('AUTH_FAILED', 400);
      return NextResponse.json(
        {redirect: '/login'},
        {headers: {'Cache-Control': 'no-store', 'Clear-Site-Data': '"storage"'}}
      );
    }
    if (input.data.action === 'login' || input.data.action === 'register') {
      const values = (input.data.action === 'register' ? registerSchema : loginSchema).safeParse({
        email: input.data.email,
        password: input.data.password,
      });
      if (!values.success) return apiError('INVALID_INPUT', 400);
      const result =
        input.data.action === 'login'
          ? await client.auth.signInWithPassword(values.data)
          : await client.auth.signUp({...values.data, options: {emailRedirectTo: `${env.APP_URL}/auth/callback`}});
      if (result.error) return apiError('AUTH_FAILED', 400);
      return NextResponse.json(result.data.session ? {redirect: '/dashboard'} : {sent: true}, {
        headers: {'Cache-Control': 'no-store'},
      });
    }
    if (input.data.action === 'forgot-password') {
      const email = z.email().max(254).safeParse(input.data.email);
      if (!email.success) return apiError('INVALID_INPUT', 400);
      await client.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${env.APP_URL}/auth/callback?next=/reset-password`,
      });
      // Do not disclose whether the email exists or whether the provider accepted it.
      return NextResponse.json({sent: true}, {headers: {'Cache-Control': 'no-store'}});
    }
    if (input.data.action === 'change-email') {
      // The teacher's own sign-in email: the provider sends a confirmation link, and the change applies once confirmed.
      const email = z.email().max(254).safeParse(input.data.email?.trim().toLowerCase());
      if (!email.success) return apiError('INVALID_INPUT', 400);
      const {data, error} = await client.auth.getUser();
      if (error || !data.user) return apiError('UNAUTHENTICATED', 401);
      if (data.user.email?.toLowerCase() === email.data) return apiError('NO_CHANGE', 409);
      const updated = await client.auth.updateUser(
        {email: email.data},
        {emailRedirectTo: `${env.APP_URL}/auth/callback?next=/settings`}
      );
      if (updated.error) return apiError('AUTH_FAILED', 400);
      return NextResponse.json({sent: true}, {headers: {'Cache-Control': 'no-store'}});
    }
    const password = z.string().min(12).max(128).safeParse(input.data.password);
    if (!password.success) return apiError('INVALID_INPUT', 400);
    const {data, error} = await client.auth.getUser();
    if (error || !data.user) return apiError('UNAUTHENTICATED', 401);
    const updated = await client.auth.updateUser({password: password.data});
    if (updated.error) return apiError('AUTH_FAILED', 400);
    return NextResponse.json({redirect: '/dashboard'}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return error instanceof InvalidBody ? apiError('INVALID_INPUT', 400) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
