'use client';
import {useRef, useState} from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CalendarPlus,
  ChartColumn,
  Check,
  ClipboardList,
  FilePen,
  FileText,
} from 'lucide-react';
import {ScreenShot} from './screen-shot';

// Real screens of the app (sample data), captured with scripts/capture-screens.mjs.
const screens = [
  {
    tab: 'الحضور',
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
    tab: 'الدرجات',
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
    tab: 'الامتحانات',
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
    tab: 'التقارير',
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
    tab: 'الإحصائيات',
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
    tab: 'السنة الجديدة',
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

// Phones: one screen at a time, chosen from a row of buttons (no long scrolling).
// From 640px up: every screen in order along a timeline.
export function LandingScreens() {
  const [active, setActive] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const show = (i: number) => {
    setActive(i);
    tabs.current?.children[i]?.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
    // Back to the buttons, so the new screen starts at its title.
    const top = tabs.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight / 2) window.scrollTo({top: window.scrollY + top - 130, behavior: 'smooth'});
  };
  const next = screens[(active + 1) % screens.length];
  return (
    <>
      <div
        ref={tabs}
        aria-label="اختر الميزة"
        className="-mx-5 mb-6 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:hidden"
      >
        {screens.map((s, i) => (
          <button
            key={s.image}
            type="button"
            aria-pressed={i === active}
            aria-controls={`screen-${s.image}`}
            onClick={() => show(i)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition-colors ${i === active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}
          >
            <s.icon className="size-4" />
            {s.tab}
          </button>
        ))}
      </div>
      <ol className="relative space-y-14 sm:border-r-2 sm:border-primary/25 sm:pr-10">
        {screens.map((s, i) => (
          <li key={s.title} id={`screen-${s.image}`} className={`relative ${i === active ? '' : 'hidden sm:block'}`}>
            <span
              aria-hidden="true"
              className="absolute -right-[49px] top-1 hidden size-6 place-items-center rounded-full border-4 border-background bg-primary sm:grid"
            />
            <p className="text-sm font-bold text-primary">{s.when}</p>
            <div className="mt-2 grid items-start gap-6 lg:grid-cols-[1fr_1.6fr] lg:gap-10">
              <div>
                <h3 className="flex items-start gap-2 text-xl font-bold sm:text-2xl">
                  <s.icon className="mt-1.5 size-5 shrink-0 text-primary" />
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
      <button
        type="button"
        onClick={() => show((active + 1) % screens.length)}
        className="btn-secondary mt-6 w-full gap-2 sm:hidden"
      >
        {active === screens.length - 1 ? 'عُد إلى البداية: ' : 'التالي: '}
        {next.tab}
        <ArrowLeft className="size-4" />
      </button>
    </>
  );
}
