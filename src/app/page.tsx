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
  ChartColumn,
  Layers3,
  MessageCircle,
  Palette,
  Plus,
  Quote,
  ShieldCheck,
  Smartphone,
  Users,
  WifiOff,
} from 'lucide-react';
import {Brand} from '@/components/brand';
import {ScreenShot} from '@/components/screen-shot';
import {Button} from '@/components/ui/button';
import {ThemeToggle} from '@/components/theme-toggle';
import {PricingTable} from '@/components/pricing-table';
import {ar} from '@/i18n/ar';
import {publicPlans} from '@/server/public-plans';
import {subscriptionWhatsApp} from '@/domain/subscription-request';

// Real screens of the app (sample data), captured with scripts/capture-screens.mjs.
const screens = [
  {
    when: 'كل يوم',
    image: 'attendance',
    icon: CalendarCheck,
    title: 'الحضور الأسبوعي مثل ورقة Excel',
    points: [
      'من الأحد إلى الخميس، وأسابيع كل شهر في تبويبات',
      'ضغطة واحدة: ✓ حاضر، ✗ غائب، ت متأخر، ع بعذر، ج إجازة',
      '«الكل حاضر» لليوم كله، وعدد غيابات الشهر لكل طالب',
    ],
  },
  {
    when: 'كل شهر',
    image: 'grades',
    icon: ClipboardList,
    title: 'الدرجات والنتيجة تُحسب وحدها',
    points: [
      'سجل لكل مادة: يومي، شهري، نصف السنة، النهائي',
      'السعي السنوي والنتيجة النهائية والعامة تلقائيًا',
      'تنقّل بالأسهم واحفظ تلقائيًا أثناء الكتابة',
    ],
  },
  {
    when: 'قبل الامتحان',
    image: 'exams',
    icon: FilePen,
    title: 'منشئ الأسئلة الامتحانية',
    points: [
      'أسئلة وفروع ودرجات، مع صور وأنواع جاهزة',
      'ترقيم «س١/» أو «السؤال الأول:-» وأرقام هندية أو لاتينية',
      'تُحفظ في حسابك وتُطبع بنقرة',
    ],
  },
  {
    when: 'نهاية الفصل',
    image: 'reports',
    icon: FileText,
    title: 'تقارير جاهزة للطباعة',
    points: [
      'اختر التقرير من بطاقة واضحة، وتظهر الحقول المطلوبة فقط',
      'كشف الدرجات الرسمي، تقرير الطالب، الحضور، النتائج',
      'PDF وطباعة وExcel بصيغة A4 عربية',
    ],
  },
  {
    when: 'طوال السنة',
    image: 'stats',
    icon: ChartColumn,
    title: 'الإحصائيات ومتابعة الطلاب',
    points: [
      'نسبة النجاح والحضور لكل صف أو للسنة كلها',
      'قائمة بالطلاب الذين يحتاجون متابعة: غياب متكرر أو درجة دون النجاح',
      'رسالة جاهزة لولي الأمر تنسخها بضغطة',
    ],
  },
  {
    when: 'السنة التالية',
    image: 'new-year',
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
  {icon: Palette, title: 'ألوان تختارها', text: 'وضع فاتح وداكن بخمسة ألوان لكل منهما، وأرقام هندية أو لاتينية.'},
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
  {
    title: 'أنشئ حسابك',
    text: 'بالبريد الإلكتروني خلال دقيقة. الحضور والطلاب مجانًا دائمًا، والدرجات والامتحانات مجانًا 30 يومًا.',
  },
  {title: 'اختر صفوفك وموادك', text: 'حدد نوع مدرستك والصفوف التي تدرّسها؛ الصفوف والمواد الأساسية جاهزة.'},
  {title: 'ابدأ العمل', text: 'أضف الطلاب، سجّل الحضور والدرجات، واطبع تقاريرك.'},
];
const faq = [
  {
    q: 'هل التجربة مجانية فعلًا؟',
    a: 'نعم. الباقة المجانية دائمة للطلاب والصفوف والحضور وتقاريره، وتجرّب الدرجات والامتحانات مجانًا 30 يومًا مرة واحدة. بعدها تختار باقة شهرية أو سنوية، أو تبقى على المجانية دون فقدان أي بيانات.',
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
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-10 sm:py-4">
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
            <Button asChild variant="outline" className="min-h-11 px-4 sm:px-5">
              <Link href="/login">{ar.login}</Link>
            </Button>
          </nav>
        </div>
      </header>
      {/* Phones and tablets: the page sections as a row of chips under the header; they scroll away with the page. */}
      <nav aria-label="أقسام الصفحة" className="border-b border-border lg:hidden">
        <ul className="flex gap-2 overflow-x-auto px-5 py-2.5 [scrollbar-width:none] sm:px-10">
          {[['#register', 'ابدأ مجانًا'] as const, ...links].map(([href, label]) => (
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
      <main className="mx-auto max-w-7xl px-5 sm:px-10">
        <section className="hero-grid relative -mx-5 mt-4 overflow-hidden rounded-[28px] bg-sidebar px-6 pb-0 pt-10 text-white sm:-mx-6 sm:px-12 sm:pt-12 lg:pt-16">
          <div className="grid items-end gap-10 lg:grid-cols-[1fr_1.2fr]">
            <div className="pb-10 lg:pb-16">
              <p className="mb-5 text-sm font-semibold text-cyan-300">{ar.brandArabic}</p>
              <h1 className="max-w-xl text-[2rem] font-extrabold leading-[1.5] text-balance sm:text-5xl sm:leading-[1.35]">
                صفوفك ودرجات طلابك وحضورهم، في مكان واحد.
              </h1>
              <p className="mt-5 max-w-lg text-base leading-8 text-white/75">
                الحضور بضغطة، والنتائج تُحسب وحدها، والتقارير العربية جاهزة للطباعة، على الهاتف والحاسوب وحتى بدون
                إنترنت.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/register"
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-sidebar hover:bg-white/90 sm:w-auto"
                >
                  ابدأ مجانًا · تجربة 30 يومًا
                  <ArrowLeft className="size-4" />
                </Link>
                <a
                  href="#screens"
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-white/25 px-6 text-sm font-semibold hover:bg-white/10 sm:w-auto"
                >
                  شاهد النظام من الداخل
                </a>
              </div>
              <ul className="mt-8 grid gap-2.5 text-sm text-white/70 sm:flex sm:flex-wrap sm:gap-x-6">
                {['دون بطاقة دفع', 'عربي بالكامل', 'يعمل بدون إنترنت'].map(t => (
                  <li className="flex items-center gap-1.5" key={t}>
                    <Check className="size-4 shrink-0 text-cyan-300" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="relative">
              <div className="mx-auto max-h-[460px] w-[82%] max-w-[320px] overflow-hidden rounded-t-[34px] border-[7px] border-b-0 border-white/90 bg-card shadow-2xl sm:max-h-none sm:w-auto sm:max-w-none sm:rounded-b-none sm:rounded-t-2xl sm:border sm:border-b-0 sm:border-white/15">
                <ScreenShot
                  name="dashboard"
                  alt="الصفحة الرئيسية في مسار: المهام اليومية وإحصائيات الصفوف"
                  priority
                  wideSizes="(min-width: 1024px) 55vw, 100vw"
                />
              </div>
              <div className="absolute bottom-6 left-3 hidden w-[24%] overflow-hidden rounded-[20px] border-4 border-white/90 bg-card shadow-2xl sm:block">
                <Image
                  src="/screens/phone-attendance.jpg"
                  alt="تسجيل الحضور الأسبوعي على الهاتف"
                  width={780}
                  height={1560}
                  sizes="20vw"
                />
              </div>
            </div>
          </div>
        </section>

        <section id="screens" aria-labelledby="screens-title" className="scroll-mt-24 py-16 sm:py-20">
          <div className="mb-12 max-w-2xl">
            <h2 id="screens-title" className="text-3xl font-bold sm:text-4xl">
              مسارك خلال السنة الدراسية
            </h2>
            <p className="mt-3 text-base leading-8 text-muted-foreground">
              لقطات حقيقية من النظام ببيانات تجريبية، بترتيب ما تحتاجه من أول يوم حتى السنة التالية.
            </p>
          </div>
          <ol className="relative space-y-14 border-r-2 border-primary/25 pr-7 sm:pr-10">
            {screens.map(s => (
              <li key={s.title} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -right-[37px] top-1 grid size-6 place-items-center rounded-full border-4 border-background bg-primary sm:-right-[49px]"
                />
                <p className="text-sm font-bold text-primary">{s.when}</p>
                <div className="mt-2 grid items-start gap-6 lg:grid-cols-[1fr_1.6fr] lg:gap-10">
                  <div>
                    <h3 className="flex items-center gap-2 text-xl font-bold sm:text-2xl">
                      <s.icon className="size-5 shrink-0 text-primary" />
                      {s.title}
                    </h3>
                    <ul className="mt-4 space-y-3">
                      {s.points.map(p => (
                        <li key={p} className="flex gap-2 text-sm leading-7 text-muted-foreground">
                          <Check className="mt-1.5 size-4 shrink-0 text-success" />
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[32px] border-[7px] border-foreground/85 bg-card shadow-xl sm:max-w-none sm:rounded-xl sm:border sm:border-border sm:shadow-lg">
                    <ScreenShot name={s.image} alt={s.title} />
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" aria-labelledby="features-title" className="scroll-mt-24 py-12">
          <h2 id="features-title" className="mb-8 text-3xl font-bold sm:text-4xl">
            وكل ما يحتاجه المدرّس
          </h2>
          <div className="panel grid divide-y divide-border px-6 sm:grid-cols-2 sm:divide-y-0 sm:px-8">
            {features.map(f => (
              <article
                className="flex gap-4 py-6 sm:border-b sm:border-border sm:[&:nth-last-child(-n+2)]:border-b-0"
                key={f.title}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <f.icon className="size-5" />
                </span>
                <div>
                  <h3 className="font-bold">{f.title}</h3>
                  <p className="mt-1 text-sm leading-7 text-muted-foreground">{f.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="examples-title" className="py-12">
          <div className="mb-8">
            <h2 id="examples-title" className="text-3xl font-bold sm:text-4xl">
              كيف يستخدمه المدرّسون
            </h2>
            <p className="mt-3 text-base leading-8 text-muted-foreground">أمثلة على يوم عمل مع مسار.</p>
          </div>
          <div className="grid gap-8 md:grid-cols-3">
            {examples.map(e => (
              <figure key={e.who} className="flex flex-col border-t border-border pt-5">
                <Quote aria-hidden="true" className="mb-3 size-6 -scale-x-100 text-primary/60" />
                <blockquote className="flex-1 text-sm leading-8">{e.text}</blockquote>
                <figcaption className="mt-4 text-sm font-semibold text-primary">{e.who}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section aria-labelledby="kinds-title" className="py-12">
          <div className="panel grid gap-6 p-6 sm:p-9 lg:grid-cols-[1fr_2fr] lg:items-center">
            <div>
              <span className="mb-4 grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <Layers3 className="size-5" />
              </span>
              <h2 id="kinds-title" className="text-2xl font-bold sm:text-3xl">
                يناسب كل أنواع التعليم في العراق
              </h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                اختر نوع مدرستك، فتظهر صفوفها وموادها الأساسية جاهزة، وأضف مواد الاختصاص بنفسك.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {kinds.map(k => (
                <div key={k.title} className="border-t-4 border-primary/40 pt-4">
                  <h3 className="font-bold">{k.title}</h3>
                  <p className="mt-2 text-sm leading-7 text-muted-foreground">{k.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="steps-title" className="py-12">
          <h2 id="steps-title" className="mb-8 text-3xl font-bold sm:text-4xl">
            ابدأ في ثلاث خطوات
          </h2>
          <ol className="grid gap-8 md:grid-cols-3 md:gap-6">
            {steps.map((s, i) => (
              <li key={s.title} className="relative flex gap-4 md:block">
                {i < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute right-12 top-5 hidden h-0.5 w-[calc(100%-2rem)] bg-primary/25 md:block"
                  />
                )}
                <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground ring-8 ring-background">
                  {i + 1}
                </span>
                <div className="md:mt-4">
                  <h3 className="font-bold">{s.title}</h3>
                  <p className="mt-1 text-sm leading-7 text-muted-foreground">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-24 py-12">
          <div className="mb-8">
            <h2 id="pricing-title" className="text-3xl font-bold sm:text-4xl">
              الباقات والأسعار
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-8 text-muted-foreground">
              الحضور والطلاب مجانًا دائمًا. جرّب الدرجات والامتحانات 30 يومًا مجانًا، ثم اختر باقة شهرية أو سنوية؛
              السنوي يوفّر حتى 30%. الذكاء الاصطناعي ضمن الشاملة PRO.
            </p>
          </div>
          <PricingTable tiers={plans.tiers} free={plans.free} />
          {!plans.tiers.length && (
            <p className="text-center text-sm">تعذر تحميل الباقات حاليًا. أعد المحاولة لاحقًا.</p>
          )}
          <p className="mt-6 text-center text-xs leading-6 text-muted-foreground">
            الأسعار بالدينار العراقي للفترة كاملة. الاشتراك يُطلب عبر واتساب ويُفعَّل بعد الدفع، دون أي تجديد أو خصم
            تلقائي.
          </p>
        </section>

        <section
          id="faq"
          aria-labelledby="faq-title"
          className="grid scroll-mt-24 gap-6 py-12 lg:grid-cols-[1fr_2fr] lg:gap-10"
        >
          <div>
            <h2 id="faq-title" className="text-3xl font-bold sm:text-4xl">
              أسئلة شائعة
            </h2>
            <p className="mt-3 text-base leading-8 text-muted-foreground">
              لم تجد جوابك؟ راسلنا على واتساب أو تيليجرام ونرد عليك.
            </p>
          </div>
          <div className="panel divide-y divide-border px-5 sm:px-6">
            {faq.map(f => (
              <details key={f.q} className="group py-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Plus
                    aria-hidden="true"
                    className="size-5 shrink-0 text-primary transition-transform duration-200 group-open:rotate-45"
                  />
                </summary>
                <p className="pb-2 pt-1 text-sm leading-7 text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="py-12">
          <div className="hero-grid rounded-[28px] bg-sidebar px-6 py-10 text-center text-white sm:p-12">
            <h2 className="text-2xl font-bold sm:text-3xl">جاهز تبدأ؟</h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-7 text-white/70">
              أنشئ حسابك الآن مجانًا، وجرّب الدرجات والامتحانات 30 يومًا.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-white px-6 text-sm font-bold text-sidebar hover:bg-white/90 sm:w-auto"
              >
                ابدأ تجربتك المجانية
              </Link>
              <a
                href={`https://wa.me/${subscriptionWhatsApp}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/25 px-6 text-sm font-semibold hover:bg-white/10 sm:w-auto"
              >
                <MessageCircle className="size-4" />
                تواصل معنا عبر واتساب
              </a>
            </div>
          </div>
        </section>

        <footer className="space-y-3 border-t border-border pb-24 pt-6 text-center text-xs text-muted-foreground sm:pb-6">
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
