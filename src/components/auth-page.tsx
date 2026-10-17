import {ShieldCheck, BookOpen, Layers3} from 'lucide-react';
import {Brand} from './brand';
import {SupportButton} from './support-button';
import {ThemeToggle} from './theme-toggle';
import {InstallGuide} from './install-guide';
import {AuthForm} from './auth-form';
import {ar} from '@/i18n/ar';
import Link from 'next/link';
import {Button} from './ui/button';
import {localDemoEnabled} from '@/server/demo';
import {readiness} from '@/server/config';
import {oauthProviders} from '@/server/oauth';
export async function AuthPage({
  mode,
  authError = false,
}: {
  mode: 'login' | 'register' | 'forgot-password' | 'reset-password';
  authError?: boolean;
}) {
  const demo = await localDemoEnabled();
  const providers = readiness() ? await oauthProviders() : {google: false, apple: false};
  const title =
    mode === 'login'
      ? ar.welcome
      : mode === 'register'
        ? ar.registerTitle
        : mode === 'forgot-password'
          ? ar.resetTitle
          : ar.resetPasswordTitle;
  const description =
    mode === 'login'
      ? ar.loginDescription
      : mode === 'register'
        ? ar.registerDescription
        : mode === 'forgot-password'
          ? ar.resetDescription
          : ar.sessionResetHint;
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_1fr]">
      <aside className="hero-grid hidden flex-col justify-between bg-sidebar p-14 text-white lg:flex">
        <Brand light />
        <div>
          <p className="mb-5 text-sm text-[#b9aafb]">{ar.eyebrow}</p>
          <h2 className="max-w-lg text-4xl font-bold leading-[1.7]">{ar.tagline}</h2>
          <div className="mt-12 space-y-7">
            {[
              {i: BookOpen, t: ar.organizing, d: ar.organizingDescription},
              {i: ShieldCheck, t: ar.identity, d: ar.identityDescription},
              {i: Layers3, t: ar.future, d: ar.futureDescription},
            ].map(f => (
              <div key={f.t} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/8">
                  <f.i className="size-5 text-cyan-300" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{f.t}</p>
                  <p className="mt-1 text-xs leading-6 text-white/50">{f.d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-white/40">{ar.phase}</p>
      </aside>
      <section className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <div className="lg:invisible">
            <Brand />
          </div>
          <div className="flex items-center gap-2">
            <InstallGuide />
            <ThemeToggle />
          </div>
        </div>
        <div className="mx-auto my-auto w-full max-w-md py-12">
          <p className="mb-3 text-xs font-semibold text-primary">{ar.brandArabic}</p>
          <h1 className="text-3xl font-bold leading-relaxed">{title}</h1>
          <p className="mb-9 mt-3 text-sm leading-7 text-muted-foreground">{description}</p>
          <AuthForm
            mode={mode}
            authError={authError}
            enabled={readiness()}
            google={providers.google}
            apple={providers.apple}
          />
          {demo && (mode === 'login' || mode === 'register') && (
            <Button asChild variant="outline" className="mt-5 w-full">
              <Link href="/demo">{ar.enterDemo}</Link>
            </Button>
          )}
        </div>
        <p className="text-center text-xs leading-6 text-muted-foreground">{ar.privacy}</p>
      </section>
      <SupportButton />
    </main>
  );
}
