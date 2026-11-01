import {z} from 'zod';
import {ar} from '@/i18n/ar';
import {studentOverall, type OverallStatus} from './grades';
import type {DatedScore} from './dated';
import type {ReportSnapshot} from './reports';
import {parentMessage, studentSummary, whatsappTo} from './follow-up';

// «اسأل مسار»: the teacher asks in their own words. An AI model only turns the question into a small query plan
// (it never sees a student row, and student names in the question are masked first); this file validates that plan
// and runs it over the school's own data, so every number in an answer comes from the system, not from the model.
export type Cell = string | number | null;
type Row = Record<string, Cell>;
type FieldType = 'text' | 'number' | 'date';
export type DatasetField = {key: string; label: string; type: FieldType; values?: string[]};
export const datasetNames = [
  'students',
  'attendance',
  'grades',
  'results',
  'dated',
  'classes',
  'subscription',
  'exams',
  'files',
] as const;
export type DatasetName = (typeof datasetNames)[number];
export const askPages = [
  'home',
  'students',
  'grades',
  'attendance',
  'reports',
  'stats',
  'exams',
  'files',
  'academic',
  'promotion',
  'subscription',
  'settings',
] as const;
export const askPageNames: Record<(typeof askPages)[number], string> = {
  home: ar.home,
  students: ar.students,
  grades: ar.grades,
  attendance: ar.attendance,
  reports: ar.reports,
  stats: ar.statsPage.title,
  exams: ar.exams,
  files: ar.myFiles,
  academic: ar.classesAndSubjects,
  promotion: ar.promotion,
  subscription: ar.subscription,
  settings: ar.settings,
};

