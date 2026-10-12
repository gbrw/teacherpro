import {describe, it, expect} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {buildReport, reportKinds, type ReportOptions} from '@/domain/reports';
import {reportCsv, reportSafeCell, reportXlsx} from '@/lib/report-files';
const stamp = '2026-10-09T12:00:00.000Z';
function setup() {
  const s = createDemoReports(),
    a = s.grades.roster.academic;
  const o: ReportOptions = {
    kind: 'grades',
    yearId: a.years[0].id,
    classId: a.classes[0].id,
    sectionId: null,
    bookId: s.grades.books[0].id,
    studentId: s.grades.roster.students[0].id,
    from: a.years[0].startsOn,
    to: a.years[0].endsOn,
    includeInactive: false,
    header: '',
    footer: '',
    teacher: 'معلم تجريبي',
    signature: 'مدير المدرسة',
    orientation: 'landscape',
  };
  return {s, o};
}
describe('reports from saved scoped data', () => {
  it('shows the section only when the class has more than one', () => {
    const {s, o} = setup();
    const a = s.grades.roster.academic;
    const several = a.sections.filter(r => r.classId === o.classId && !r.archived).length > 1;
    expect(buildReport(s, o, stamp).tables[0].columns.includes('الشعبة')).toBe(several);
    // Archive every section but one: the column and the heading word disappear.
    const keep = a.sections.find(r => r.classId === o.classId)!;
    const single = {
      ...s,
      grades: {
        ...s.grades,
        roster: {
          ...s.grades.roster,
          academic: {...a, sections: a.sections.map(r => (r.classId === o.classId && r.id !== keep.id ? {...r, archived: true} : r))},
        },
      },
    };
    const d = buildReport(single, o, stamp);
    expect(d.tables[0].columns).not.toContain('الشعبة');
    expect(d.tables[0].rows[0]).toHaveLength(d.tables[0].columns.length);
    expect(d.metadata.map(([label]) => label)).not.toContain('الشعبة');
  });
  it('separates incomplete results and uses only completed results in pass rates', () => {
    const {s, o} = setup();
    const d = buildReport(s, o, stamp);
    expect(d.tables[0].rows).toHaveLength(4);
    expect(d.tables[0].rows.find(r => r[0] === 'ST-004')?.at(-1)).toBe('غير مكتمل');
    expect(d.metrics.find(m => m.label === 'غير مكتمل')?.value).toBe(1);
    expect(d.metrics.find(m => m.label === 'نسبة النجاح')?.value).toBe(100);
    expect(d.metrics.find(m => m.label === 'متوسط النهائي')?.value).toBe(70.5);
  });
  it('keeps zero scores separate from missing cells and respects the book policy', () => {
    const {s, o} = setup();
    const e = s.grades.roster.enrollments[0];
    for (const c of s.grades.cells) if (c.enrollmentId === e.id) c.score = 0;
    const d = buildReport(s, o, stamp),
      row = d.tables[0].rows.find(r => r[0] === 'ST-001')!;
    expect(row.at(-2)).toBe(0);
    expect(row.at(-1)).toBe('راسب');
    expect(d.metrics.find(m => m.label === 'نسبة النجاح')?.value).toBeCloseTo(200 / 3);
  });
  it('filters sections without including other enrollments', () => {
    const {s, o} = setup();
    o.sectionId = s.grades.roster.academic.sections[1].id;
    const d = buildReport(s, o, stamp);
    expect(d.tables[0].rows.map(r => r[0])).toEqual(['ST-002', 'ST-004']);
  });
  it('validates foreign class, section, student, book and date scopes', () => {
    const {s, o} = setup();
    expect(() => buildReport(s, {...o, yearId: crypto.randomUUID()}, stamp)).toThrow('NOT_FOUND');
    expect(() => buildReport(s, {...o, classId: s.grades.roster.academic.classes[2].id}, stamp)).toThrow(
      'INVALID_PLACEMENT'
    );
    expect(() => buildReport(s, {...o, sectionId: s.grades.roster.academic.sections[2].id}, stamp)).toThrow(
      'INVALID_PLACEMENT'
    );
    expect(() => buildReport(s, {...o, bookId: s.grades.books[1].id}, stamp)).toThrow('INVALID_REFERENCE');
    expect(() => buildReport(s, {...o, kind: 'student', studentId: crypto.randomUUID()}, stamp)).toThrow('NOT_FOUND');
    expect(() => buildReport(s, {...o, from: '2025-01-01'}, stamp)).toThrow('DATE_OUTSIDE_YEAR');
  });
  it('includes closed-year history with its own saved result', () => {
    const {s, o} = setup(),
      a = s.grades.roster.academic,
      y = a.years[1];
    const d = buildReport(
      s,
      {...o, kind: 'student', yearId: y.id, classId: a.classes[2].id, bookId: null, from: y.startsOn, to: y.endsOn},
      stamp
    );
    expect(d.tables[0].rows[0].at(-3)).toBe(79);
    expect(d.metrics.find(m => m.label === 'متأخر')?.value).toBe(1);
  });
  it('attendance ignores archived sessions, retains unmarked and excludes excused from denominator', () => {
    const {s, o} = setup();
    o.kind = 'attendance';
    o.bookId = null;
    let d = buildReport(s, o, stamp);
    expect(d.metrics.find(m => m.label === 'نسبة الحضور')?.value).toBeCloseTo(200 / 3);
    expect(d.metrics.find(m => m.label === 'غير مسجل')?.value).toBe(1);
    s.attendance.sessions[0].archived = true;
    d = buildReport(s, o, stamp);
    expect(d.metrics.find(m => m.label === 'نسبة الحضور')?.value).toBe(100);
    s.attendance.records.filter(r => r.sessionId === s.attendance.sessions[1].id).forEach(r => (r.status = 'excused'));
    expect(buildReport(s, o, stamp).metrics.find(m => m.label === 'نسبة الحضور')?.value).toBeNull();
  });
  it('monthly periods are inclusive and must stay within one month', () => {
    const {s, o} = setup();
    expect(() => buildReport(s, {...o, kind: 'monthly', bookId: null}, stamp)).toThrow('INVALID_PERIOD');
    const d = buildReport(s, {...o, kind: 'monthly', bookId: null, from: '2026-10-08', to: '2026-10-08'}, stamp);
    expect(d.metrics.find(m => m.label === 'نسبة الحضور')?.value).toBe(50);
  });
  it('does not fabricate zero statistics for an empty class or subject attendance', () => {
    const {s, o} = setup();
    const d = buildReport(s, {...o, kind: 'attendance'}, stamp);
    expect(d.metrics.find(m => m.label === 'نسبة الحضور')?.value).toBeNull();
    expect(d.tables[0].rows).toEqual([]);
  });
  it('inactive students are excluded from grades by default but remain in frozen attendance history', () => {
    const {s, o} = setup();
    s.grades.roster.students[0].archived = true;
    expect(buildReport(s, o, stamp).tables[0].rows).toHaveLength(3);
    expect(buildReport(s, {...o, includeInactive: true}, stamp).tables[0].rows).toHaveLength(4);
    expect(buildReport(s, {...o, kind: 'attendance', bookId: null}, stamp).tables[0].rows).toHaveLength(2);
  });
  it('renders all eight report types and keeps year summaries per subject', () => {
    const {s, o} = setup();
    for (const kind of reportKinds) {
      const d = buildReport(
        s,
        {
          ...o,
          kind,
          bookId: ['student', 'attendance', 'monthly', 'year'].includes(kind) ? null : o.bookId,
          from: '2026-10-01',
          to: '2026-10-31',
        },
        stamp
      );
      expect(d.tables.length).toBeGreaterThan(0);
    }
    const d = buildReport(s, {...o, kind: 'year', bookId: null, classId: null}, stamp);
    expect(d.tables[0].rows).toHaveLength(1);
  });
  it('splits large grade sheets into printable groups without omitting columns', () => {
    const {s, o} = setup();
    for (let i = 0; i < 15; i++)
      s.grades.columns.push({...s.grades.columns[0], id: crypto.randomUUID(), name: `عمود ${i}`, sortOrder: i + 10});
    const d = buildReport(s, o, stamp);
    expect(d.tables.filter(t => t.title.startsWith('كشف درجات الصف'))).toHaveLength(4);
    expect(
      d.tables
        .slice(0, 4)
        .flatMap(t => t.columns)
        .filter(c => c.startsWith('عمود'))
    ).toHaveLength(15);
  });
  it('prevents CSV and XLSX formula injection in metadata and cells while retaining numeric values', async () => {
    for (const value of ['=1+1', ' +SUM(A1)', '\u200f@cmd', '\t-4'])
      expect(String(reportSafeCell(value))).toMatch(/^'/);
    expect(reportSafeCell(0)).toBe(0);
    const {s, o} = setup();
    const doc = buildReport(s, {...o, header: '=HYPERLINK("evil")'}, stamp);
    expect(reportCsv(doc)).toContain('"\'=HYPERLINK(""evil"")"');
    const Excel = await import('exceljs'),
      wb = new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await reportXlsx(doc)) as never);
    expect(wb.worksheets[0].getCell('A2').value).toBe('\'=HYPERLINK("evil")');
    expect(wb.worksheets[0].views[0].rightToLeft).toBe(true);
    expect(wb.worksheets[0].pageSetup.orientation).toBe('landscape');
    // The official form has no details block, so the table starts right under the heading.
    expect(wb.worksheets[0].getCell('E5').value).toBe(80);
  });
  it('results report shows the overall year result across all class subjects with second round', () => {
    const {s, o} = setup();
    const opts = {...o, kind: 'results' as const, bookId: null};
    let d = buildReport(s, opts, stamp);
    expect(d.tables[0].columns.at(-1)).toBe('النتيجة العامة');
    expect(d.metrics.find(m => m.label === 'ناجح')?.value).toBe(3);
    expect(d.metrics.find(m => m.label === 'غير مكتمل')?.value).toBe(1);
    const e = s.grades.roster.enrollments.find(e => e.classId === o.classId)!;
    for (const c of s.grades.cells) if (c.enrollmentId === e.id) c.score = 20;
    d = buildReport(s, opts, stamp);
    expect(d.tables[0].rows.find(r => r[0] === 'ST-001')?.at(-1)).toBe('مكمل (دور ثانٍ)');
    s.grades.roster.academic.workspace.secondRoundMaxSubjects = 0;
    d = buildReport(s, opts, stamp);
    expect(d.tables[0].rows.find(r => r[0] === 'ST-001')?.at(-1)).toBe('راسب');
    const cls = s.grades.roster.academic.classes.find(c => c.id === o.classId)!;
    cls.subjectIds = [...cls.subjectIds, s.grades.roster.academic.subjects[1].id];
    d = buildReport(s, opts, stamp);
    expect(d.metrics.find(m => m.label === 'غير مكتمل')?.value).toBe(4);
    expect(() => buildReport(s, {...opts, classId: null}, stamp)).toThrow('INVALID_REFERENCE');
  });
  it('optional absence limit flags students and counts them', () => {
    const {s, o} = setup();
    const opts = {...o, kind: 'attendance' as const, bookId: null};
    let d = buildReport(s, opts, stamp);
    expect(d.tables[0].columns.some(c => c.startsWith('تجاوز حد الغياب'))).toBe(false);
    d = buildReport(s, {...opts, absenceLimit: 1}, stamp);
    expect(d.tables[0].columns.at(-1)).toBe('تجاوز حد الغياب 1%');
    expect(d.metrics.find(m => m.label === 'تجاوزوا حد الغياب')?.value).toBe(
      d.tables[0].rows.filter(r => r.at(-1) === 'نعم').length
    );
    expect(() => buildReport(s, {...opts, absenceLimit: 0}, stamp)).toThrow('INVALID_INPUT');
  });
});
