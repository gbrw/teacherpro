import {NextResponse} from 'next/server';
import {z} from 'zod';
import {createClient} from '@supabase/supabase-js';
import {loginSchema, registerSchema} from '@/domain/validation';
import {supabase} from '@/server/auth';
import {deleteAccount} from '@/server/account';
import {config, readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
const envelope = z
  .object({
    action: z.enum(['login', 'register', 'forgot-password', 'reset-password', 'logout', 'change-email', 'change-password', 'delete-account']),
    email: z.string().optional(),
    password: z.string().optional(),
    currentPassword: z.string().optional(),
    confirm: z.string().optional(),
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
    if (input.data.action === 'delete-account') {
      // The teacher retypes «احذف حسابي»; an account with a password also re-enters it (checked on a separate,
      // unsaved session). Google or Apple accounts have no password, so the phrase alone confirms.
      if (input.data.confirm?.trim() !== 'احذف حسابي') return apiError('INVALID_INPUT', 400);
      const {data, error} = await client.auth.getUser();
      if (error || !data.user) return apiError('UNAUTHENTICATED', 401);
      const providers = (data.user.app_metadata?.providers as string[] | undefined) ?? [data.user.app_metadata?.provider];
      if (providers.includes('email')) {
        const current = z.string().min(1).max(128).safeParse(input.data.currentPassword);
        if (!current.success || !data.user.email) return apiError('WRONG_PASSWORD', 400);
        const check = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
          auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
        });
        const signIn = await check.auth.signInWithPassword({email: data.user.email, password: current.data});
        if (signIn.error) return apiError('WRONG_PASSWORD', 400);
        await check.auth.signOut({scope: 'local'});
      }
      try {
        await deleteAccount(data.user.id, client);
      } catch (e) {
        const code = e instanceof Error ? e.message : '';
        if (code === 'PROTECTED_ADMIN') return apiError('PROTECTED_ADMIN', 409);
        throw e;
      }
      return NextResponse.json({redirect: '/'}, {headers: {'Cache-Control': 'no-store', 'Clear-Site-Data': '"storage"'}});
    }
    const password = z.string().min(12).max(128).safeParse(input.data.password);
    if (!password.success) return apiError('INVALID_INPUT', 400);
    if (input.data.action === 'change-password') {
      // The current password is checked by signing in on a separate, unsaved session; the new password is set on that
      // fresh session, so it also satisfies a "recent sign-in" rule. The teacher's own session stays as it is.
      const current = z.string().min(1).max(128).safeParse(input.data.currentPassword);
      if (!current.success) return apiError('INVALID_INPUT', 400);
      const {data, error} = await client.auth.getUser();
      if (error || !data.user?.email) return apiError('UNAUTHENTICATED', 401);
      const check = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
        auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
      });
      const signIn = await check.auth.signInWithPassword({email: data.user.email, password: current.data});
      if (signIn.error) return apiError('WRONG_PASSWORD', 400);
      const updated = await check.auth.updateUser({password: password.data});
      await check.auth.signOut({scope: 'local'});
      if (updated.error) return apiError(updated.error.code === 'weak_password' ? 'WEAK_PASSWORD' : 'AUTH_FAILED', 400);
      return NextResponse.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
    }
    const {data, error} = await client.auth.getUser();
    if (error || !data.user) return apiError('UNAUTHENTICATED', 401);
    const updated = await client.auth.updateUser({password: password.data});
    if (updated.error) return apiError('AUTH_FAILED', 400);
    return NextResponse.json({redirect: '/dashboard'}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return error instanceof InvalidBody ? apiError('INVALID_INPUT', 400) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