const attendanceNames = {present: 'حاضر', absent: 'غائب', late: 'متأخر', excused: 'غياب بعذر', leave: 'إجازة'} as const;
const resultNames: Record<OverallStatus, string> = {
  passed: 'ناجح',
  second_round: 'دور ثان',
  failed: 'راسب',
  incomplete: 'غير مكتمل',
};
const subscriptionNames: Record<string, string> = {
  trialing: 'تجربة مجانية',
  active: 'مفعّل',
  expired: 'منتهٍ',
  canceled: 'ملغى',
  past_due: 'متأخر',
};
const personFields: DatasetField[] = [
  {key: 'student', label: 'الطالب', type: 'text'},
  {key: 'class', label: 'الصف', type: 'text'},
  {key: 'section', label: 'الشعبة', type: 'text'},
];
const yearField: DatasetField = {key: 'year', label: 'السنة', type: 'text'};
export const datasets: Record<DatasetName, {label: string; about: string; fields: DatasetField[]; defaults: string[]}> =
  {
    students: {
      label: 'الطلاب',
      about: 'طالب واحد في كل سطر، مع ملخص حضوره ونتيجته. للقوائم وعدد الطلاب والغياب الإجمالي والنتائج العامة.',
      fields: [
        ...personFields,
        {key: 'code', label: 'الرمز', type: 'text'},
        {key: 'phone', label: 'الهاتف', type: 'text'},
        yearField,
        {key: 'status', label: 'الحالة', type: 'text', values: ['نشط', 'منسحب', 'مؤرشف']},
        {key: 'sessions', label: 'أيام الحضور المسجلة', type: 'number'},
        {key: 'present', label: 'أيام الحضور', type: 'number'},
        {key: 'absences', label: 'أيام الغياب', type: 'number'},
        {key: 'late', label: 'أيام التأخر', type: 'number'},
        {key: 'excused', label: 'أيام الغياب بعذر', type: 'number'},
        {key: 'leave', label: 'أيام الإجازة', type: 'number'},
        {key: 'absenceRate', label: 'نسبة الغياب %', type: 'number'},
        {key: 'lastAbsence', label: 'آخر غياب', type: 'date'},
        {key: 'average', label: 'المعدل العام', type: 'number'},
        {key: 'result', label: 'النتيجة العامة', type: 'text', values: Object.values(resultNames)},
        {key: 'failedSubjects', label: 'عدد مواد الرسوب', type: 'number'},
      ],
      defaults: ['student', 'class', 'section'],
    },
    attendance: {
      label: 'الحضور',
      about: 'سطر لكل طالب في كل يوم مسجّل. لغياب شهر أو فترة أو يوم معيّن.',
      fields: [
        ...personFields,
        yearField,
        {key: 'date', label: 'التاريخ', type: 'date'},
        {key: 'month', label: 'الشهر', type: 'text'},
        {key: 'status', label: 'الحالة', type: 'text', values: Object.values(attendanceNames)},
        {key: 'subject', label: 'المادة', type: 'text'},
        {key: 'note', label: 'الملاحظة', type: 'text'},
      ],
      defaults: ['student', 'class', 'section', 'date', 'status'],
    },
    grades: {
      label: 'الدرجات الفصلية',
      about:
        'سطر لكل درجة مدخلة في الأعمدة الفصلية والنهائية (الفصل الأول، نصف السنة، الفصل الثاني، النهائي، الدور الثاني).',
      fields: [
        ...personFields,
        yearField,
        {key: 'subject', label: 'المادة', type: 'text'},
        {key: 'column', label: 'العمود', type: 'text'},
        {key: 'kind', label: 'النوع', type: 'text', values: Object.values(ar.gradeKinds)},
        {key: 'score', label: 'الدرجة', type: 'number'},
        {key: 'max', label: 'الدرجة العظمى', type: 'number'},
        {key: 'percent', label: 'النسبة %', type: 'number'},
        {key: 'passed', label: 'النتيجة', type: 'text', values: ['ناجح', 'راسب']},
      ],
      defaults: ['student', 'subject', 'column', 'score', 'max'],
    },
    results: {
      label: 'نتائج المواد',
      about:
        'سطر لكل طالب في كل مادة: السعي السنوي والدرجة النهائية والنتيجة (ناجح أو راسب). للنجاح والرسوب بحسب المادة.',
      fields: [
        ...personFields,
        yearField,
        {key: 'subject', label: 'المادة', type: 'text'},
        {key: 'annual', label: 'السعي السنوي', type: 'number'},
        {key: 'final', label: 'الدرجة النهائية', type: 'number'},
        {key: 'second', label: 'درجة الدور الثاني', type: 'number'},
        {key: 'effective', label: 'الدرجة المعتمدة', type: 'number'},
        {key: 'result', label: 'النتيجة', type: 'text', values: ['ناجح', 'راسب', 'غير مكتمل']},
        {key: 'exempt', label: 'معفو', type: 'text', values: ['نعم', 'لا']},
      ],
      defaults: ['student', 'subject', 'annual', 'final', 'result'],
    },
    dated: {
      label: 'الدرجات اليومية والشهرية',
      about: 'سطر لكل درجة يومية أو شهرية (واجب، نشاط، شفهي، اختبار قصير، شهري) بتاريخها.',
      fields: [
        ...personFields,
        yearField,
        {key: 'subject', label: 'المادة', type: 'text'},
        {key: 'column', label: 'العمود', type: 'text'},
        {key: 'kind', label: 'النوع', type: 'text'},
        {key: 'day', label: 'التاريخ', type: 'date'},
        {key: 'month', label: 'الشهر', type: 'text'},
        {key: 'term', label: 'الفصل', type: 'text', values: ['الفصل الأول', 'الفصل الثاني']},
        {
          key: 'monthOrder',
          label: 'ترتيب الشهر في الفصل',
          type: 'text',
          values: ['الشهر الأول', 'الشهر الثاني', 'الشهر الثالث'],
        },
        {key: 'score', label: 'الدرجة', type: 'number'},
        {key: 'max', label: 'الدرجة العظمى', type: 'number'},
        {key: 'percent', label: 'النسبة %', type: 'number'},
        {key: 'passed', label: 'النتيجة', type: 'text', values: ['ناجح', 'راسب']},
      ],
      defaults: ['student', 'subject', 'column', 'day', 'score'],
    },
    classes: {
      label: 'الصفوف والشعب',
      about: 'سطر لكل شعبة: عدد الطلاب والغياب والمعدل والنجاح والرسوب. للمقارنة بين الشعب والصفوف.',
      fields: [
        {key: 'class', label: 'الصف', type: 'text'},
        {key: 'section', label: 'الشعبة', type: 'text'},
        yearField,
        {key: 'students', label: 'عدد الطلاب', type: 'number'},
        {key: 'absences', label: 'مجموع أيام الغياب', type: 'number'},
        {key: 'absenceRate', label: 'نسبة الغياب %', type: 'number'},
        {key: 'average', label: 'متوسط المعدل', type: 'number'},
        {key: 'passed', label: 'الناجحون', type: 'number'},
        {key: 'failed', label: 'الراسبون', type: 'number'},
        {key: 'passRate', label: 'نسبة النجاح %', type: 'number'},
      ],
      defaults: ['class', 'section', 'students', 'average', 'passRate'],
    },
    subscription: {
      label: 'الاشتراك',
      about: 'حالة اشتراك المدرّس وتاريخ انتهائه.',
      fields: [
        {key: 'status', label: 'الحالة', type: 'text'},
        {key: 'endsAt', label: 'ينتهي في', type: 'date'},
        {key: 'daysLeft', label: 'الأيام المتبقية', type: 'number'},
      ],
      defaults: ['status', 'endsAt', 'daysLeft'],
    },
    exams: {
      label: 'منشئ الأسئلة',
      about: 'الامتحانات المحفوظة في منشئ الأسئلة.',
      fields: [
        {key: 'title', label: 'العنوان', type: 'text'},
        {key: 'updated', label: 'آخر تعديل', type: 'date'},
      ],
      defaults: ['title', 'updated'],
    },
    files: {
      label: 'ملفاتي',
      about: 'الملفات المرفوعة في «ملفاتي».',
      fields: [
        {key: 'name', label: 'الاسم', type: 'text'},
        {key: 'type', label: 'النوع', type: 'text'},
        {key: 'sizeKb', label: 'الحجم (ك.ب)', type: 'number'},
        {key: 'created', label: 'تاريخ الرفع', type: 'date'},
      ],
      defaults: ['name', 'type', 'sizeKb', 'created'],
    },
  };

