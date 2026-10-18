import {ShieldCheck, BookOpen, Layers3} from 'lucide-react';
import {Brand} from './brand';
import {SupportButton} from './support-button';
import {ThemeToggle} from './theme-toggle';
import {InstallGuide} from './install-guide';
import {AuthForm} from './auth-form';
import {ReferralCapture} from './referral-capture';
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
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* The app's navy menu colour, with a week of the attendance sheet as teachers will see it. */}
      <aside className="hero-grid hidden flex-col justify-between gap-10 bg-sidebar p-12 text-white lg:flex xl:p-14">
        <Brand light />
        <div>
          <p className="mb-4 text-sm font-semibold text-cyan-300">{ar.eyebrow}</p>
          <h2 className="max-w-md text-3xl font-bold leading-[1.6] xl:text-4xl">{ar.tagline}</h2>
          <SheetPreview />
          <ul className="mt-8 space-y-4 [@media(max-height:800px)]:hidden">
            {[
              {i: BookOpen, t: ar.organizing, d: ar.organizingDescription},
              {i: ShieldCheck, t: ar.identity, d: ar.identityDescription},
              {i: Layers3, t: ar.future, d: ar.futureDescription},
            ].map(f => (
              <li key={f.t} className="flex gap-3">
                <f.i className="mt-0.5 size-5 shrink-0 text-cyan-300" />
                <div>
                  <p className="text-sm font-semibold">{f.t}</p>
                  <p className="mt-0.5 text-sm leading-6 text-white/60">{f.d}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-white/50">{ar.phase}</p>
      </aside>
      <section className="flex flex-col bg-muted/40 px-5 py-6 sm:px-12 sm:py-8">
        <div className="flex items-center justify-between">
          <div className="lg:invisible">
            <Brand />
          </div>
          <div className="flex items-center gap-2">
            <InstallGuide />
            <ThemeToggle />
          </div>
        </div>
        <div className="panel mx-auto my-10 w-full max-w-md p-6 shadow-sm sm:p-9">
          <p className="mb-2 text-sm font-semibold text-primary">{ar.brandArabic}</p>
          <h1 className="text-3xl font-bold leading-relaxed">{title}</h1>
          <p className="mb-8 mt-2 text-sm leading-7 text-muted-foreground">{description}</p>
          {(mode === 'register' || mode === 'login') && <ReferralCapture />}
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

// A small, decorative week of the attendance sheet (the same marks as the real one: ✓ present, ✗ absent, م excused).
const days = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس'];
const marks = [
  ['زينب أحمد', '✓✓✓✓✓'],
  ['علي حسن', '✓✗✓✓✓'],
  ['محمد كريم', '✓✓م✓✓'],
];
function SheetPreview() {
  return (
    <div
      aria-hidden="true"
      className="mt-8 max-w-md overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] text-sm"
    >
      <div className="grid grid-cols-[1.6fr_repeat(5,1fr)] border-b border-white/10 px-4 py-2.5 text-xs text-white/60">
        <span>الطالب</span>
        {days.map(d => (
          <span key={d} className="text-center">
            {d}
          </span>
        ))}
      </div>
      {marks.map(([name, row]) => (
        <div
          key={name}
          className="grid grid-cols-[1.6fr_repeat(5,1fr)] border-b border-white/5 px-4 py-2.5 last:border-0"
        >
          <span className="truncate font-semibold">{name}</span>
          {[...row].map((m, i) => (
            <span
              key={i}
              className={`text-center font-bold ${m === '✓' ? 'text-emerald-300' : m === '✗' ? 'text-rose-300' : 'text-amber-200'}`}
            >
              {m}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
