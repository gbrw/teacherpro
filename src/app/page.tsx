import Link from 'next/link';
import {ArrowLeft, BookOpen, Layers3, ShieldCheck, Check, Sparkles} from 'lucide-react';
import {Brand} from '@/components/brand';
import {Button} from '@/components/ui/button';
import {ThemeToggle} from '@/components/theme-toggle';
import {ar} from '@/i18n/ar';
import {publicPlans} from '@/server/public-plans';
export default async function Home() {
  const plans = await publicPlans();
  const features = [
    {icon: BookOpen, title: ar.organizing, description: ar.organizingDescription},
    {icon: ShieldCheck, title: ar.identity, description: ar.identityDescription},
    {icon: Layers3, title: ar.future, description: ar.futureDescription},
  ];
  return (
    <main className="mx-auto max-w-7xl px-5 sm:px-10">
      <header className="flex items-center justify-between gap-4 py-7">
        <Brand />
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Button asChild variant="outline">
            <Link href="/login">{ar.login}</Link>
          </Button>
        </div>
      </header>
      <section className="grid items-center gap-12 py-12 md:grid-cols-2 md:py-24">
        <div>
          <p className="mb-7 inline-flex items-center gap-2 rounded-full bg-primary/8 px-4 py-2 text-xs font-semibold text-primary">
            <Sparkles className="size-4" />
            {ar.eyebrow}
          </p>
          <h1 className="max-w-xl text-4xl font-extrabold leading-[1.6] tracking-tight sm:text-5xl">{ar.platform}</h1>
          <p className="mt-5 max-w-lg text-base leading-8 text-muted-foreground">{ar.platformDescription}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/register">
                {ar.start}
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/setup">{ar.setupLink}</Link>
            </Button>
          </div>
          <div className="mt-9 flex flex-wrap gap-5 text-xs text-muted-foreground">
            {[ar.secure, ar.responsive, ar.readable].map(t => (
              <span className="flex items-center gap-1.5" key={t}>
                <Check className="size-4 text-emerald-600" />
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="hero-grid relative overflow-hidden rounded-[32px] bg-[#27223f] p-7 text-white sm:p-10">
          <div className="absolute -left-20 -top-20 size-64 rounded-full bg-[#8b77f7]/20 blur-3xl" />
          <div className="relative">
            <div className="mb-10 flex items-center justify-between">
              <span className="text-sm text-white/60">{ar.brandArabic}</span>
              <GraduationMark />
            </div>
            <p className="text-2xl font-bold leading-10">{ar.tagline}</p>
            <div className="mt-10 space-y-3">
              {[ar.stepIdentity, ar.stepAcademic, ar.stepReview].map((t, i) => (
                <div key={t} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                  <span className="grid size-9 place-items-center rounded-xl bg-[#b4a6ff]/15 text-[#c7bbff]">
                    {i + 1}
                  </span>
                  <span className="text-sm">{t}</span>
                  <Check className="ms-auto size-4 text-[#a4dabf]" />
                </div>
              ))}
            </div>
            <p className="mt-7 text-xs text-white/50">{ar.phase}</p>
          </div>
        </div>
      </section>
      <section className="grid gap-5 pb-16 md:grid-cols-3">
        {features.map(f => (
          <article className="panel p-7" key={f.title}>
            <span className="mb-5 grid size-11 place-items-center rounded-xl bg-primary/8 text-primary">
              <f.icon className="size-5" />
            </span>
            <h2 className="text-lg font-bold">{f.title}</h2>
            <p className="mt-2 text-sm leading-7 text-muted-foreground">{f.description}</p>
          </article>
        ))}
      </section>
      <section aria-labelledby="pricing-title" className="pb-16">
        <div className="mb-7 text-center">
          <h2 id="pricing-title" className="text-2xl font-bold">
            3 أشهر مجانية، ثم اختر باقتك
          </h2>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">
            التجربة الأولى تبدأ مع إنشاء مساحتك. لا يوجد خصم تلقائي؛ التجديد بطلب دفع تختاره.
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {plans.map(plan => (
            <article key={plan.code} className="panel p-6">
              <h3 className="text-lg font-bold">{plan.name}</h3>
              <p className="my-5 text-2xl font-bold">
                {plan.priceIqd.toLocaleString('ar-IQ')} <span className="text-sm font-normal">د.ع</span>
              </p>
              <p className="mb-5 text-sm text-muted-foreground">
                {plan.periodMonths === 12 ? '12 شهرًا' : `${plan.periodMonths.toLocaleString('ar-IQ')} أشهر`} · سعر
                الفترة كاملة
              </p>
              <Button asChild variant="outline">
                <Link href="/register">ابدأ تجربتك المجانية</Link>
              </Button>
            </article>
          ))}
        </div>
        {!plans.length && <p className="text-center text-sm">تعذر تحميل الباقات حاليًا. أعد المحاولة لاحقًا.</p>}
        <p className="mt-5 text-center text-xs leading-6 text-muted-foreground">
          الدفع الإلكتروني حاليًا تجريبي حتى إكمال ربط بوابة الدفع.
        </p>
      </section>
      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">{ar.footer}</footer>
    </main>
  );
}
function GraduationMark() {
  return (
    <span className="grid size-10 place-items-center rounded-xl bg-white/10">
      <BookOpen className="size-5 text-[#c7bbff]" />
    </span>
  );
}
