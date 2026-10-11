import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  CalendarCheck,
  Check,
  ClipboardList,
  FileText,
  GraduationCap,
  Layers3,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import {Brand} from '@/components/brand';
import {Button} from '@/components/ui/button';
import {ThemeToggle} from '@/components/theme-toggle';
import {PricingTable} from '@/components/pricing-table';
import {ar} from '@/i18n/ar';
import {publicPlans} from '@/server/public-plans';
import {subscriptionWhatsApp} from '@/domain/subscription-request';

const features = [
  {
    icon: Users,
    title: 'الطلاب والشعب',
    text: 'أضف طلابك واحدًا واحدًا أو استوردهم من Excel، مع رمز تلقائي لكل طالب ونقلهم بين الشعب.',
  },
  {
    icon: ClipboardList,
    title: 'الدرجات والنتيجة العامة',
    text: 'سجل درجات لكل مادة، وحساب تلقائي للسعي السنوي والنهائي والدور الثاني والنتيجة العامة.',
  },
  {
    icon: CalendarCheck,
    title: 'الحضور اليومي',
    text: 'حاضر، غائب، متأخر، مجاز، بلمسة واحدة وحفظ تلقائي، مع تنبيه عند تجاوز حد الغياب.',
  },
  {
    icon: FileText,
    title: 'تقارير جاهزة للطباعة',
    text: 'كشوف درجات وحضور ونتائج بصيغة A4 عربية، PDF وExcel، مع تخصيص الأعمدة والترويسة لكل تقرير.',
  },
  {
    icon: GraduationCap,
    title: 'ترحيل السنة الدراسية',
    text: 'انقل الناجحين للصف التالي بضغطة، والمكملين بعد الدور الثاني، مع حفظ تاريخ كل سنة.',
  },
  {
    icon: WifiOff,
    title: 'يعمل دون إنترنت',
    text: 'أدخل الدرجات والحضور حتى بدون شبكة؛ تُرسل تعديلاتك تلقائيًا عند عودة الإنترنت.',
  },
  {
    icon: Smartphone,
    title: 'على الموبايل والحاسوب',
    text: 'واجهة عربية بسيطة تعمل على أي جهاز، ويمكن تثبيتها كتطبيق على الهاتف.',
  },
  {
    icon: ShieldCheck,
    title: 'بياناتك محمية',
    text: 'مساحة مستقلة لكل مدرّس، صلاحيات للكادر، ونسخة احتياطية كاملة لبياناتك متى شئت.',
  },
];
const kinds = [
  {title: 'التعليم الأكاديمي', text: 'الابتدائية والمتوسطة والإعدادية بفرعيها العلمي والأدبي، والثانوية.'},
  {
    title: 'التعليم المهني',
    text: 'ثلاثة صفوف لكل قسم: الحاسوب، الصناعي، التجاري، الفنون التطبيقية، الزراعي، والرياضي.',
  },
  {title: 'التعليم الإسلامي', text: 'من الأول إلى السادس، بمواده الخاصة.'},
];
const steps = [
  {title: 'أنشئ حسابك', text: 'بالبريد الإلكتروني خلال دقيقة، والتجربة مجانية 3 أشهر.'},
  {title: 'اختر صفوفك وموادك', text: 'حدد نوع مدرستك والصفوف التي تدرّسها؛ الصفوف والمواد الأساسية جاهزة.'},
  {title: 'ابدأ العمل', text: 'أضف الطلاب، سجّل الحضور والدرجات، واطبع تقاريرك.'},
];
const faq = [
  {
    q: 'هل التجربة مجانية فعلًا؟',
    a: 'نعم، 3 أشهر كاملة بكل المزايا دون أي دفع. بعدها تختار الباقة والمدة التي تناسبك.',
  },
  {
    q: 'كيف أدفع وأفعّل الاشتراك؟',
    a: 'من صفحة الاشتراك داخل حسابك تضغط «طلب الاشتراك عبر واتساب»، فتصلنا بياناتك والباقة المطلوبة، ونفعّل اشتراكك بعد الدفع.',
  },
  {
    q: 'ماذا يحدث لبياناتي إذا انتهى الاشتراك؟',
    a: 'تبقى محفوظة ويمكنك قراءتها وتصديرها، ويعود التعديل فور التجديد.',
  },
  {
    q: 'هل يمكنني الترقية لباقة أعلى لاحقًا؟',
    a: 'نعم، في أي وقت؛ تُحتسب المدة الجديدة من نهاية اشتراكك الحالي.',
  },
];

