import {SupportButton, TelegramIcon, supportTelegram} from '@/components/support-button';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  CalendarCheck,
  CalendarPlus,
  Check,
  ClipboardList,
  FilePen,
  FileText,
  Layers3,
  MessageCircle,
  Palette,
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

// Real screens of the app (sample data), captured with scripts/capture-screens.mjs.
const screens = [
  {
    image: '/screens/attendance.jpg',
    icon: CalendarCheck,
    title: 'الحضور الأسبوعي مثل ورقة Excel',
    points: [
      'من الأحد إلى الخميس، وأسابيع كل شهر في تبويبات',
      'ضغطة واحدة: ✓ حاضر، ✗ غائب، م مجاز',
      '«الكل حاضر» لليوم كله، وعدد غيابات الشهر لكل طالب',
    ],
  },
  {
    image: '/screens/grades.jpg',
    icon: ClipboardList,
    title: 'الدرجات والنتيجة تُحسب وحدها',
    points: [
      'سجل لكل مادة: يومي، شهري، نصف السنة، النهائي',
      'السعي السنوي والنتيجة النهائية والعامة تلقائيًا',
      'تنقّل بالأسهم واحفظ تلقائيًا أثناء الكتابة',
    ],
  },
  {
    image: '/screens/reports.jpg',
    icon: FileText,
    title: 'تقارير جاهزة للطباعة',
    points: [
      'اختر التقرير من بطاقة واضحة، وتظهر الحقول المطلوبة فقط',
      'كشف الدرجات الرسمي، تقرير الطالب، الحضور، النتائج',
      'PDF وطباعة وExcel بصيغة A4 عربية',
    ],
  },
  {
    image: '/screens/exams.jpg',
    icon: FilePen,
    title: 'مصمّم الأسئلة الامتحانية',
    points: [
      'أسئلة وفروع ودرجات، مع صور وأنواع جاهزة',
      'ترقيم «س١/» أو «السؤال الأول:-» وأرقام هندية أو لاتينية',
      'تُحفظ في حسابك وتُطبع بنقرة',
    ],
  },
  {
    image: '/screens/new-year.jpg',
    icon: CalendarPlus,
    title: 'سنة جديدة بضغطة زر',
    points: [
      'ينتقل الناجحون إلى الصف التالي تلقائيًا',
      'يبقى الراسبون في صفوفهم، ويغادر المتخرجون',
      'السنة السابقة تُحفظ في الأرشيف كما هي',
    ],
  },
];
const features = [
  {icon: Users, title: 'الطلاب والشعب', text: 'أضف طلابك أو استوردهم من Excel، مع رمز تلقائي لكل طالب.'},
  {icon: WifiOff, title: 'يعمل بدون إنترنت', text: 'تابع الحضور والدرجات عند انقطاع الشبكة؛ تُرسل وحدها عند عودته.'},
  {icon: Smartphone, title: 'على الهاتف والحاسوب', text: 'واجهة عربية بسيطة، وتُثبَّت كتطبيق على الهاتف.'},
  {icon: Palette, title: 'ألوان تختارها', text: 'وضع فاتح وداكن، وخمسة ألوان لكل وضع، وأرقام هندية أو لاتينية.'},
  {icon: ShieldCheck, title: 'بياناتك خاصة بك', text: 'لا يراها غيرك، مع نسخة احتياطية كاملة تنزّلها متى شئت.'},
  {icon: Layers3, title: 'كل أنواع التعليم', text: 'أكاديمي ومهني وإسلامي، بصفوفه ومواده الأساسية جاهزة.'},
];
// Typical uses, written as examples (not quotes from named people).
const examples = [
  {
    who: 'مدرّس رياضيات · 3 شعب في المتوسطة',
    text: 'يسجّل حضور الشعبة في أقل من دقيقة بزر «الكل حاضر» ثم يصحّح الغائبين فقط، ويطبع كشف الدرجات الرسمي آخر الشهر دون حساب يدوي.',
  },
  {
    who: 'مدرّسة لغة عربية · الإعدادية بفرعيها',
    text: 'تكتب الدرجات على الهاتف في الصف حتى مع ضعف الإنترنت، وتُرسل وحدها عند عودة الشبكة، وتصدّر النتائج إلى Excel للإدارة.',
  },
  {
    who: 'مدرّس في مدرسة مهنية · قسم الكهرباء',
    text: 'في بداية السنة يضغط «ابدأ السنة الجديدة»، فينتقل طلابه إلى الصف التالي وتبقى سنة العام الماضي في الأرشيف للمراجعة.',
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
    q: 'هل يعمل بدون إنترنت؟',
    a: 'نعم. تُحفظ نسخة من صفوفك على جهازك تلقائيًا، وإذا انقطع الإنترنت تتابع الحضور والدرجات، وتُرسل تعديلاتك وحدها عند عودته.',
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
const links = [
  ['#screens', 'من داخل مسار'],
  ['#features', 'المزايا'],
  ['#pricing', 'الباقات'],
  ['#faq', 'أسئلة شائعة'],
] as const;

export default async function Home() {
  const plans = await publicPlans();
  return (
    <div>
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-10">
          <Brand />
          <nav className="flex items-center gap-1 sm:gap-2" aria-label="روابط الصفحة">
            {links.map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground lg:inline"
              >
                {label}
              </a>
            ))}
            <ThemeToggle />
            <Button asChild variant="outline">
              <Link href="/login">{ar.login}</Link>
            </Button>
          </nav>
        </div>
        {/* Phones and tablets: the page sections as a row of chips right under the header. */}
        <nav aria-label="أقسام الصفحة" className="border-t border-border lg:hidden">
          <ul className="flex gap-2 overflow-x-auto px-5 py-2.5 [scrollbar-width:none] sm:px-10">
            {[...links, ['#register', 'ابدأ مجانًا'] as const].map(([href, label]) => (
              <li key={href} className="shrink-0">
                <a
                  href={href === '#register' ? '/register' : href}
                  className={`inline-flex min-h-9 items-center rounded-full border px-4 text-sm font-semibold ${href === '#register' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-7xl px-5 sm:px-10">
        <section className="grid items-center gap-12 py-12 lg:grid-cols-[1fr_1.15fr] lg:py-20">
          <div>
            <p className="mb-6 inline-flex items-center gap-2 rounded-full bg-primary/8 px-4 py-2 text-xs font-semibold text-primary">
              <Sparkles className="size-4" />
              نظام ذكي لإدارة ومتابعة الطلبة
            </p>
            <h1 className="max-w-xl text-4xl font-extrabold leading-[1.5] tracking-tight sm:text-5xl sm:leading-[1.4]">
              صفوفك ودرجات طلابك وحضورهم، في مكان واحد.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-8 text-muted-foreground">
              مسار يوفّر على المدرّس ساعات من الكتابة والحساب: الحضور بضغطة، والنتائج تُحسب وحدها، والتقارير العربية
              جاهزة للطباعة، على الهاتف والحاسوب وحتى بدون إنترنت.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/register">
                  ابدأ تجربتك المجانية · 3 أشهر
                  <ArrowLeft className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <a href="#screens">شاهد النظام من الداخل</a>
              </Button>
            </div>
            <div className="mt-8 flex flex-wrap gap-5 text-xs text-muted-foreground">
              {['دون بطاقة دفع', 'عربي بالكامل', 'يعمل بدون إنترنت'].map(t => (
                <span className="flex items-center gap-1.5" key={t}>
                  <Check className="size-4 text-emerald-600" />
                  {t}
                </span>
              ))}
            </div>
          </div>
          <div className="relative pb-10 lg:pb-0">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
              <div className="flex items-center gap-1.5 border-b border-border bg-muted px-4 py-2.5" aria-hidden="true">
                <span className="size-2.5 rounded-full bg-red-400" />
                <span className="size-2.5 rounded-full bg-amber-400" />
                <span className="size-2.5 rounded-full bg-emerald-400" />
              </div>
              <Image
                src="/screens/dashboard.jpg"
                alt="الصفحة الرئيسية في مسار: المهام اليومية وإحصائيات الصفوف"
                width={2560}
                height={1600}
                priority
                sizes="(min-width: 1024px) 55vw, 100vw"
              />
            </div>
            <div className="absolute -bottom-2 left-2 w-[28%] overflow-hidden rounded-[22px] border-4 border-foreground/80 bg-card shadow-2xl sm:left-6">
              <Image
                src="/screens/phone-attendance.jpg"
                alt="تسجيل الحضور الأسبوعي على الهاتف"
                width={780}
                height={1560}
                sizes="20vw"
              />
            </div>
          </div>
        </section>

        <section id="screens" aria-labelledby="screens-title" className="scroll-mt-24 py-12">
          <div className="mb-10 text-center">
            <h2 id="screens-title" className="text-2xl font-bold sm:text-3xl">
              من داخل مسار
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              لقطات حقيقية من النظام ببيانات تجريبية: هذا ما ستراه بعد التسجيل.
            </p>
          </div>
          <div className="space-y-16">
            {screens.map((s, i) => (
              <article key={s.title} className="grid items-center gap-8 lg:grid-cols-[1fr_1.4fr]">
                <div className={i % 2 ? 'lg:order-2' : ''}>
                  <span className="mb-4 grid size-11 place-items-center rounded-xl bg-primary/8 text-primary">
                    <s.icon className="size-5" />
                  </span>
                  <h3 className="text-xl font-bold sm:text-2xl">{s.title}</h3>
                  <ul className="mt-4 space-y-3">
                    {s.points.map(p => (
                      <li key={p} className="flex gap-2 text-sm leading-7 text-muted-foreground">
                        <Check className="mt-1.5 size-4 shrink-0 text-emerald-600" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
                  <Image
                    src={s.image}
                    alt={s.title}
                    width={2560}
                    height={1600}
                    sizes="(min-width: 1024px) 58vw, 100vw"
                  />
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="scroll-mt-24 py-12">
          <div className="mb-8 text-center">
            <h2 id="features-title" className="text-2xl font-bold sm:text-3xl">
              وكل ما يحتاجه المدرّس
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">
              من أول يوم في السنة الدراسية حتى بداية السنة التالية.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

        <section aria-labelledby="examples-title" className="py-12">
          <div className="mb-8 text-center">
            <h2 id="examples-title" className="text-2xl font-bold sm:text-3xl">
              كيف يستخدمه المدرّسون
            </h2>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">أمثلة على يوم عمل مع مسار.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {examples.map(e => (
              <figure key={e.who} className="panel flex flex-col p-6">
                <span className="mb-3 w-fit rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                  مثال
                </span>
                <blockquote className="flex-1 text-sm leading-8">{e.text}</blockquote>
                <figcaption className="mt-4 border-t border-border pt-3 text-xs font-semibold text-muted-foreground">
                  {e.who}
                </figcaption>
              </figure>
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
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-lg font-bold text-primary-foreground">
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

        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-24 py-12">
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

        <section id="faq" aria-labelledby="faq-title" className="mx-auto max-w-3xl scroll-mt-24 py-12">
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

        <footer className="space-y-3 border-t border-border py-6 text-center text-xs text-muted-foreground">
          <a
            href={supportTelegram}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#229ED9]/10 px-4 py-2 text-sm font-bold text-[#1b7fae] hover:bg-[#229ED9]/20 dark:text-[#5ec2f0]"
          >
            <TelegramIcon className="size-4" />
            {ar.support.footer}
          </a>
          <p>{ar.footer}</p>
        </footer>
        <SupportButton />
      </main>
    </div>
  );
}
