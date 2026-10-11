'use client';
import Link from 'next/link';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {inviteTokenPattern, pendingInviteKey} from '@/domain/members';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {Loader2, ArrowLeft} from 'lucide-react';
import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {ar} from '@/i18n/ar';
type Mode = 'login' | 'register' | 'forgot-password' | 'reset-password';
const schema = z.object({email: z.string(), password: z.string()});
export function AuthForm({
  mode,
  enabled,
  google,
  apple,
  authError = false,
}: {
  mode: Mode;
  enabled: boolean;
  google: boolean;
  apple: boolean;
  authError?: boolean;
}) {
  const [message, setMessage] = useState(authError ? ar.authError : '');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const {register, handleSubmit} = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {email: '', password: ''},
  });
  async function submit(values: z.infer<typeof schema>) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: mode, ...values}),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error?.code === 'RATE_LIMITED' ? ar.rateLimited : ar.authError);
        return;
      }
      if (data.redirect) {
        let invite = '';
        try {
          invite = localStorage.getItem(pendingInviteKey) ?? '';
        } catch {
          /* Optional convenience. */
        }
        router.replace(inviteTokenPattern.test(invite) ? `/invite/${invite}` : '/dashboard');
        router.refresh();
        return;
      }
      setMessage(mode === 'reset-password' ? ar.passwordUpdated : ar.sent);
    } catch {
      setMessage(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  const text =
    mode === 'login'
      ? ar.login
      : mode === 'register'
        ? ar.register
        : mode === 'reset-password'
          ? ar.updatePassword
          : ar.reset;
  return (
    <div>
      {!enabled && (
        <div className="mb-6 rounded-xl border border-amber-500/20 bg-amber-500/8 p-4 text-sm leading-7" role="status">
          {ar.notConfigured} ·{' '}
          <Link className="text-primary underline" href="/setup">
            {ar.setupLink}
          </Link>
        </div>
      )}
      {(mode === 'login' || mode === 'register') && (google || apple) && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {google &&
              (enabled ? (
                <Button asChild variant="outline">
                  <a href="/auth/oauth?provider=google">{ar.googleLogin}</a>
                </Button>
              ) : (
                <Button disabled variant="outline">
                  {ar.googleLogin}
                </Button>
              ))}
            {apple &&
              (enabled ? (
                <Button asChild variant="outline">
                  <a href="/auth/oauth?provider=apple">{ar.appleLogin}</a>
                </Button>
              ) : (
                <Button disabled variant="outline">
                  {ar.appleLogin}
                </Button>
              ))}
          </div>
          <p className="my-6 text-center text-xs text-muted-foreground">{ar.or}</p>
        </>
      )}
      <form onSubmit={handleSubmit(submit)} className="space-y-5">
        {mode !== 'reset-password' && (
          <label className="field">
            <span>{ar.email}</span>
            <Input
              dir="ltr"
              type="email"
              autoComplete="email"
              placeholder={ar.emailPlaceholder}
              required
              maxLength={254}
              {...register('email')}
            />
          </label>
        )}
        {mode !== 'forgot-password' && (
          <label className="field">
            <span>{mode === 'reset-password' ? ar.newPassword : ar.password}</span>
            <Input
              dir="ltr"
              type="password"
              required
              minLength={mode === 'login' ? 1 : 12}
              maxLength={128}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              {...register('password')}
            />
            {mode !== 'login' && <small className="text-muted-foreground">{ar.passwordHint}</small>}
          </label>
        )}
        {mode === 'login' && (
          <Link className="block text-sm text-primary" href="/forgot-password">
            {ar.forgot}
          </Link>
        )}
        {message && (
          <p role="status" className="rounded-xl bg-muted p-4 text-sm leading-7">
            {message}
          </p>
        )}
        <Button className="w-full" type="submit" disabled={!enabled || busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowLeft className="size-4" />}
          {busy ? ar.pending : text}
        </Button>
      </form>
      <p className="mt-7 text-center text-sm text-muted-foreground">
        {mode === 'login' ? ar.noAccount : mode === 'register' ? ar.haveAccount : ''}{' '}
        <Link className="font-semibold text-primary" href={mode === 'login' ? '/register' : '/login'}>
          {mode === 'login' ? ar.register : ar.backLogin}
        </Link>
      </p>
    </div>
  );
}
