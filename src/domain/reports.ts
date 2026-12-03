import {z} from 'zod';
import {AcademicError} from './academic';
import {
  calculateSubjectResult,
  gradeScale,
  primaryMonths,
  studentOverall,
  type GradeSnapshot,
  type GradeBook,
  type OverallStatus,
  type SubjectResult,
} from './grades';
import {attendanceStats, type AttendanceSnapshot} from './attendance';
import type {DatedScore} from './dated';
import type {CalendarSnapshot} from './calendar';
import {ar} from '@/i18n/ar';
import {dayText, formatNumber, type Digits} from '@/lib/digits';
import {authorityBlock, type SchoolProfile} from './school-authority';
import {applyReportLayout, reportLayoutSchema, type ReportSection} from './report-layout';
import {classSections, usesSections} from './academic';

export const reportKinds = [
  'student',
  'grades',
  'attendance',
  'monthly',
  'results',
  'passFail',
  'year',
  'official',
] as const;
export const reportNames: Record<(typeof reportKinds)[number], string> = {
  student: 'تقرير الطالب',
  grades: 'كشف درجات الصف',
  attendance: 'تقرير الحضور',
  monthly: 'التقرير الشهري',
  results: 'تقرير النتائج',
  passFail: 'تقرير النجاح والرسوب',
  year: 'ملخص السنة الدراسية',
  official: 'كشف الدرجات الرسمي',
};
export const reportOptionsSchema = z
  .object({
    kind: z.enum(reportKinds),
    yearId: z.uuid(),
    classId: z.uuid().nullable(),
    sectionId: z.uuid().nullable(),
    bookId: z.uuid().nullable(),
    studentId: z.uuid().nullable(),
    from: z.iso.date(),
    to: z.iso.date(),
    includeInactive: z.boolean(),
    header: z.string().trim().max(300),
    footer: z.string().trim().max(300),
    teacher: z.string().trim().max(100),
    signature: z.string().trim().max(100),
    orientation: z.enum(['portrait', 'landscape']),
    absenceLimit: z.number().int().min(1).max(100).nullable().optional(),
    // The school's working days (0 = Sunday); a one-week register lists each of them, recorded or not.
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    layout: reportLayoutSchema.optional(),
  })
  .strict()
  .refine(o => o.from <= o.to, {message: 'INVALID_PERIOD'});
export type ReportOptions = z.infer<typeof reportOptionsSchema>;
// `dated`: daily and monthly grades, present in the copy kept on the device for the offline page.
export type ReportSnapshot = {
  grades: GradeSnapshot;
  attendance: AttendanceSnapshot;
  dated?: DatedScore[];
  // The school calendar and weekly timetable, for the offline page (read only there).
  calendar?: CalendarSnapshot;
  // The school's authority (migration 0053); absent means a Ministry school.
  school?: Pick<SchoolProfile, 'authority' | 'directorate'>;
};
export type ReportCell = string | number | null;
// widths: characters per column (0 = automatic), set by a saved template.
// passRates: share of passing values per column (null where not a grade column), shown as a «نسبة النجاح» row.
export type ReportTable = {
  title: string;
  columns: string[];
  rows: ReportCell[][];
  widths?: number[];
  // The builder's own column names, when a template renamed the headings.
  sources?: string[];
  passRates?: (number | null)[];
  // Starts a new printed page (one student per page when a whole class is printed).
  breakBefore?: boolean;
};
export type ReportDocument = {
  title: string;
  metadata: [string, string][];
  header: string;
  footer: string;
  teacher: string;
  signature: string;
  orientation: 'portrait' | 'landscape';
  generatedAt: string;
  // The official header lines of the school's authority («جمهورية العراق / وزارة التربية / …»).
  authority?: string;
  tables: ReportTable[];
  // The date written on the report (d/m/yyyy), chosen next to the print buttons; added when a file is made.
  date?: string;
  metrics: {label: string; value: number | null; suffix?: string}[];
  notes: string[];
  passingScore?: number;
  // Grade columns and their maximum, for the «نسبة النجاح» row (headings no longer carry «/ 100»).
  gradeMax?: Record<string, number>;
  style?: {
    fontSize: number;
    density: 'compact' | 'normal' | 'relaxed';
    hidden: ReportSection[];
    rowHeight?: number;
    headerZones?: [string, string, string];
    footerZones?: [string, string, string];
    logo?: string;
    logoPosition?: 'right' | 'center' | 'left';
  };
};
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
// There is no second round: a subject or a year is passed, failed, or not complete yet.
const resultText = (r: Pick<SubjectResult, 'passed' | 'exempt'> | null) =>
  !r || r.passed === null ? 'غير مكتمل' : r.exempt ? 'ناجح (معفو)' : r.passed ? 'ناجح' : 'راسب';