// ---- the plan -------------------------------------------------------------------------------------------------------
const ops = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'in', 'empty', 'notEmpty'] as const;
const value = z.union([z.string().max(200), z.number(), z.null()]);
const condition = z
  .object({
    field: z.string().max(40),
    op: z.enum(ops),
    value: z.union([value, z.array(z.union([z.string().max(200), z.number()])).max(60)]).optional(),
  })
  .strict();
const metric = z
  .object({
    fn: z.enum(['count', 'countDistinct', 'sum', 'avg', 'min', 'max']),
    field: z.string().max(40).optional(),
    as: z.string().trim().min(1).max(40),
  })
  .strict();
export const askPlanSchema = z
  .object({
    kind: z.enum(['query', 'help', 'navigate', 'unsupported']),
    title: z.string().trim().max(120).optional(),
    // help and unsupported: the model's own words (no school data).
    answer: z.string().trim().max(1500).optional(),
    page: z.enum(askPages).optional(),
    dataset: z.enum(datasetNames).optional(),
    // 'current' (default), 'all', or a year name.
    year: z.string().trim().max(40).optional(),
    where: z.array(condition).max(8).optional(),
    groupBy: z.array(z.string().max(40)).max(3).optional(),
    metrics: z.array(metric).max(5).optional(),
    having: z.array(condition).max(4).optional(),
    select: z.array(z.string().max(40)).max(10).optional(),
    sort: z
      .array(z.object({field: z.string().max(40), dir: z.enum(['asc', 'desc'])}).strict())
      .max(3)
      .optional(),
    limit: z.number().int().min(1).max(200).optional(),
    // Add a ready message for each student's parent (WhatsApp) under the table.
    message: z.boolean().optional(),
  })
  .strict();
export type AskPlan = z.infer<typeof askPlanSchema>;
type Condition = z.infer<typeof condition>;

// ---- Arabic text helpers --------------------------------------------------------------------------------------------
export const normalizeArabic = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
// For matching names typed by the teacher: also ignores «ال» at the start of words («الاول متوسط» = «الأول المتوسط»).
export const textKey = (s: string) =>
  normalizeArabic(s)
    .split(' ')
    // «بالشهر»، «والطلاب»، «للأول» → «شهر»، «طلاب»، «اول».
    .map(w => w.replace(/^(?:[وبفك]ال(?=.{3})|لل(?=.{3})|ال(?=.{2}))/, ''))
    .join(' ');
export const latinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