export default async function Home() {
  const plans = await publicPlans();
  return (
    <main className="mx-auto max-w-7xl px-5 sm:px-10">
      <header className="flex items-center justify-between gap-4 py-7">
        <Brand />
        <nav className="flex items-center gap-2 sm:gap-3" aria-label="روابط الصفحة">
          <a
            href="#pricing"
            className="hidden text-sm font-semibold text-muted-foreground hover:text-foreground sm:inline"
          >
            الباقات
          </a>
          <ThemeToggle />
          <Button asChild variant="outline">
            <Link href="/login">{ar.login}</Link>
          </Button>
        </nav>
      </header>

      <section className="grid items-center gap-12 py-10 md:grid-cols-2 md:py-20">
        <div>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full bg-primary/8 px-4 py-2 text-xs font-semibold text-primary">
            <Sparkles className="size-4" />
            نظام ذكي لإدارة ومتابعة الطلبة
          </p>
          <h1 className="max-w-xl text-4xl font-extrabold leading-[1.5] tracking-tight sm:text-5xl sm:leading-[1.4]">
            صفوفك ودرجات طلابك وحضورهم، في مكان واحد.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-8 text-muted-foreground">
            مسار يوفّر على المدرّس ساعات من الكتابة والحساب: يسجّل الدرجات والحضور، ويحسب النتائج والدور الثاني
            تلقائيًا، ويطبع تقارير عربية جاهزة، على الموبايل والحاسوب.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/register">
                ابدأ تجربتك المجانية · 3 أشهر
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <a href="#pricing">الباقات والأسعار</a>
            </Button>
          </div>
          <div className="mt-8 flex flex-wrap gap-5 text-xs text-muted-foreground">
            {['دون بطاقة دفع', 'عربي بالكامل', 'يعمل دون إنترنت'].map(t => (
              <span className="flex items-center gap-1.5" key={t}>
                <Check className="size-4 text-emerald-600" />
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="hero-grid relative overflow-hidden rounded-[32px] bg-sidebar p-7 text-white sm:p-10">
          <div className="absolute -left-20 -top-20 size-64 rounded-full bg-teal-400/20 blur-3xl" />
          <div className="relative">
            <p className="text-sm text-white/60">يومك مع مسار</p>
            <p className="mt-3 text-2xl font-bold leading-10">{ar.tagline}</p>
            <div className="mt-8 space-y-3">
              {[
                {icon: CalendarCheck, text: 'حضور الشعبة في أقل من دقيقة'},
                {icon: ClipboardList, text: 'الدرجات والنتيجة العامة تُحسب تلقائيًا'},
                {icon: FileText, text: 'كشف الدرجات جاهز للطباعة PDF'},
                {icon: BarChart3, text: 'نسب النجاح والحضور لكل صف'},
              ].map(({icon: Icon, text}) => (
                <div key={text} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-teal-400/15 text-teal-300">
                    <Icon className="size-4" />
                  </span>
                  <span className="text-sm">{text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="features-title" className="py-12">
        <div className="mb-8 text-center">
          <h2 id="features-title" className="text-2xl font-bold sm:text-3xl">
            كل ما يحتاجه المدرّس
          </h2>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">من أول يوم في السنة الدراسية حتى الترحيل.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(f => (
            <article className="panel p-6" key={f.title}>
              <span className="mb-4 grid size-11 place-items-center rounded-xl bg-primary/8 text-primary">
                <f.icon className="size-5" />
              </span>
              <h3 className="font-bold">{f.title}</h3>
              <p className="mt-2 text-sm leading-7 text-muted-foreground">{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="kinds-title" className="py-12">
        <div className="panel grid gap-6 p-6 sm:p-9 lg:grid-cols-[1fr_2fr] lg:items-center">
          <div>
            <span className="mb-4 grid size-11 place-items-center rounded-xl bg-primary/8 text-primary">
              <Layers3 className="size-5" />
            </span>
            <h2 id="kinds-title" className="text-2xl font-bold">
              يناسب كل أنواع التعليم في العراق
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              اختر نوع مدرستك، فتظهر صفوفها وموادها الأساسية جاهزة، وأضف مواد الاختصاص بنفسك.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {kinds.map(k => (
              <div key={k.title} className="rounded-2xl bg-muted p-5">
                <h3 className="font-bold">{k.title}</h3>
                <p className="mt-2 text-sm leading-7 text-muted-foreground">{k.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="steps-title" className="py-12">
        <h2 id="steps-title" className="mb-8 text-center text-2xl font-bold sm:text-3xl">
          ابدأ في ثلاث خطوات
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="panel flex gap-4 p-6">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-lg font-bold text-white">
                {i + 1}
              </span>
              <div>
                <h3 className="font-bold">{s.title}</h3>
                <p className="mt-1 text-sm leading-7 text-muted-foreground">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-6 py-12">
        <div className="mb-8 text-center">
          <h2 id="pricing-title" className="text-2xl font-bold sm:text-3xl">
            الباقات والأسعار
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">
            ابدأ بتجربة مجانية لمدة 3 أشهر بكل المزايا، ثم اختر الباقة والمدة المناسبة. كلما طالت المدة زاد التوفير.
          </p>
        </div>
        <PricingTable tiers={plans} />
        {!plans.length && <p className="text-center text-sm">تعذر تحميل الباقات حاليًا. أعد المحاولة لاحقًا.</p>}
        <p className="mt-6 text-center text-xs leading-6 text-muted-foreground">
          الأسعار بالدينار العراقي للفترة كاملة. الاشتراك يُطلب عبر واتساب ويُفعَّل بعد الدفع، دون أي تجديد أو خصم
          تلقائي.
        </p>
      </section>

      <section aria-labelledby="faq-title" className="mx-auto max-w-3xl py-12">
        <h2 id="faq-title" className="mb-6 text-center text-2xl font-bold">
          أسئلة شائعة
        </h2>
        <div className="space-y-3">
          {faq.map(f => (
            <details key={f.q} className="panel group p-5">
              <summary className="cursor-pointer list-none font-semibold">{f.q}</summary>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="py-12">
        <div className="hero-grid rounded-[32px] bg-sidebar p-8 text-center text-white sm:p-12">
          <h2 className="text-2xl font-bold sm:text-3xl">جاهز تبدأ؟</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-7 text-white/70">
            أنشئ حسابك الآن وجرّب مسار 3 أشهر مجانًا.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="btn-primary">
              ابدأ تجربتك المجانية
            </Link>
            <a
              href={`https://wa.me/${subscriptionWhatsApp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 px-5 text-sm font-semibold hover:bg-white/10"
            >
              <MessageCircle className="size-4" />
              تواصل معنا عبر واتساب
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">{ar.footer}</footer>
    </main>
  );
}