const yearStatuses = ['passed', 'failed', 'incomplete'] as const;
const overallNames: Record<OverallStatus, string> = {
  passed: 'ناجح',
  second_round: 'راسب',
  failed: 'راسب',
  incomplete: 'غير مكتمل',
};
const yearStatus = (o: ReturnType<typeof studentOverall>) => (o.status === 'second_round' ? 'failed' : o.status);
const byName = (a: {name: string}, b: {name: string}) => a.name.localeCompare(b.name, 'ar');
const columnName = (c: GradeSnapshot['columns'][number]) => (c.name === c.kind ? ar.gradeKinds[c.kind] : c.name);
export const displayReportCell = (v: ReportCell, digits: Digits = 'arab') =>
  v === null ? '—' : typeof v === 'number' ? formatNumber(v, digits, {maximumFractionDigits: 2}) : v;

// The same builder powers preview and server exports. No submitted grades or totals are trusted.
export function buildReport(s: ReportSnapshot, input: ReportOptions, generatedAt: string): ReportDocument {
  const parsed = reportOptionsSchema.safeParse(input);
  if (!parsed.success) throw new AcademicError('INVALID_INPUT');
  const o = parsed.data,
    g = s.grades,
    a = g.roster.academic;
  const year = a.years.find(y => y.id === o.yearId);
  if (!year) throw new AcademicError('NOT_FOUND');
  const cls = o.classId ? a.classes.find(c => c.id === o.classId && c.yearId === year.id) : null;
  const sec = o.sectionId
    ? a.sections.find(c => c.id === o.sectionId && c.classId === cls?.id && c.yearId === year.id)
    : null;
  if ((o.classId && !cls) || (o.sectionId && !sec)) throw new AcademicError('INVALID_PLACEMENT');
  if (o.from < year.startsOn || o.to > year.endsOn) throw new AcademicError('DATE_OUTSIDE_YEAR');
  if (o.kind === 'monthly' && o.from.slice(0, 7) !== o.to.slice(0, 7)) throw new AcademicError('INVALID_PERIOD');
  const book = o.bookId
    ? g.books.find(b => b.id === o.bookId && b.yearId === year.id && (!cls || b.classId === cls.id))
    : null;
  if (o.bookId && !book) throw new AcademicError('INVALID_REFERENCE');
  if (
    (['grades', 'passFail', 'official'].includes(o.kind) && !book) ||
    (['grades', 'results', 'passFail', 'official'].includes(o.kind) && !cls)
  )
    throw new AcademicError('INVALID_REFERENCE');
  const student = o.studentId ? g.roster.students.find(st => st.id === o.studentId) : null;
  // No student chosen: every student of the chosen class, one per page.
  if (o.kind === 'student' && ((o.studentId && !student) || (!o.studentId && !cls)))
    throw new AcademicError('NOT_FOUND');
  if (
    o.kind === 'student' &&
    student &&
    !g.roster.enrollments.some(
      e =>
        e.studentId === student.id &&
        e.yearId === year.id &&
        (!cls || e.classId === cls.id) &&
        (!sec || e.sectionId === sec.id)
    )
  )
    throw new AcademicError('NOT_FOUND');
  const selected = g.roster.enrollments.filter(
    e =>
      e.yearId === year.id &&
      (!cls || e.classId === cls.id) &&
      (!sec || e.sectionId === sec.id) &&
      (o.kind !== 'student' || !student || e.studentId === student.id)
  );
  const roster = selected.filter(
    e =>
      o.includeInactive ||
      (o.kind === 'student' && !!student) ||
      (e.status === 'active' && !g.roster.students.find(st => st.id === e.studentId)?.archived)
  );
  const enrollmentIds = new Set(selected.map(e => e.id));
  const sessions = s.attendance.sessions.filter(
    r =>
      !r.archived &&
      r.yearId === year.id &&
      (!cls || r.classId === cls.id) &&
      (!sec || r.sectionId === sec.id) &&
      r.date >= o.from &&
      r.date <= o.to &&
      (!book || r.subjectId === book.subjectId)
  );
  const sessionIds = new Set(sessions.map(r => r.id));
  const records = s.attendance.records.filter(r => sessionIds.has(r.sessionId) && enrollmentIds.has(r.enrollmentId));
  const overalls = new Map<string, ReturnType<typeof studentOverall>>();
  const overall = (e: (typeof selected)[number]) => {
    if (!overalls.has(e.id)) overalls.set(e.id, studentOverall(g, e));
    return overalls.get(e.id)!;
  };
  // Primary one to three are marked out of 10.
  const scaleOf = (classId: string) => gradeScale(a.classes.find(c => c.id === classId)?.name);
  const result = (b: GradeBook, eid: string): SubjectResult => {
    const e = selected.find(x => x.id === eid);
    const fromYear = e && overall(e).subjects.find(r => r.book?.id === b.id)?.result;
    return (
      fromYear ??
      calculateSubjectResult(
        b.policy,
        g.columns.filter(c => c.bookId === b.id),
        Object.fromEntries(
          g.cells.filter(c => c.bookId === b.id && c.enrollmentId === eid).map(c => [c.columnId, c.score])
        ),
        false,
        scaleOf(b.classId)
      )
    );
  };
  // The grade card of primary one to three: four months, mid-year, four months, the final exam.
  const cardHeadings = [...primaryMonths.slice(0, 4), 'نصف السنة', ...primaryMonths.slice(4), 'الامتحان النهائي'];
  const cardColumnsOf = (bookId: string) => {
    const live = g.columns.filter(c => c.bookId === bookId && !c.archived && c.enabled);
    const month = (name: string) => live.find(c => c.kind === 'monthly' && c.name === name);
    return [
      ...primaryMonths.slice(0, 4).map(month),
      live.find(c => c.kind === 'mid_year'),
      ...primaryMonths.slice(4).map(month),
      live.find(c => c.kind === 'final_exam'),
    ];
  };
  const studentOf = (e: {studentId: string}) => g.roster.students.find(st => st.id === e.studentId)!;
  const sortByName = <T extends {studentId: string}>(list: T[]) =>
    [...list].sort((x, y) => byName(studentOf(x), studentOf(y)));
  const subject = (b: GradeBook) => a.subjects.find(r => r.id === b.subjectId)?.name ?? '';
  const tables: ReportTable[] = [],
    metrics: ReportDocument['metrics'] = [];
  const gradeMax: Record<string, number> = {};
  const graded = (name: string, max = 100) => ((gradeMax[name] = max), name);
  const metadata: [string, string][] = [
    ['المدرسة', a.workspace.schoolName],
    ['السنة الدراسية', year.name],
    ['الصف', cls?.name ?? 'جميع الصفوف'],
    ...(sec ? [['الشعبة', sec.name] as [string, string]] : []),
    ['المادة', book ? subject(book) : 'جميع المواد والحضور العام'],
    ['الفترة', `${dayText(o.from)} حتى ${dayText(o.to)}`],
  ];
  if (student && o.kind === 'student') metadata.push(['الطالب', student.name], ['رمز الطالب', student.code]);
  const notes = [
    'الشرطة تعني أن القيمة غير متوفرة، والصفر درجة مسجلة. النتائج تتبع سياسة كل سجل درجات؛ غير المكتمل لا يُحسب راسبًا.',
  ];
  const gradeSummary = (b: GradeBook) => {
    const rows = sortByName(roster.filter(e => e.classId === b.classId)).map(e => ({e, ...result(b, e.id)}));
    const values = rows.flatMap(r => (r.effectiveGrade === null ? [] : [r.effectiveGrade]));
    const passed = rows.filter(r => r.effectivePassed === true).length,
      failed = rows.filter(r => r.effectivePassed === false).length;
    return {
      rows,
      values,
      passed,
      failed,
      incomplete: rows.length - passed - failed,
      rate: passed + failed ? (passed / (passed + failed)) * 100 : null,
    };
  };
  if (book && ['grades', 'passFail', 'official'].includes(o.kind)) {
    const pick = (ids: string[]) =>
      g.columns
        .filter(c => c.bookId === book.id && !c.archived && c.enabled && ids.includes(c.id))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    const terms = pick(book.policy.annualIds),
      exam = pick([book.policy.examId]);
    const score = (c: (typeof terms)[number], eid: string) =>
      g.cells.find(v => v.columnId === c.id && v.enrollmentId === eid)?.score ?? null;
    const summary = gradeSummary(book),
      full = ['grades', 'official'].includes(o.kind);
    if (scaleOf(book.classId) === 10) {
      const cols = cardColumnsOf(book.id);
      tables.push({
        title: reportNames[o.kind],
        columns: ['اسم الطالب', 'الشعبة', ...cardHeadings.map(h => graded(h, 10))],
        rows: summary.rows.map(r => [
          studentOf(r.e).name,
          a.sections.find(x => x.id === r.e.sectionId)?.name ?? '',
          ...cols.map(c => (c ? score(c, r.e.id) : null)),
        ]),
      });
    } else
      tables.push({
        title: reportNames[o.kind],
        columns: [
          'اسم الطالب',
          'الشعبة',
          ...(full ? terms.map(c => graded(columnName(c), c.maxScore)) : []),
          graded('السعي السنوي', scaleOf(book.classId)),
          ...(full ? exam.map(c => graded(columnName(c), c.maxScore)) : []),
          graded('الدرجة النهائية', scaleOf(book.classId)),
          'النتيجة',
        ],
        rows: summary.rows.map(r => [
          studentOf(r.e).name,
          a.sections.find(x => x.id === r.e.sectionId)?.name ?? '',
          ...(full ? terms.map(c => score(c, r.e.id)) : []),
          r.annualAverage,
          ...(full ? exam.map(c => score(c, r.e.id)) : []),
          r.finalGrade,
          resultText(r),
        ]),
      });
    metrics.push(
      {label: 'ناجح', value: summary.passed},
      {label: 'راسب', value: summary.failed},
      {label: 'غير مكتمل', value: summary.incomplete},
      {label: 'نسبة النجاح', value: summary.rate, suffix: '%'}
    );
    if (o.kind === 'passFail')
      tables.push({
        title: 'الخلاصة',
        columns: ['عدد الطلاب', 'ناجح', 'راسب', 'غير مكتمل', 'نسبة النجاح %'],
        rows: [[summary.rows.length, summary.passed, summary.failed, summary.incomplete, summary.rate]],
      });
  }
  if (o.kind === 'results' && cls) {
    const subjects = cls.subjectIds.map(id => a.subjects.find(r => r.id === id)?.name ?? '');
    const rows = sortByName(roster).map(e => ({e, year: overall(e)}));
    const count = (k: (typeof yearStatuses)[number]) => rows.filter(r => yearStatus(r.year) === k).length;
    tables.push({
      title: reportNames.results,
      columns: [
        'اسم الطالب',
        'الشعبة',
        ...subjects.map(n => graded(n, scaleOf(cls.id))),
        'مواد الرسوب',
        'المعدل العام',
        'النتيجة العامة',
      ],
      rows: rows.map(({e, year: y}) => [
        studentOf(e).name,
        a.sections.find(x => x.id === e.sectionId)?.name ?? '',
        ...y.subjects.map(r => r.result?.effectiveGrade ?? null),
        y.failedSubjects,
        y.average,
        overallNames[y.status],
      ]),
    });
    const decided = count('passed') + count('failed');
    tables.push({
      title: 'الخلاصة',
      columns: ['عدد الطلاب', 'ناجح', 'راسب', 'غير مكتمل', 'نسبة النجاح %'],
      rows: [
        [
          rows.length,
          count('passed'),
          count('failed'),
          count('incomplete'),
          decided ? (count('passed') / decided) * 100 : null,
        ],
      ],
    });
  }
  if (o.kind === 'student' || o.kind === 'year') {
    const books = g.books.filter(
      b =>
        b.yearId === year.id &&
        (!cls || b.classId === cls.id) &&
        (!book || b.id === book.id) &&
        roster.some(e => e.classId === b.classId)
    );
    if (o.kind === 'student')
      for (const [index, e] of (student ? roster.slice(0, 1) : sortByName(roster)).entries()) {
        const one = studentOf(e);
        const breakBefore = index > 0;
        if (scaleOf(e.classId) === 10) {
          const clsName = a.classes.find(c => c.id === e.classId)?.name ?? '';
          const sectionName =
            classSections(a, year.id, e.classId).length > 1 ? a.sections.find(x => x.id === e.sectionId)?.name : '';
          const subjectsOf = (a.classes.find(c => c.id === e.classId)?.subjectIds ?? []).flatMap(id => {
            const b = g.books.find(x => x.yearId === year.id && x.classId === e.classId && x.subjectId === id);
            return b ? [b] : [];
          });
          const rows: ReportCell[][] = subjectsOf.map(b => [
            subject(b),
            ...cardColumnsOf(b.id).map(c =>
              c ? (g.cells.find(v => v.columnId === c.id && v.enrollmentId === e.id)?.score ?? null) : null
            ),
            '',
          ]);
          const total = cardHeadings.map((_, i) => {
            const values = rows.map(r => r[i + 1]).filter((v): v is number => typeof v === 'number');
            return values.length ? Math.round(values.reduce((x, y) => x + y, 0) * 100) / 100 : null;
          });
          tables.push({
            title: `كارت درجات · ${one.name} · الصف: ${clsName}${sectionName ? ` · الشعبة: ${sectionName}` : ''}`,
            columns: ['الدروس', ...cardHeadings, 'الملاحظات'],
            rows: [...rows, ['المجموع', ...total, ''], ['النتيجة', ...cardHeadings.map(() => ''), '']],
            breakBefore,
          });
          continue;
        }
        tables.push({
          breakBefore,
          title: 'بيانات الطالب',
          columns: ['اسم الطالب', 'الصف', 'الشعبة'],
          rows: e
            ? [
                [
                  one.name,
                  a.classes.find(c => c.id === e.classId)?.name ?? '',
                  a.sections.find(x => x.id === e.sectionId)?.name ?? '',
                ],
              ]
            : [],
        });
        // The school report card (البطاقة المدرسية): each subject's term grades, then the annual work, the final exam,
        // the final grade and the result.
        const scale = scaleOf(e.classId);
        const termScore = (bookId: string, kind: string) => {
          const c = g.columns.find(x => x.bookId === bookId && x.kind === kind && !x.archived && x.enabled);
          return c ? (g.cells.find(v => v.columnId === c.id && v.enrollmentId === e.id)?.score ?? null) : null;
        };
        tables.push({
          title: 'نتائج المواد',
          columns: [
            'المادة',
            graded('معدل الفصل الأول', scale),
            graded('نصف السنة', scale),
            graded('معدل الفصل الثاني', scale),
            graded('السعي السنوي', scale),
            graded('الامتحان النهائي', scale),
            graded('الدرجة النهائية', scale),
            'النتيجة',
          ],
          rows: books
            .filter(b => b.classId === e.classId)
            .map(b => {
              const r = result(b, e.id);
              return [
                subject(b),
                termScore(b.id, 'first_term'),
                termScore(b.id, 'mid_year'),
                termScore(b.id, 'second_term'),
                r.annualAverage,
                termScore(b.id, 'final_exam'),
                r.finalGrade,
                resultText(r),
              ];
            }),
        });
        const y = overall(e);
        tables.push({
          title: 'النتيجة العامة',
          columns: ['المعدل العام', 'مواد الرسوب', 'النتيجة العامة'],
          rows: [[y.average, y.failedSubjects, overallNames[y.status]]],
        });
      }
    if (o.kind === 'year') {
      tables.push({
        title: 'إحصائيات الصفوف والمواد',
        columns: ['الصف', 'المادة', 'الطلاب', 'ناجح', 'راسب', 'غير مكتمل', 'نسبة النجاح %', 'متوسط الدرجة النهائية'],
        rows: books.map(b => {
          const r = gradeSummary(b);
          return [
            a.classes.find(c => c.id === b.classId)?.name ?? '',
            subject(b),
            r.rows.length,
            r.passed,
            r.failed,
            r.incomplete,
            r.rate,
            mean(r.values),
          ];
        }),
      });
      const classIds = a.classes
        .filter(c => roster.some(e => e.classId === c.id))
        .sort((x, y) => x.sortOrder - y.sortOrder)
        .map(c => c.id);
      tables.push({
        title: 'النتائج العامة بحسب الصف',
        columns: ['الصف', 'الطلاب', ...yearStatuses.map(k => overallNames[k]), 'نسبة النجاح %'],
        rows: classIds.map(id => {
          const list = roster.filter(e => e.classId === id).map(e => yearStatus(overall(e)));
          const n = (k: (typeof yearStatuses)[number]) => list.filter(v => v === k).length;
          const decided = n('passed') + n('failed');
          return [
            a.classes.find(c => c.id === id)?.name ?? '',
            list.length,
            ...yearStatuses.map(n),
            decided ? (n('passed') / decided) * 100 : null,
          ];
        }),
      });
    }
  }
  if (
    ['attendance', 'monthly', 'year'].includes(o.kind) ||
    (o.kind === 'student' && !!student && scaleOf(roster[0]?.classId ?? '') !== 10)
  ) {
    const stats = attendanceStats(records);
    metrics.push(
      {label: 'حاضر', value: stats.present},
      {label: 'غائب', value: stats.absent},
      {label: 'متأخر', value: stats.late},
      {label: 'غياب بعذر', value: stats.excused},
      {label: 'إجازة', value: stats.leave},
      {label: 'غير مسجل', value: stats.unmarked},
      {label: 'نسبة الحضور', value: stats.rate, suffix: '%'}
    );
    // With no sessions in the period there is nothing to list, except a week's register: a blank sheet to fill by hand.
    const blankWeek = o.kind === 'attendance' && (Date.parse(o.to) - Date.parse(o.from)) / 86400000 <= 6;
    const listed =
      !sessions.length && !blankWeek
        ? []
        : sortByName(selected.filter(e => roster.includes(e) || records.some(r => r.enrollmentId === e.id)));
    // dd/mm/yy, like every date on the platform.
    const dateText = dayText;
    const wholeYear = o.from === year.startsOn && o.to === year.endsOn;
    const period =
      o.kind === 'monthly'
        ? ` · شهر ${new Date(`${o.from}T00:00:00Z`).toLocaleDateString('ar-IQ-u-nu-latn', {month: 'long', year: 'numeric', timeZone: 'UTC'})}`
        : wholeYear
          ? ''
          : ` · من ${dateText(o.from)} إلى ${dateText(o.to)}`;
    // Optional warning: absence share of recorded days (excused excluded) at or above the chosen limit.
    const limit = o.absenceLimit ?? null;
    const absence = (t: ReturnType<typeof attendanceStats>) =>
      t.present + t.late + t.absent ? (t.absent / (t.present + t.late + t.absent)) * 100 : null;
    const over = (t: ReturnType<typeof attendanceStats>) => limit !== null && (absence(t) ?? 0) >= limit;
    const late = stats.late > 0;
    const leave = stats.leave > 0;
    if (o.kind !== 'student')
      tables.push({
        title: `ملخص حضور الطلاب${period}`,
        columns: [
          'اسم الطالب',
          ...(cls ? [] : ['الصف']),
          'الشعبة',
          'حاضر',
          'غائب',
          ...(late ? ['متأخر'] : []),
          'غياب بعذر',
          ...(leave ? ['إجازة'] : []),
          'نسبة الحضور %',
          ...(limit !== null ? [`تجاوز حد الغياب ${limit}%`] : []),
        ],
        rows: listed.map(e => {
          const t = attendanceStats(records.filter(r => r.enrollmentId === e.id));
          return [
            studentOf(e).name,
            ...(cls ? [] : [a.classes.find(r => r.id === e.classId)?.name ?? '']),
            a.sections.find(r => r.id === e.sectionId)?.name ?? '',
            t.present,
            t.absent,
            ...(late ? [t.late] : []),
            t.excused,
            ...(leave ? [t.leave] : []),
            t.rate,
            ...(limit !== null ? [over(t) ? 'نعم' : 'لا'] : []),
          ];
        }),
      });
    else
      tables.push({
        title: 'ملخص الحضور',
        columns: [
          'حاضر',
          'غائب',
          ...(late ? ['متأخر'] : []),
          'غياب بعذر',
          ...(leave ? ['إجازة'] : []),
          'نسبة الحضور %',
        ],
        rows: [
          [
            stats.present,
            stats.absent,
            ...(late ? [stats.late] : []),
            stats.excused,
            ...(leave ? [stats.leave] : []),
            stats.rate,
          ],
        ],
      });
    // The daily register of the paper attendance book (سجل الحضور والغياب اليومي): a student per row, a school day
    // per column, absences marked and counted. Shown for a month (or any period of up to 31 days).
    const spanDays = (Date.parse(o.to) - Date.parse(o.from)) / 86400000;
    // A week (up to 7 days): every working day of it, with its name, so the sheet is the week's page of the register.
    const weekly = o.kind === 'attendance' && spanDays <= 6;
    const working = new Set(o.weekdays ?? [0, 1, 2, 3, 4]);
    const range: string[] = [];
    if (weekly)
      for (let t = Date.parse(o.from); t <= Date.parse(o.to); t += 86400000) {
        const d = new Date(t);
        if (working.has(d.getUTCDay())) range.push(d.toISOString().slice(0, 10));
      }
    const days = [...new Set([...range, ...sessions.map(x => x.date)])].sort();
    const dayName = (d: string) =>
      new Date(`${d}T00:00:00Z`).toLocaleDateString('ar-IQ', {weekday: 'long', timeZone: 'UTC'});
    if (
      o.kind !== 'student' &&
      listed.length &&
      days.length &&
      (weekly || sessions.length) &&
      (o.kind === 'monthly' || spanDays <= 31)
    ) {
      const rank: Record<string, number> = {absent: 5, excused: 4, leave: 3, late: 2, present: 1};
      const mark: Record<string, string> = {
        absent: 'غ',
        excused: 'ع',
        leave: 'ج',
        late: 'ت',
        present: weekly ? '✓' : '',
      };
      const dayOf = new Map(sessions.map(x => [x.id, x.date]));
      tables.push({
        title: weekly ? `سجل الحضور الأسبوعي${period}` : `سجل الحضور والغياب اليومي${period}`,
        columns: [
          'اسم الطالب',
          ...days.map(d => (weekly ? `${dayName(d)} ` : '') + `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`),
          'مجموع الغياب',
          'بعذر',
        ],
        rows: listed.map(e => {
          const own = records.filter(r => r.enrollmentId === e.id && r.status);
          const worst = (d: string) =>
            own
              .filter(r => dayOf.get(r.sessionId) === d)
              .reduce<string | null>((w, r) => (!w || rank[r.status!] > rank[w] ? r.status! : w), null);
          const marks = days.map(d => worst(d));
          return [
            studentOf(e).name,
            ...marks.map(m => (m ? mark[m] : '')),
            marks.filter(m => m === 'absent').length,
            marks.filter(m => m === 'excused').length,
          ];
        }),
      });
      notes.push(
        weekly
          ? 'في سجل الحضور الأسبوعي: ✓ حاضر، غ غائب، ع غياب بعذر، ج إجازة، ت متأخر، والخانة الفارغة غير مسجل.'
          : 'في سجل الحضور اليومي: غ غائب، ع غياب بعذر، ج إجازة، ت متأخر، والخانة الفارغة حاضر أو غير مسجل.'
      );
    }
    if (o.kind === 'student')
      tables.push({
        title: 'تفاصيل الحضور',
        columns: ['التاريخ', 'المادة', 'الحالة', 'الملاحظة'],
        rows: records
          .map(r => ({r, session: sessions.find(x => x.id === r.sessionId)!}))
          .sort((x, y) => x.session.date.localeCompare(y.session.date))
          .map(({r, session}) => {
            return [
              dateText(session.date),
              session.subjectId ? (a.subjects.find(x => x.id === session.subjectId)?.name ?? '') : 'حضور عام',
              {
                present: 'حاضر',
                absent: 'غائب',
                late: 'متأخر',
                excused: 'غياب بعذر',
                leave: 'إجازة',
                unmarked: 'غير مسجل',
              }[r.status ?? 'unmarked'],
              r.notes,
            ];
          })
          .filter(r => r[2] !== 'غير مسجل'),
      });
    if (o.kind === 'year')
      tables.push({
        title: 'الحضور بحسب الشهر',
        columns: [
          'الشهر',
          'حاضر',
          'غائب',
          ...(late ? ['متأخر'] : []),
          'غياب بعذر',
          ...(leave ? ['إجازة'] : []),
          'نسبة الحضور %',
        ],
        rows: [...new Set(sessions.map(r => r.date.slice(0, 7)))].sort().map(month => {
          const ids = new Set(sessions.filter(r => r.date.startsWith(month)).map(r => r.id));
          const t = attendanceStats(records.filter(r => ids.has(r.sessionId)));
          const name = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('ar-IQ-u-nu-latn', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          });
          return [name, t.present, t.absent, ...(late ? [t.late] : []), t.excused, ...(leave ? [t.leave] : []), t.rate];
        }),
      });
    notes.push(
      'الحضور يمثل فرص الجلسات، والمتأخر ضمن الحضور، والغياب بعذر والإجازة وغير المسجل خارج النسبة. الجلسات المؤرشفة مستبعدة، وتبقى سجلات المنسحبين والمؤرشفين ضمن التاريخ. اختيار مادة يستبعد جلسات الحضور العام. التقرير الشهري يعرض الحضور خلال الشهر فقط.'
    );
  }
  if (tables.reduce((n, t) => n + t.rows.length, 0) > 10000) throw new AcademicError('REPORT_LIMIT');
  // A class with a single section (or none) has no "section" for the teacher: the column and the heading word go.
  if (!usesSections(a, year.id, cls?.id)) {
    for (const t of tables) {
      const i = t.columns.indexOf('الشعبة');
      if (i < 0) continue;
      t.columns.splice(i, 1);
      for (const row of t.rows) row.splice(i, 1);
    }
    const m = metadata.findIndex(([label]) => label === 'الشعبة');
    if (m >= 0) metadata.splice(m, 1);
  }
  const doc: ReportDocument = {
    title:
      o.kind === 'attendance' && (Date.parse(o.to) - Date.parse(o.from)) / 86400000 <= 6
        ? 'سجل الحضور الأسبوعي'
        : reportNames[o.kind],
    passingScore: book?.policy.passingScore ?? 50,
    metadata,
    header: o.header,
    footer: o.footer,
    teacher: o.teacher,
    signature: o.signature,
    orientation: o.orientation,
    generatedAt,
    authority: s.school ? authorityBlock(s.school) : undefined,
    tables,
    metrics,
    notes,
    gradeMax,
  };
  return o.layout ? applyReportLayout(doc, o.layout) : doc;
}