// ---- masking student names in the question --------------------------------------------------------------------------
const cues = new Set(
  ['الطالب', 'الطالبه', 'طالب', 'طالبه', 'للطالب', 'للطالبه', 'والطالب', 'والطالبه', 'امر', 'الطالبة'].map(
    normalizeArabic
  )
);
const tokenRe = /[\p{L}\p{N}]+/gu;
// Replaces each student mentioned in the question (a full name, the first words of it, or one first name right after
// «الطالب/الطالبة») with STU1, STU2…, so the AI provider never receives a name. `refs` maps a placeholder to every
// student it could mean.
export function maskStudentNames(question: string, students: {id: string; name: string}[]) {
  const index = new Map<string, Set<string>>();
  const firsts = new Map<string, Set<string>>();
  for (const st of students) {
    const t = normalizeArabic(st.name).split(' ').filter(Boolean);
    for (let k = 2; k <= Math.min(4, t.length); k++) {
      const key = t.slice(0, k).join(' ');
      (index.get(key) ?? index.set(key, new Set()).get(key)!).add(st.id);
    }
    if (t[0] && t[0].length >= 3) (firsts.get(t[0]) ?? firsts.set(t[0], new Set()).get(t[0])!).add(st.id);
  }
  const toks = [...question.matchAll(tokenRe)].map(m => ({
    text: normalizeArabic(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  const spans: {from: number; to: number; ids: Set<string>}[] = [];
  for (let i = 0; i < toks.length; ) {
    let hit: {len: number; ids: Set<string>} | null = null;
    for (let k = 4; k >= 2 && !hit; k--) {
      if (i + k > toks.length) continue;
      const ids = index.get(
        toks
          .slice(i, i + k)
          .map(t => t.text)
          .join(' ')
      );
      if (ids) hit = {len: k, ids};
    }
    if (!hit && i > 0 && cues.has(toks[i - 1].text)) {
      const ids = firsts.get(toks[i].text);
      if (ids) hit = {len: 1, ids};
    }
    if (hit) {
      spans.push({from: toks[i].start, to: toks[i + hit.len - 1].end, ids: hit.ids});
      i += hit.len;
    } else i++;
  }
  const refs: Record<string, string[]> = {};
  let masked = '';
  let at = 0;
  spans.forEach((sp, n) => {
    const tag = `STU${n + 1}`;
    refs[tag] = [...sp.ids];
    masked += question.slice(at, sp.from) + tag;
    at = sp.to;
  });
  return {masked: masked + question.slice(at), refs};
}

// ---- building the data ----------------------------------------------------------------------------------------------
export type AskExtras = {
  dated?: DatedScore[];
  exams?: {title: string; updatedAt: string}[];
  files?: {name: string; mime: string; size: number; createdAt: string}[];
  now?: number;
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const day = (iso: string) => iso.slice(0, 10);
type Person = {
  id: string;
  enrollmentId: string;
  name: string;
  code: string;
  phone: string;
  className: string;
  sectionName: string;
  year: string;
  yearId: string;
  classId: string;
  status: string;
};
function people(s: ReportSnapshot, years: Set<string>): Person[] {
  const r = s.grades.roster,
    a = r.academic;
  return r.enrollments.flatMap(e => {
    if (!years.has(e.yearId)) return [];
    const st = r.students.find(x => x.id === e.studentId);
    if (!st) return [];
    return [
      {
        id: st.id,
        enrollmentId: e.id,
        name: st.name,
        code: st.code,
        phone: st.phone ?? '',
        className: a.classes.find(c => c.id === e.classId)?.name ?? '',
        sectionName: a.sections.find(x => x.id === e.sectionId)?.name ?? '',
        year: a.years.find(y => y.id === e.yearId)?.name ?? '',
        yearId: e.yearId,
        classId: e.classId,
        status: st.archived ? 'مؤرشف' : e.status === 'withdrawn' ? 'منسحب' : 'نشط',
      },
    ];
  });
}
const base = (p: Person): Row => ({
  student: p.name,
  class: p.className,
  section: p.sectionName,
  year: p.year,
  __enrollmentId: p.enrollmentId,
});
// The years a plan reads: the current year unless it names another (or asks for all).
export function yearScope(s: ReportSnapshot, requested?: string) {
  const years = s.grades.roster.academic.years;
  const current = years.find(y => y.isCurrent) ?? years[0];
  if (requested === 'all') return new Set(years.map(y => y.id));
  const named =
    requested && requested !== 'current'
      ? years.find(y => normalizeArabic(y.name) === normalizeArabic(requested))
      : null;
  return new Set([(named ?? current)?.id].filter(Boolean) as string[]);
}
const fieldsUsed = (plan: AskPlan) =>
  new Set([
    ...(plan.where ?? []).map(c => c.field),
    ...(plan.groupBy ?? []),
    ...(plan.metrics ?? []).flatMap(m => (m.field ? [m.field] : [])),
    ...(plan.select ?? []),
    ...(plan.sort ?? []).map(x => x.field),
  ]);
const studentRows = (s: ReportSnapshot, years: Set<string>, withOverall: boolean): Row[] => {
  const sessions = new Map(s.attendance.sessions.filter(x => !x.archived).map(x => [x.id, x.date] as const));
  const byEnrollment = new Map<string, {status: string; date: string}[]>();
  for (const r of s.attendance.records) {
    const date = sessions.get(r.sessionId);
    if (!r.status || !date) continue;
    (byEnrollment.get(r.enrollmentId) ?? byEnrollment.set(r.enrollmentId, []).get(r.enrollmentId)!).push({
      status: r.status,
      date,
    });
  }
  const classOf = new Map(s.grades.roster.academic.classes.map(c => [c.id, c.name] as const));
  return people(s, years).map(p => {
    const own = byEnrollment.get(p.enrollmentId) ?? [];
    const count = (st: string) => own.filter(x => x.status === st).length;
    const absentDays = own
      .filter(x => x.status === 'absent')
      .map(x => x.date)
      .sort();
    let overall: ReturnType<typeof studentOverall> | null = null;
    if (withOverall && classOf.has(p.classId))
      overall = studentOverall(s.grades, {id: p.enrollmentId, yearId: p.yearId, classId: p.classId});
    return {
      ...base(p),
      code: p.code,
      phone: p.phone,
      status: p.status,
      sessions: own.length,
      present: count('present'),
      absences: absentDays.length,
      late: count('late'),
      excused: count('excused'),
      leave: count('leave'),
      absenceRate: own.length ? round((absentDays.length / own.length) * 100, 1) : null,
      lastAbsence: absentDays.at(-1) ?? null,
      average: overall?.average ?? null,
      result: overall ? resultNames[overall.status] : null,
      failedSubjects: overall ? overall.failedSubjects : null,
    };
  });
};
export function buildRows(name: DatasetName, s: ReportSnapshot, plan: AskPlan, extras: AskExtras = {}): Row[] {
  const used = fieldsUsed(plan);
  const a = s.grades.roster.academic;
  const years = yearScope(s, plan.year);
  const yearName = (id: string) => a.years.find(y => y.id === id)?.name ?? '';
  if (name === 'students')
    return studentRows(
      s,
      years,
      ['average', 'result', 'failedSubjects'].some(f => used.has(f))
    );
  if (name === 'classes') {
    const rows = studentRows(s, years, true).filter(r => r.status === 'نشط');
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = `${r.year}|${r.class}|${r.section}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
    }
    return [...groups.values()].map(list => {
      const sum = (f: string) => list.reduce((t, r) => t + ((r[f] as number | null) ?? 0), 0);
      const avgs = list.map(r => r.average).filter((v): v is number => typeof v === 'number');
      const passed = list.filter(r => r.result === 'ناجح').length,
        failed = list.filter(r => r.result === 'راسب').length;
      const sessions = sum('sessions');
      return {
        class: list[0].class,
        section: list[0].section,
        year: list[0].year,
        students: list.length,
        absences: sum('absences'),
        absenceRate: sessions ? round((sum('absences') / sessions) * 100, 1) : null,
        average: avgs.length ? round(avgs.reduce((t, v) => t + v, 0) / avgs.length) : null,
        passed,
        failed,
        passRate: passed + failed ? round((passed / (passed + failed)) * 100, 1) : null,
      };
    });
  }
  if (name === 'attendance') {
    const who = new Map(people(s, years).map(p => [p.enrollmentId, p] as const));
    const sessions = new Map(s.attendance.sessions.filter(x => !x.archived).map(x => [x.id, x] as const));
    const subjects = new Map(a.subjects.map(x => [x.id, x.name] as const));
    return s.attendance.records.flatMap(r => {
      const p = who.get(r.enrollmentId),
        se = sessions.get(r.sessionId);
      if (!p || !se || !r.status) return [];
      return [
        {
          ...base(p),
          date: se.date,
          month: se.date.slice(0, 7),
          status: attendanceNames[r.status],
          subject: se.subjectId ? (subjects.get(se.subjectId) ?? '') : '',
          note: r.notes,
        },
      ];
    });
  }
  const who = new Map(people(s, years).map(p => [p.enrollmentId, p] as const));
  const books = new Map(s.grades.books.map(b => [b.id, b] as const));
  const columns = new Map(s.grades.columns.map(c => [c.id, c] as const));
  const subjects = new Map(a.subjects.map(x => [x.id, x.name] as const));
  const colName = (c: {name: string; kind: keyof typeof ar.gradeKinds}) =>
    c.name === c.kind ? ar.gradeKinds[c.kind] : c.name;
  if (name === 'grades')
    return s.grades.cells.flatMap(cell => {
      const p = who.get(cell.enrollmentId),
        col = columns.get(cell.columnId),
        book = books.get(cell.bookId);
      if (!p || !col || !book || cell.score === null || col.archived || !col.enabled) return [];
      return [
        {
          ...base(p),
          subject: subjects.get(book.subjectId) ?? '',
          column: colName(col),
          kind: ar.gradeKinds[col.kind],
          score: cell.score,
          max: col.maxScore,
          percent: col.maxScore ? round((cell.score / col.maxScore) * 100, 1) : null,
          passed: col.maxScore
            ? (cell.score / col.maxScore) * 100 >= book.policy.passingScore
              ? 'ناجح'
              : 'راسب'
            : null,
        },
      ];
    });
  // Where a monthly grade sits: its term and its place in it (the first three months of the year are the first term,
  // the sixth to the eighth the second, as on the monthly sheet).
  const monthPlace = (yearId: string, iso: string, kind: string) => {
    const y = a.years.find(x => x.id === yearId);
    if (kind !== 'monthly' || !y) return {term: null, monthOrder: null};
    const months: string[] = [];
    for (
      let d = new Date(`${y.startsOn.slice(0, 7)}-01T00:00:00Z`);
      d.toISOString().slice(0, 10) <= y.endsOn;
      d.setUTCMonth(d.getUTCMonth() + 1)
    )
      months.push(d.toISOString().slice(0, 7));
    const second = Math.min(5, Math.max(0, months.length - 3));
    const order = ['الشهر الأول', 'الشهر الثاني', 'الشهر الثالث'];
    const i = months.slice(0, 3).indexOf(iso.slice(0, 7)),
      j = months.slice(second, second + 3).indexOf(iso.slice(0, 7));
    return i >= 0
      ? {term: 'الفصل الأول', monthOrder: order[i]}
      : j >= 0
        ? {term: 'الفصل الثاني', monthOrder: order[j]}
        : {term: null, monthOrder: null};
  };
  if (name === 'dated')
    return (extras.dated ?? []).flatMap(d => {
      const p = who.get(d.enrollmentId),
        col = columns.get(d.columnId),
        book = col && books.get(col.bookId);
      if (!p || !col || !book) return [];
      return [
        {
          ...base(p),
          subject: subjects.get(book.subjectId) ?? '',
          column: colName(col),
          kind: ar.gradeKinds[col.kind],
          day: d.day,
          month: d.day.slice(0, 7),
          ...monthPlace(p.yearId, d.day, col.kind),
          score: d.score,
          max: col.maxScore,
          percent: col.maxScore ? round((d.score / col.maxScore) * 100, 1) : null,
          passed: col.maxScore ? ((d.score / col.maxScore) * 100 >= book.policy.passingScore ? 'ناجح' : 'راسب') : null,
        },
      ];
    });
  if (name === 'results') {
    const classOf = new Map(a.classes.map(c => [c.id, c] as const));
    return [...who.values()].flatMap(p => {
      const cls = classOf.get(p.classId);
      if (!cls) return [];
      const overall = studentOverall(s.grades, {id: p.enrollmentId, yearId: p.yearId, classId: p.classId});
      return overall.subjects.map(x => ({
        ...base(p),
        year: yearName(p.yearId),
        subject: subjects.get(x.subjectId) ?? '',
        annual: x.result?.annualAverage ?? null,
        final: x.result?.finalGrade ?? null,
        second: x.result?.secondRoundGrade ?? null,
        effective: x.result?.effectiveGrade ?? null,
        result: x.result ? (x.result.passed === null ? 'غير مكتمل' : x.result.passed ? 'ناجح' : 'راسب') : 'غير مكتمل',
        exempt: x.result?.exempt ? 'نعم' : 'لا',
      }));
    });
  }
  if (name === 'subscription') {
    const w = a.workspace;
    const left = Math.ceil((Date.parse(w.subscriptionEndsAt) - (extras.now ?? Date.now())) / 864e5);
    return [
      {
        status: subscriptionNames[w.subscriptionStatus] ?? w.subscriptionStatus,
        endsAt: day(w.subscriptionEndsAt),
        daysLeft: left,
      },
    ];
  }
  if (name === 'exams') return (extras.exams ?? []).map(e => ({title: e.title, updated: day(e.updatedAt)}));
  return (extras.files ?? []).map(f => ({
    name: f.name,
    type: f.mime.startsWith('image/') ? 'صورة' : f.mime === 'application/pdf' ? 'PDF' : 'Word',
    sizeKb: Math.max(1, Math.round(f.size / 1024)),
    created: day(f.createdAt),
  }));
}

// ---- running a plan -------------------------------------------------------------------------------------------------
export type AskResult = {
  title: string;
  columns: {label: string; type: FieldType}[];
  rows: Cell[][];
  total: number;
  truncated: boolean;
  // How the question was read («فهمت سؤالك»): one line per condition.
  filters?: string[];
  // Present when the plan asked for parent messages: one enrollment per table row (same order).
  enrollmentIds?: string[];
};
export class AskPlanError extends Error {}
const matches = (cell: Cell, c: Condition, type: FieldType) => {
  const empty = cell === null || cell === '';
  if (c.op === 'empty') return empty;
  if (c.op === 'notEmpty') return !empty;
  const v = c.value;
  if (v === undefined || v === null) return false;
  if (c.op === 'in') {
    const list = Array.isArray(v) ? v : [v];
    return type === 'number'
      ? list.some(x => Number(x) === cell)
      : list.some(x => textKey(String(x)) === textKey(String(cell ?? '')));
  }
  if (Array.isArray(v)) return false;
  if (empty) return c.op === 'ne';
  if (type === 'number') {
    const n = Number(cell),
      x = Number(v);
    if (Number.isNaN(x)) return false;
    return c.op === 'eq'
      ? n === x
      : c.op === 'ne'
        ? n !== x
        : c.op === 'gt'
          ? n > x
          : c.op === 'gte'
            ? n >= x
            : c.op === 'lt'
              ? n < x
              : c.op === 'lte'
                ? n <= x
                : false;
  }
  const a = type === 'date' ? String(cell) : textKey(String(cell)),
    b = type === 'date' ? latinDigits(String(v)) : textKey(String(v));
  switch (c.op) {
    case 'eq':
      return a === b;
    case 'ne':
      return a !== b;
    case 'contains':
      return a.includes(b);
    case 'gt':
      return a > b;
    case 'gte':
      return a >= b;
    case 'lt':
      return a < b;
    case 'lte':
      return a <= b;
    default:
      return false;
  }
};
const compare = (x: Cell, y: Cell, dir: 'asc' | 'desc') => {
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar');
  return dir === 'asc' ? r : -r;
};
// Turns placeholders (STU1…) in a plan into the real names they stand for.
export function resolveNames(plan: AskPlan, refs: Record<string, string[]>, names: Map<string, string>): AskPlan {
  const swap = (c: Condition): Condition => {
    const list = (Array.isArray(c.value) ? c.value : [c.value]).filter(
      (x): x is string | number => x !== undefined && x !== null
    );
    if (!list.some(x => typeof x === 'string' && /^STU\d+$/i.test(x))) return c;
    const out = list.flatMap(x => {
      if (typeof x !== 'string' || !/^STU\d+$/i.test(x)) return [x];
      return (refs[x.toUpperCase()] ?? []).flatMap(id => (names.has(id) ? [names.get(id)!] : []));
    });
    return {field: c.field, op: 'in', value: out.length ? out : ['\u0000']};
  };
  return {...plan, where: plan.where?.map(swap)};
}
export function runPlan(plan: AskPlan, s: ReportSnapshot, extras: AskExtras = {}): AskResult {
  if (plan.kind !== 'query' || !plan.dataset) throw new AskPlanError('NOT_A_QUERY');
  const ds = datasets[plan.dataset];
  const fields = new Map(ds.fields.map(f => [f.key, f] as const));
  const need = (key: string, ctx: Map<string, {type: FieldType; label: string}>) => {
    const f = ctx.get(key);
    if (!f) throw new AskPlanError(`UNKNOWN_FIELD:${key}`);
    return f;
  };
  let rows = buildRows(plan.dataset, s, plan, extras);
  for (const c of plan.where ?? []) {
    const f = need(c.field, fields);
    rows = rows.filter(r => matches(r[c.field] ?? null, c, f.type));
  }
  const aggregated = !!(plan.groupBy?.length || plan.metrics?.length);
  let columns: {key: string; label: string; type: FieldType}[];
  let out: Row[];
  if (aggregated) {
    const groupBy = plan.groupBy ?? [];
    groupBy.forEach(k => need(k, fields));
    const metrics = plan.metrics?.length ? plan.metrics : [{fn: 'count' as const, as: 'العدد'}];
    metrics.forEach(m => {
      if (m.fn !== 'count') {
        const f = need(m.field ?? '', fields);
        if (f.type === 'text' && !['countDistinct', 'min', 'max'].includes(m.fn))
          throw new AskPlanError(`BAD_METRIC:${m.field}`);
      }
    });
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = JSON.stringify(groupBy.map(k => r[k] ?? null));
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
    }
    if (!groupBy.length && !groups.size) groups.set('[]', []);
    columns = [
      ...groupBy.map(k => ({key: k, label: fields.get(k)!.label, type: fields.get(k)!.type})),
      ...metrics.map(m => ({
        key: m.as,
        label: m.as,
        type: (m.field && ['min', 'max'].includes(m.fn) ? fields.get(m.field)!.type : 'number') as FieldType,
      })),
    ];
    out = [...groups.values()].map(list => {
      const row: Row = {};
      groupBy.forEach(k => (row[k] = list[0]?.[k] ?? null));
      for (const m of metrics) {
        const values = m.field ? list.map(r => r[m.field!]).filter(v => v !== null && v !== '') : [];
        const nums = values.filter((v): v is number => typeof v === 'number');
        row[m.as] =
          m.fn === 'count'
            ? m.field
              ? values.length
              : list.length
            : m.fn === 'countDistinct'
              ? new Set(values).size
              : m.fn === 'sum'
                ? round(nums.reduce((t, v) => t + v, 0))
                : m.fn === 'avg'
                  ? nums.length
                    ? round(nums.reduce((t, v) => t + v, 0) / nums.length)
                    : null
                  : values.length
                    ? ((values as (string | number)[]).reduce((best, v) =>
                        compare(v, best, m.fn === 'min' ? 'asc' : 'desc') < 0 ? v : best
                      ) as Cell)
                    : null;
      }
      return row;
    });
    const outFields = new Map(columns.map(c => [c.key, c] as const));
    for (const c of plan.having ?? []) {
      const f = need(c.field, outFields);
      out = out.filter(r => matches(r[c.field] ?? null, c, f.type));
    }
    for (const x of plan.sort ?? []) need(x.field, outFields);
    if (!plan.sort?.length) {
      const last = columns.at(-1)!;
      out.sort((x, y) => compare(x[last.key], y[last.key], last.type === 'number' ? 'desc' : 'asc'));
    }
  } else {
    const keys = plan.select?.length ? plan.select : ds.defaults;
    keys.forEach(k => need(k, fields));
    columns = keys.map(k => ({key: k, label: fields.get(k)!.label, type: fields.get(k)!.type}));
    out = rows;
    for (const x of plan.sort ?? []) need(x.field, fields);
  }
  const sorts = plan.sort?.length ? plan.sort : aggregated ? [] : [{field: ds.defaults[0], dir: 'asc' as const}];
  if (sorts.length)
    out = [...out].sort((x, y) =>
      sorts.reduce((r, k) => r || compare(x[k.field] ?? null, y[k.field] ?? null, k.dir), 0)
    );
  const opWords: Record<Condition['op'], string> = {
    eq: ':',
    ne: '≠',
    gt: '>',
    gte: '≥',
    lt: '<',
    lte: '≤',
    contains: 'فيه',
    in: ':',
    empty: 'فارغ',
    notEmpty: 'غير فارغ',
  };
  const filters = (plan.where ?? [])
    .filter(c => !(c.field === 'status' && c.value === 'نشط') && !(c.op === 'notEmpty'))
    .map(c => {
      const v = Array.isArray(c.value)
        ? c.value.join('، ')
        : c.value === undefined || c.value === null
          ? ''
          : String(c.value);
      return `${fields.get(c.field)?.label ?? c.field} ${opWords[c.op]} ${v}`.trim();
    });
  const total = out.length;
  const limit = plan.limit ?? 100;
  const shown = out.slice(0, limit);
  const withMessages = !!plan.message && !aggregated && shown.every(r => typeof r.__enrollmentId === 'string');
  return {
    title: plan.title || ds.label,
    columns: columns.map(c => ({label: c.label, type: c.type})),
    rows: shown.map(r => columns.map(c => r[c.key] ?? null)),
    total,
    truncated: total > shown.length,
    ...(filters.length ? {filters} : {}),
    ...(withMessages ? {enrollmentIds: shown.map(r => r.__enrollmentId as string)} : {}),
  };
}

// Ready-made questions: each carries its plan, so it runs at once without the AI (and works in the demo).
export const askExamples: {label: string; plan: AskPlan}[] = [
  {
    label: 'من غاب 3 أيام أو أكثر؟',
    plan: {
      kind: 'query',
      dataset: 'students',
      title: 'طلاب غابوا 3 أيام أو أكثر',
      where: [
        {field: 'absences', op: 'gte', value: 3},
        {field: 'status', op: 'eq', value: 'نشط'},
      ],
      select: ['student', 'class', 'section', 'absences', 'lastAbsence'],
      sort: [{field: 'absences', dir: 'desc'}],
      message: true,
    },
  },
  {
    label: 'الطلاب الراسبون',
    plan: {
      kind: 'query',
      dataset: 'students',
      title: 'الطلاب الراسبون',
      where: [{field: 'result', op: 'eq', value: 'راسب'}],
      select: ['student', 'class', 'section', 'average', 'failedSubjects'],
      sort: [{field: 'failedSubjects', dir: 'desc'}],
      message: true,
    },
  },
  {
    label: 'ترتيب الطلاب بحسب المعدل',
    plan: {
      kind: 'query',
      dataset: 'students',
      title: 'ترتيب الطلاب بحسب المعدل',
      where: [{field: 'average', op: 'notEmpty'}],
      select: ['student', 'class', 'section', 'average', 'result'],
      sort: [{field: 'average', dir: 'desc'}],
      limit: 20,
    },
  },
  {
    label: 'مقارنة الشعب',
    plan: {kind: 'query', dataset: 'classes', title: 'مقارنة الشعب', sort: [{field: 'average', dir: 'desc'}]},
  },
  {
    label: 'عدد الراسبين في كل مادة',
    plan: {
      kind: 'query',
      dataset: 'results',
      title: 'الراسبون في كل مادة',
      where: [{field: 'result', op: 'eq', value: 'راسب'}],
      groupBy: ['subject'],
      metrics: [{fn: 'count', as: 'عدد الراسبين'}],
    },
  },
  {label: 'متى ينتهي اشتراكي؟', plan: {kind: 'query', dataset: 'subscription', title: 'اشتراكك'}},
];

// A ready message (and WhatsApp link) for the parent of each listed student.
export type ParentMessage = {enrollmentId: string; name: string; message: string; link: string | null};
export function buildParentMessages(s: ReportSnapshot, enrollmentIds: string[], teacher: string): ParentMessage[] {
  const school = s.grades.roster.academic.workspace.schoolName;
  return [...new Set(enrollmentIds)].slice(0, 40).flatMap(id => {
    const summary = studentSummary(s, id);
    if (!summary) return [];
    const message = parentMessage(summary, school, teacher);
    return [{enrollmentId: id, name: summary.name, message, link: whatsappTo(summary.phone, message)}];
  });
}
