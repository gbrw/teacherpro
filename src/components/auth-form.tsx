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
      {(mode === 'login' || mode === 'register') && (google || apple) && (
        <>
          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            {ar.or}
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className={`grid gap-3 ${google && apple ? 'sm:grid-cols-2' : ''}`}>
            {google &&
              (enabled ? (
                <Button asChild variant="outline" className="h-12 w-full text-base">
                  <a href="/auth/oauth?provider=google" className="gap-3">
                    <GoogleIcon />
                    {ar.googleLogin}
                  </a>
                </Button>
              ) : (
                <Button disabled variant="outline" className="h-12 w-full text-base">
                  {ar.googleLogin}
                </Button>
              ))}
            {apple &&
              (enabled ? (
                <Button asChild variant="outline" className="h-12 w-full text-base">
                  <a href="/auth/oauth?provider=apple" className="gap-3">
                    <AppleIcon />
                    {ar.appleLogin}
                  </a>
                </Button>
              ) : (
                <Button disabled variant="outline" className="h-12 w-full text-base">
                  {ar.appleLogin}
                </Button>
              ))}
          </div>
        </>
      )}
      <p className="mt-7 text-center text-sm text-muted-foreground">
        {mode === 'login' ? ar.noAccount : mode === 'register' ? ar.haveAccount : ''}{' '}
        <Link className="font-semibold text-primary" href={mode === 'login' ? '/register' : '/login'}>
          {mode === 'login' ? ar.register : ar.backLogin}
        </Link>
      </p>
    </div>
  );
}

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z"
    />
    <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8l4-3z" />
    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
  </svg>
);
const AppleIcon = () => (
  <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true" fill="currentColor">
    <path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4zM13.9 5c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z" />
  </svg>
);
