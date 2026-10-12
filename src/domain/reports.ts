import {z} from 'zod';
import {AcademicError} from './academic';
import {
  calculateSubjectResult,
  secondRoundColumn,
  studentOverall,
  overallStatuses,
  type GradeSnapshot,
  type GradeBook,
  type OverallStatus,
} from './grades';
import {attendanceStats, type AttendanceSnapshot} from './attendance';
import {ar} from '@/i18n/ar';
import {formatNumber, type Digits} from '@/lib/digits';
import {applyReportLayout, reportLayoutSchema, type ReportSection} from './report-layout';
import {usesSections} from './academic';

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
    layout: reportLayoutSchema.optional(),
  })
  .strict()
  .refine(o => o.from <= o.to, {message: 'INVALID_PERIOD'});
export type ReportOptions = z.infer<typeof reportOptionsSchema>;
export type ReportSnapshot = {grades: GradeSnapshot; attendance: AttendanceSnapshot};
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
  tables: ReportTable[];
  metrics: {label: string; value: number | null; suffix?: string}[];
  notes: string[];
  passingScore?: number;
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
const status = (p: boolean | null) => (p === null ? 'غير مكتمل' : p ? 'ناجح' : 'راسب');
const overallNames: Record<OverallStatus, string> = {
  passed: 'ناجح',
  second_round: 'مكمل (دور ثانٍ)',
  failed: 'راسب',
  incomplete: 'غير مكتمل',
};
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
  if (
    o.kind === 'student' &&
    (!student ||
      !g.roster.enrollments.some(
        e =>
          e.studentId === student.id &&
          e.yearId === year.id &&
          (!cls || e.classId === cls.id) &&
          (!sec || e.sectionId === sec.id)
      ))
  )
    throw new AcademicError('NOT_FOUND');
  const selected = g.roster.enrollments.filter(
    e =>
      e.yearId === year.id &&
      (!cls || e.classId === cls.id) &&
      (!sec || e.sectionId === sec.id) &&
      (o.kind !== 'student' || e.studentId === student?.id)
  );
  const roster = selected.filter(
    e =>
      o.includeInactive ||
      o.kind === 'student' ||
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
  const result = (b: GradeBook, eid: string) =>
    calculateSubjectResult(
      b.policy,
      g.columns.filter(c => c.bookId === b.id),
      Object.fromEntries(
        g.cells.filter(c => c.bookId === b.id && c.enrollmentId === eid).map(c => [c.columnId, c.score])
      )
    );
  const subject = (b: GradeBook) => a.subjects.find(r => r.id === b.subjectId)?.name ?? '';
  const tables: ReportTable[] = [],
    metrics: ReportDocument['metrics'] = [];
  const metadata: [string, string][] = [
    ['المدرسة', a.workspace.schoolName],
        ['السنة الدراسية', year.name],
    ['الصف', cls?.name ?? 'جميع الصفوف'],
    ['الشعبة', sec?.name ?? 'جميع الشعب'],
    ['المادة', book ? subject(book) : 'جميع المواد والحضور العام'],
    ['الفترة', `${o.from} — ${o.to}`],
  ];
  if (student && o.kind === 'student') metadata.push(['الطالب', student.name], ['رمز الطالب', student.code]);
  const notes = [
    'الشرطة تعني أن القيمة غير متوفرة، والصفر درجة مسجلة. النتائج تتبع سياسة كل سجل درجات؛ غير المكتمل لا يُحسب راسبًا.',
  ];
  const gradeSummary = (b: GradeBook) => {
    const rows = roster.filter(e => e.classId === b.classId).map(e => ({e, ...result(b, e.id)}));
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
    const cols = g.columns
      .filter(c => c.bookId === book.id && !c.archived && c.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const summary = gradeSummary(book),
      full = ['grades', 'official'].includes(o.kind),
      second = !!secondRoundColumn(g.columns.filter(c => c.bookId === book.id));
    const groups =
      full && cols.length
        ? Array.from({length: Math.ceil(cols.length / 6)}, (_, i) => cols.slice(i * 6, i * 6 + 6))
        : [[]];
    for (const [index, group] of groups.entries())
      tables.push({
        title: reportNames[o.kind] + (groups.length > 1 ? ` · ${index + 1}/${groups.length}` : ''),
        columns: [
          'رمز الطالب',
          'اسم الطالب',
          'الشعبة',
          'حالة الالتحاق',
          ...group.map(c => `${columnName(c)} / ${c.maxScore}`),
          'السعي السنوي / 100',
          'النهائي / 100',
          ...(second ? ['نتيجة الدور الثاني / 100'] : []),
          'النتيجة',
        ],
        rows: summary.rows.map(r => {
          const st = g.roster.students.find(st => st.id === r.e.studentId)!;
          return [
            st.code,
            st.name,
            a.sections.find(x => x.id === r.e.sectionId)?.name ?? '',
            st.archived ? 'طالب مؤرشف' : r.e.status === 'active' ? 'منتظم' : 'منسحب',
            ...group.map(c => g.cells.find(v => v.columnId === c.id && v.enrollmentId === r.e.id)?.score ?? null),
            r.annualAverage,
            r.finalGrade,
            ...(second ? [r.secondRoundGrade] : []),
            status(r.effectivePassed),
          ];
        }),
      });
    metrics.push(
      {label: 'ناجح', value: summary.passed},
      {label: 'راسب', value: summary.failed},
      {label: 'غير مكتمل', value: summary.incomplete},
      {label: 'نسبة النجاح', value: summary.rate, suffix: '%'},
      {label: 'نسبة الرسوب', value: summary.rate === null ? null : 100 - summary.rate, suffix: '%'},
      {label: 'متوسط النهائي', value: mean(summary.values)},
      {label: 'أعلى درجة', value: summary.values.length ? Math.max(...summary.values) : null},
      {label: 'أدنى درجة', value: summary.values.length ? Math.min(...summary.values) : null}
    );
    tables.push({
      title: 'مقارنة أعمدة الدرجات والفصول',
      columns: ['العمود', 'الدرجة القصوى', 'الدرجات المسجلة', 'متوسط الدرجة', 'المتوسط من 100'],
      rows: cols.map(c => {
        const ids = new Set(summary.rows.map(r => r.e.id));
        const values = g.cells
          .filter(r => r.columnId === c.id && ids.has(r.enrollmentId) && r.score !== null)
          .map(r => r.score!);
        const avg = mean(values);
        return [columnName(c), c.maxScore, values.length, avg, avg === null ? null : (avg / c.maxScore) * 100];
      }),
    });
    notes.push(
      'نسب النجاح والرسوب من النتائج المكتملة في المادة المختارة فقط، والمتوسطات تستبعد القيم المفقودة. الفترة الزمنية تخص الحضور؛ الدرجات لقطة السنة المحفوظة وليست درجات شهرية.'
    );
  }
  if (o.kind === 'results' && cls) {
    const subjects = cls.subjectIds.map(id => a.subjects.find(r => r.id === id)?.name ?? '');
    const rows = roster.map(e => ({e, overall: studentOverall(g, e)}));
    const count = (k: OverallStatus) => rows.filter(r => r.overall.status === k).length;
    tables.push({
      title: reportNames.results,
      columns: [
        'رمز الطالب',
        'اسم الطالب',
        'الشعبة',
        'حالة الالتحاق',
        ...subjects.map(n => `${n} / 100`),
        'مواد الرسوب',
        'المعدل العام',
        'النتيجة العامة',
      ],
      rows: rows.map(({e, overall}) => {
        const st = g.roster.students.find(st => st.id === e.studentId)!;
        return [
          st.code,
          st.name,
          a.sections.find(x => x.id === e.sectionId)?.name ?? '',
          st.archived ? 'طالب مؤرشف' : e.status === 'active' ? 'منتظم' : 'منسحب',
          ...overall.subjects.map(r => r.result?.effectiveGrade ?? null),
          overall.failedSubjects,
          overall.average,
          overallNames[overall.status],
        ];
      }),
    });
    const decided = count('passed') + count('failed');
    metrics.push(...overallStatuses.map(k => ({label: overallNames[k], value: count(k)})), {
      label: 'نسبة النجاح',
      value: decided ? (count('passed') / decided) * 100 : null,
      suffix: '%',
    });
    notes.push(
      a.workspace.secondRoundMaxSubjects > 0
        ? `النتيجة العامة تشمل جميع مواد الصف: الناجح في كل المواد ناجح، والراسب في ${a.workspace.secondRoundMaxSubjects} مواد أو أقل مكمل يؤدي الدور الثاني، ومن تجاوز ذلك أو رسب في الدور الثاني راسب. المادة دون سجل درجات تجعل النتيجة غير مكتملة. نسبة النجاح من النتائج المحسومة فقط.`
        : 'النتيجة العامة تشمل جميع مواد الصف: الناجح في كل المواد ناجح، والراسب في أي مادة راسب. المادة دون سجل درجات تجعل النتيجة غير مكتملة. نسبة النجاح من النتائج المحسومة فقط.'
    );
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
      tables.push({
        title: 'نتائج المواد',
        columns: [
          'الصف',
          'الشعبة',
          'المادة',
          'السعي السنوي / 100',
          'النهائي / 100',
          'نتيجة الدور الثاني / 100',
          'النتيجة',
        ],
        rows: books.flatMap(b =>
          roster
            .filter(e => e.classId === b.classId)
            .map(e => {
              const r = result(b, e.id);
              return [
                a.classes.find(c => c.id === b.classId)?.name ?? '',
                a.sections.find(x => x.id === e.sectionId)?.name ?? '',
                subject(b),
                r.annualAverage,
                r.finalGrade,
                r.secondRoundGrade,
                status(r.effectivePassed),
              ];
            })
        ),
      });
    if (o.kind === 'student')
      for (const e of roster) {
        const overall = studentOverall(g, e);
        metadata.push([
          'النتيجة العامة',
          `${overallNames[overall.status]}${overall.average === null ? '' : ` · المعدل ${overall.average}`}`,
        ]);
      }
    else
      tables.push({
        title: 'إحصائيات الصفوف والمواد',
        columns: [
          'الصف',
          'المادة',
          'الطلاب',
          'ناجح',
          'راسب',
          'غير مكتمل',
          'نسبة النجاح %',
          'متوسط النهائي',
          'أعلى درجة',
          'أدنى درجة',
        ],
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
            r.values.length ? Math.max(...r.values) : null,
            r.values.length ? Math.min(...r.values) : null,
          ];
        }),
      });
    if (o.kind === 'year') {
      const classIds = [...new Set(roster.map(e => e.classId))];
      tables.push({
        title: 'النتائج العامة بحسب الصف',
        columns: ['الصف', 'الطلاب', ...overallStatuses.map(k => overallNames[k]), 'نسبة النجاح %'],
        rows: classIds.map(id => {
          const list = roster.filter(e => e.classId === id).map(e => studentOverall(g, e).status);
          const n = (k: OverallStatus) => list.filter(v => v === k).length;
          const decided = n('passed') + n('failed');
          return [
            a.classes.find(c => c.id === id)?.name ?? '',
            list.length,
            ...overallStatuses.map(n),
            decided ? (n('passed') / decided) * 100 : null,
          ];
        }),
      });
    }
    notes.push('إحصائيات المواد تعرض كل مادة على حدة، والنتيجة العامة للطالب تشمل جميع مواد صفه.');
  }
  if (['attendance', 'monthly', 'student', 'year'].includes(o.kind)) {
    const stats = attendanceStats(records);
    metrics.push(
      {label: 'حاضر', value: stats.present},
      {label: 'غائب', value: stats.absent},
      {label: 'متأخر', value: stats.late},
      {label: 'مجاز', value: stats.excused},
      {label: 'غير مسجل', value: stats.unmarked},
      {label: 'نسبة الحضور', value: stats.rate, suffix: '%'}
    );
    const withRecords = selected.filter(e => records.some(r => r.enrollmentId === e.id));
    // Optional warning: absence share of recorded opportunities (excused and unmarked excluded) at or above the chosen limit.
    const limit = o.absenceLimit ?? null;
    const absence = (t: ReturnType<typeof attendanceStats>) =>
      t.present + t.late + t.absent ? (t.absent / (t.present + t.late + t.absent)) * 100 : null;
    const over = (t: ReturnType<typeof attendanceStats>) => limit !== null && (absence(t) ?? 0) >= limit;
    if (limit !== null)
      metrics.push({
        label: 'تجاوزوا حد الغياب',
        value: withRecords.filter(e => over(attendanceStats(records.filter(r => r.enrollmentId === e.id)))).length,
      });
    tables.push({
      title: 'ملخص حضور الطلاب',
      columns: [
        'رمز الطالب',
        'اسم الطالب',
        'الصف',
        'الشعبة',
        'حاضر',
        'غائب',
        'متأخر',
        'مجاز',
        'غير مسجل',
        'الحضور %',
        ...(limit !== null ? [`تجاوز حد الغياب ${limit}%`] : []),
      ],
      rows: withRecords
        .map(e => {
          const st = g.roster.students.find(r => r.id === e.studentId)!;
          const t = attendanceStats(records.filter(r => r.enrollmentId === e.id));
          return [
            st.code,
            st.name,
            a.classes.find(r => r.id === e.classId)?.name ?? '',
            a.sections.find(r => r.id === e.sectionId)?.name ?? '',
            t.present,
            t.absent,
            t.late,
            t.excused,
            t.unmarked,
            t.rate,
            ...(limit !== null ? [over(t) ? 'نعم' : 'لا'] : []),
          ];
        })
        .sort((a, b) => Number(b[5]) - Number(a[5])),
    });
    if (o.kind === 'student')
      tables.push({
        title: 'تفاصيل الحضور',
        columns: ['التاريخ', 'المادة', 'الحالة', 'الملاحظة'],
        rows: records
          .map(r => {
            const session = sessions.find(x => x.id === r.sessionId)!;
            return [
              session.date,
              session.subjectId ? (a.subjects.find(x => x.id === session.subjectId)?.name ?? '') : 'حضور عام',
              {present: 'حاضر', absent: 'غائب', late: 'متأخر', excused: 'مجاز', unmarked: 'غير مسجل'}[
                r.status ?? 'unmarked'
              ],
              r.notes,
            ];
          })
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      });
    if (o.kind === 'year')
      tables.push({
        title: 'الحضور بحسب الشهر',
        columns: ['الشهر', 'حاضر', 'غائب', 'متأخر', 'مجاز', 'غير مسجل', 'الحضور %'],
        rows: [...new Set(sessions.map(r => r.date.slice(0, 7)))].sort().map(month => {
          const ids = new Set(sessions.filter(r => r.date.startsWith(month)).map(r => r.id));
          const t = attendanceStats(records.filter(r => ids.has(r.sessionId)));
          return [month, t.present, t.absent, t.late, t.excused, t.unmarked, t.rate];
        }),
      });
    notes.push(
      'الحضور يمثل فرص الجلسات، والمتأخر ضمن الحضور، والمجاز وغير المسجل خارج النسبة. الجلسات المؤرشفة مستبعدة، وتبقى سجلات المنسحبين والمؤرشفين ضمن التاريخ. اختيار مادة يستبعد جلسات الحضور العام. التقرير الشهري يعرض الحضور خلال الشهر فقط.'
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
    title: reportNames[o.kind],
    passingScore: book?.policy.passingScore ?? 50,
    metadata,
    header: o.header,
    footer: o.footer,
    teacher: o.teacher,
    signature: o.signature,
    orientation: o.orientation,
    generatedAt,
    tables,
    metrics,
    notes,
  };
  return o.layout ? applyReportLayout(doc, o.layout) : doc;
}
