import {latinDigits, normalizeArabic, textKey, type AskPlan} from './ask';

// The fast path of «اسأل مسار»: common questions (absences, pass and fail, averages, grades, counts, the monthly
// grades) are understood right here from their words, in any common Iraqi phrasing, and answered at once without the
// AI. Anything it is not sure about returns null and goes to the AI planner.
export type LocalContext = {today: string; classes: {name: string; sections: string[]}[]; subjects: string[]};
type Condition = NonNullable<AskPlan['where']>[number];

const months: [string, number][] = [
  ['كانون الثاني', 1],
  ['تشرين الثاني', 11],
  ['تشرين الاول', 10],
  ['كانون الاول', 12],
  ['شباط', 2],
  ['اذار', 3],
  ['نيسان', 4],
  ['ايار', 5],
  ['حزيران', 6],
  ['تموز', 7],
  ['ايلول', 9],
];
// [found in the question as written (any prefix on the first word), removed from the simplified question, label].
// Read as written so «الشهر بالثاني» (the month, in the second class) is not «الشهر الثاني».
const ordinals: [RegExp, RegExp, string][] = [
  [/\S*شهر (?:ال)?(?:اول|1)\b/, /\S*شهر (?:اول|1)\b/, 'الشهر الأول'],
  [/\S*شهر (?:ال)?(?:ثاني|تاني|2)\b/, /\S*شهر (?:ثاني|تاني|2)\b/, 'الشهر الثاني'],
  [/\S*شهر (?:ال)?(?:ثالث|تالت|3)\b/, /\S*شهر (?:ثالث|تالت|3)\b/, 'الشهر الثالث'],
];
const termColumns: [RegExp, RegExp, string][] = [
  [/\S*نصف (?:ال)?سنه\b/, /\S*نصف سنه\b/, 'نصف السنة'],
  [/\S*(?:نهائي|وزاري)\b/, /(?:\S*امتحان )?\S*(?:نهائي|وزاري)\b/, 'الامتحان النهائي'],
  [/\S*فصل (?:ال)?(?:اول|1)\b/, /\S*فصل (?:اول|1)\b/, 'الفصل الأول'],
  [/\S*فصل (?:ال)?(?:ثاني|2)\b/, /\S*فصل (?:ثاني|2)\b/, 'الفصل الثاني'],
];
// JavaScript's \b only knows Latin letters; Arabic words are bounded by spaces (the question is padded with them).
const WB = String.raw`(?:(?<!\S)|(?!\S))`;
const fix = (re: RegExp) => new RegExp(re.source.replaceAll(String.raw`\b`, WB), re.flags);
const has = (q: string, re: RegExp) => fix(re).test(q);
const pad = (s: string) => ` ${s} `;
// Finds the longest of `names` written in the question (whole words), and removes it so it is not read twice.
function take(q: string, names: string[]) {
  let best: {name: string; key: string} | null = null;
  for (const name of names) {
    const key = textKey(name);
    if (key && pad(q).includes(pad(key)) && (!best || key.length > best.key.length)) best = {name, key};
  }
  return best ? {name: best.name, rest: pad(q).replace(pad(best.key), ' ').trim()} : {name: null, rest: q};
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function localPlan(question: string, c: LocalContext): AskPlan | null {
  let q = ` ${textKey(latinDigits(question).replace(/[؟?!.,،:؛]/g, ' '))} `.replace(/\s+/g, ' ');
  // How-to questions, page requests and changes are for the AI (or not allowed): never guessed here.
  if (has(q, /\b(?:كيف|شلون|طريقه|وين|اين|خذني|افتح|ليش|لماذا|سجل|اضف|ضيف|احذف|امسح|عدل|غير)\b/)) return null;
  const where: Condition[] = [];
  const title: string[] = [];
  // The monthly grades and the term columns: read before the class names (so «الشهر الأول» is not the class «الأول»).
  let monthOrder: string | null = null;
  const written = ` ${normalizeArabic(latinDigits(question))} `;
  for (const [seen, re, label] of ordinals)
    if (has(written, seen)) {
      monthOrder = label;
      q = q.replace(fix(re), ' ');
    }
  const monthly = !!monthOrder || has(q, /\bشهري(?:ه|ات)?\b/);
  let term: string | null = null;
  for (const [seen, re, label] of termColumns)
    if (has(written, seen)) {
      term = label;
      q = q.replace(fix(re), ' ');
      break;
    }
  // A calendar month, today, yesterday, this month or this week.
  const today = new Date(`${c.today}T12:00:00Z`);
  let from: string | null = null,
    to: string | null = null;
  const monthName = months.find(([n]) => pad(q).includes(pad(textKey(n))));
  // «اليوم» (today) is read before «ال» is dropped, so «كم يوم» (how many days) is not taken for today.
  if (has(` ${normalizeArabic(question)} `, /\b(?:اليوم|هاليوم|هذا اليوم)\b/)) from = to = c.today;
  else if (has(q, /\b(?:امس|بارحه)\b/)) from = to = iso(new Date(today.getTime() - 864e5));
  else if (has(q, /\b(?:هذا|هاذا|هل) شهر\b/)) from = `${c.today.slice(0, 7)}-01`;
  else if (has(q, /\bشهر (?:ماضي|فات|سابق)\b/)) {
    const d = new Date(`${c.today.slice(0, 7)}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    from = iso(d);
    to = iso(new Date(new Date(`${c.today.slice(0, 7)}-01T12:00:00Z`).getTime() - 864e5));
  } else if (has(q, /\b(?:هذا|هاذا) اسبوع\b/)) from = iso(new Date(today.getTime() - today.getUTCDay() * 864e5));
  else if (monthName) {
    const m = monthName[1];
    let y = today.getUTCFullYear();
    if (m > today.getUTCMonth() + 1) y--;
    from = `${y}-${String(m).padStart(2, '0')}-01`;
    to = iso(new Date(Date.UTC(y, m, 0)));
    q = pad(q).replace(pad(textKey(monthName[0])), ' ');
  }
  // Class, section, subject and students (already masked as STU1…).
  let cls = take(
    q,
    c.classes.map(x => x.name)
  );
  // «بالثاني» for «الثاني المتوسط»: the first word alone, when only one class name starts with it.
  if (!cls.name) {
    const byFirst = new Map<string, string[]>();
    for (const x of c.classes) {
      const first = textKey(x.name).split(' ')[0];
      if (first) byFirst.set(first, [...new Set([...(byFirst.get(first) ?? []), x.name])]);
    }
    for (const [first, names] of byFirst)
      if (names.length === 1 && pad(q).includes(pad(first))) {
        cls = {name: names[0], rest: pad(q).replace(pad(first), ' ').trim()};
        break;
      }
  }
  q = cls.rest;
  let section: string | null = null;
  if (cls.name) {
    const sections = c.classes.filter(x => textKey(x.name) === textKey(cls.name!)).flatMap(x => x.sections);
    const m = pad(q).match(/ (?:شعبه )?([\p{L}]) /u);
    const found = m && sections.find(s => textKey(s) === m[1]);
    if (found) {
      section = found;
      q = pad(q).replace(m![0], ' ').trim();
    }
  }
  const subject = take(q, c.subjects);
  q = subject.rest;
  const students = [...question.matchAll(/STU\d+/g)].map(m => m[0]);
  const number = Number(q.match(fix(/\b(\d{1,3})\b/))?.[1] ?? NaN);
  const threshold = (field: string): Condition | null =>
    Number.isNaN(number)
      ? null
      : has(q, /\b(?:اكثر|اكبر|فوق) من\b/)
        ? {field, op: 'gt', value: number}
        : has(q, /\b(?:اقل|اصغر|دون|تحت) من\b/)
          ? {field, op: 'lt', value: number}
          : {field, op: 'gte', value: number};
  const place = () => {
    if (cls.name) where.push({field: 'class', op: 'eq', value: cls.name});
    if (section) where.push({field: 'section', op: 'eq', value: section});
    if (students.length) where.push({field: 'student', op: 'in', value: students});
    const at = [cls.name && `${cls.name}${section ? ` ${section}` : ''}`].filter(Boolean) as string[];
    return at;
  };
  const absent = has(q, /\b(?:غياب|غيابات|غائب|غايب|غائبين|غايبين|غابو|غابوا|غاب|غابت|تغيب|تغيبو|متغيب|متغيبين)\b/);
  const passed = has(q, /\b(?:ناجح|ناجحين|ناجحون|نجح|نجحو|نجحوا|ناجحه|ناجحات)\b/);
  const failed = has(q, /\b(?:راسب|راسبين|راسبون|رسب|رسبو|رسبوا|راسبه|راسبات)\b/);
  const average = has(q, /\b(?:معدل|معدلات|متوسط)\b/);
  const grades = has(q, /\b(?:درجه|درجات|علامه|علامات)\b/);
  const count = has(q, /\b(?:عدد|كم|شكد|جم|چم)\b/);
  const top = has(q, /\b(?:اعلي|افضل|اوايل|متفوقين|متميزين)\b/);
  const bottom = has(q, /\b(?:اقل|اضعف|اسوا|اوطا)\b/) && !has(q, /\bاقل من\b/);
  const message = has(q, /\b(?:رساله|رسايل|واتساب|اولياء|ولي)\b/);
  const who = (fallback: string) => title.unshift(fallback);
  const result = passed ? 'ناجح' : failed ? 'راسب' : null;
  if (has(q, /\b(?:اشتراك|اشتراكي|باقه|باقتي)\b/)) return {kind: 'query', dataset: 'subscription', title: 'اشتراكك'};

  if (absent) {
    if (from || students.length) {
      where.push({field: 'status', op: 'eq', value: 'غائب'});
      if (from) where.push({field: 'date', op: 'gte', value: from});
      if (to) where.push({field: 'date', op: 'lte', value: to});
      title.push(...place());
      if (from) title.push(from === to ? from : `من ${from}${to ? ` إلى ${to}` : ''}`);
      who('الغياب');
      const limit = threshold('أيام الغياب');
      return {
        kind: 'query',
        dataset: 'attendance',
        title: title.join(' · '),
        where,
        groupBy: ['student', 'class', 'section'],
        metrics: [{fn: 'count', as: 'أيام الغياب'}],
        ...(limit ? {having: [limit]} : {}),
        sort: [{field: 'أيام الغياب', dir: 'desc'}],
      };
    }
    where.push(threshold('absences') ?? {field: 'absences', op: 'gt', value: 0});
    where.push({field: 'status', op: 'eq', value: 'نشط'});
    title.push(...place());
    who('الغياب');
    if (count && !has(q, /\b(?:منو|من هم|اسماء|قايمه|اعرض|طلع)\b/))
      return {
        kind: 'query',
        dataset: 'students',
        title: title.join(' · '),
        where,
        metrics: [{fn: 'count', as: 'عدد الطلاب'}],
      };
    return {
      kind: 'query',
      dataset: 'students',
      title: title.join(' · '),
      where,
      select: ['student', 'class', 'section', 'absences', 'lastAbsence'],
      sort: [{field: 'absences', dir: 'desc'}],
      ...(message ? {message: true} : {}),
    };
  }

  // Monthly grades: «الشهر الأول/الثاني/الثالث» or «الشهري», with the term when given.
  if (monthly) {
    where.push({field: 'kind', op: 'eq', value: 'شهري'});
    if (monthOrder) where.push({field: 'monthOrder', op: 'eq', value: monthOrder});
    if (term === 'الفصل الأول' || term === 'الفصل الثاني') where.push({field: 'term', op: 'eq', value: term});
    else if (monthOrder) where.push({field: 'term', op: 'eq', value: 'الفصل الأول'});
    if (subject.name) where.push({field: 'subject', op: 'eq', value: subject.name});
    if (result) where.push({field: 'passed', op: 'eq', value: result});
    title.push(...([subject.name, ...place(), monthOrder ?? 'الدرجات الشهرية'].filter(Boolean) as string[]));
    who(passed ? 'الناجحون' : failed ? 'الراسبون' : 'الدرجات الشهرية');
    if (count && result)
      return {
        kind: 'query',
        dataset: 'dated',
        title: title.join(' · '),
        where,
        metrics: [{fn: 'count', as: passed ? 'عدد الناجحين' : 'عدد الراسبين'}],
      };
    if (average || (count && !result))
      return {
        kind: 'query',
        dataset: 'dated',
        title: title.join(' · '),
        where,
        metrics: [
          {fn: 'avg', field: 'score', as: 'متوسط الدرجة'},
          {fn: 'count', as: 'عدد الطلاب'},
        ],
      };
    return {
      kind: 'query',
      dataset: 'dated',
      title: title.join(' · '),
      where,
      select: ['student', 'class', 'section', 'subject', 'monthOrder', 'score', 'passed'],
      sort: [{field: 'score', dir: top || !bottom ? 'desc' : 'asc'}],
      ...(top || bottom ? {limit: 10} : {}),
    };
  }

  // Pass and fail: in one term column, in a subject, or the year result.
  if (result) {
    title.push(...([subject.name, term, ...place()].filter(Boolean) as string[]));
    who(passed ? 'الناجحون' : 'الراسبون');
    const label = passed ? 'عدد الناجحين' : 'عدد الراسبين';
    if (term) {
      where.push({field: 'kind', op: 'eq', value: term}, {field: 'passed', op: 'eq', value: result});
      if (subject.name) where.push({field: 'subject', op: 'eq', value: subject.name});
      return count
        ? {
            kind: 'query',
            dataset: 'grades',
            title: title.join(' · '),
            where,
            metrics: [{fn: 'countDistinct', field: 'student', as: label}],
          }
        : {
            kind: 'query',
            dataset: 'grades',
            title: title.join(' · '),
            where,
            select: ['student', 'class', 'section', 'subject', 'score', 'max'],
          };
    }
    if (subject.name) {
      where.push({field: 'subject', op: 'eq', value: subject.name}, {field: 'result', op: 'eq', value: result});
      return count
        ? {kind: 'query', dataset: 'results', title: title.join(' · '), where, metrics: [{fn: 'count', as: label}]}
        : {
            kind: 'query',
            dataset: 'results',
            title: title.join(' · '),
            where,
            select: ['student', 'class', 'section', 'final', 'result'],
          };
    }
    where.push({field: 'result', op: 'eq', value: result}, {field: 'status', op: 'eq', value: 'نشط'});
    return count
      ? {kind: 'query', dataset: 'students', title: title.join(' · '), where, metrics: [{fn: 'count', as: label}]}
      : {
          kind: 'query',
          dataset: 'students',
          title: title.join(' · '),
          where,
          select: ['student', 'class', 'section', 'average', 'failedSubjects'],
          sort: [{field: 'average', dir: 'desc'}],
          ...(message ? {message: true} : {}),
        };
  }

  // Grades of students in one term column or all of them.
  if (grades && (students.length || term)) {
    if (term) where.push({field: 'kind', op: 'eq', value: term});
    if (subject.name) where.push({field: 'subject', op: 'eq', value: subject.name});
    title.push(...([subject.name, term, ...place()].filter(Boolean) as string[]));
    who('الدرجات');
    if (average || count)
      return {
        kind: 'query',
        dataset: 'grades',
        title: title.join(' · '),
        where,
        metrics: [
          {fn: 'avg', field: 'score', as: 'متوسط الدرجة'},
          {fn: 'count', as: 'عدد الدرجات'},
        ],
      };
    return {
      kind: 'query',
      dataset: 'grades',
      title: title.join(' · '),
      where,
      select: ['student', 'subject', 'column', 'score', 'max'],
      sort: [{field: top || !bottom ? 'score' : 'score', dir: bottom ? 'asc' : 'desc'}],
      ...(top || bottom ? {limit: 10} : {}),
    };
  }

  // Averages: of a subject, of students, or of the sections.
  if (average || ((top || bottom) && !count)) {
    if (subject.name || term) {
      if (subject.name) where.push({field: 'subject', op: 'eq', value: subject.name});
      title.push(...([subject.name, ...place()].filter(Boolean) as string[]));
      who('المعدل');
      if (top || bottom || students.length)
        return {
          kind: 'query',
          dataset: 'results',
          title: title.join(' · '),
          where: [...where, {field: 'final', op: 'notEmpty'}],
          select: ['student', 'class', 'section', 'subject', 'final'],
          sort: [{field: 'final', dir: bottom ? 'asc' : 'desc'}],
          limit: 10,
        };
      return {
        kind: 'query',
        dataset: 'results',
        title: title.join(' · '),
        where,
        metrics: [
          {fn: 'avg', field: 'final', as: 'متوسط الدرجة النهائية'},
          {fn: 'avg', field: 'annual', as: 'متوسط السعي'},
          {fn: 'count', as: 'عدد الطلاب'},
        ],
      };
    }
    if (students.length || top || bottom) {
      title.push(...place());
      who(top ? 'الأعلى معدلاً' : bottom ? 'الأقل معدلاً' : 'المعدل');
      return {
        kind: 'query',
        dataset: 'students',
        title: title.join(' · '),
        where: [...where, {field: 'average', op: 'notEmpty'}],
        select: ['student', 'class', 'section', 'average', 'result'],
        sort: [{field: 'average', dir: bottom ? 'asc' : 'desc'}],
        ...(top || bottom ? {limit: 10} : {}),
      };
    }
    if (cls.name) where.push({field: 'class', op: 'eq', value: cls.name});
    if (section) where.push({field: 'section', op: 'eq', value: section});
    return {
      kind: 'query',
      dataset: 'classes',
      title: 'معدل الشعب',
      where,
      select: ['class', 'section', 'students', 'average', 'passRate'],
      sort: [{field: 'average', dir: 'desc'}],
    };
  }

  // How many students (in a class or section, or in each).
  if (count && has(q, /\b(?:طالب|طلاب|طلبه|تلاميذ|تلميذ)\b/)) {
    if (cls.name) {
      title.push(...place());
      return {
        kind: 'query',
        dataset: 'students',
        title: `عدد الطلاب · ${title.join(' · ')}`,
        where: [...where, {field: 'status', op: 'eq', value: 'نشط'}],
        metrics: [{fn: 'count', as: 'عدد الطلاب'}],
      };
    }
    return {
      kind: 'query',
      dataset: 'classes',
      title: 'عدد الطلاب في كل شعبة',
      select: ['class', 'section', 'students'],
    };
  }
  // The students of a class or section.
  if (cls.name && has(q, /\b(?:طلاب|طلبه|اسماء|قايمه)\b/)) {
    title.push(...place());
    return {
      kind: 'query',
      dataset: 'students',
      title: `طلاب ${title.join(' · ')}`,
      where: [...where, {field: 'status', op: 'eq', value: 'نشط'}],
      select: ['student', 'class', 'section', 'code', 'phone'],
    };
  }
  return null;
}
