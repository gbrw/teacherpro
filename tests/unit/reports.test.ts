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
// Report rows are listed by student name; tests find a row by the fixture's student code.
const nameOf = (s: ReturnType<typeof setup>['s'], code: string) =>
  s.grades.roster.students.find(st => st.code === code)!.name;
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
          academic: {
            ...a,
            sections: a.sections.map(r => (r.classId === o.classId && r.id !== keep.id ? {...r, archived: true} : r)),
          },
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
    expect(d.tables[0].rows.find(r => r[0] === nameOf(s, 'ST-004'))?.at(-1)).toBe('غير مكتمل');
    expect(d.metrics.find(m => m.label === 'غير مكتمل')?.value).toBe(1);
    expect(d.metrics.find(m => m.label === 'نسبة النجاح')?.value).toBe(100);
    // The official sheet: no codes, enrollment states, follow-up columns or second round.
    expect(d.tables[0].columns).not.toContain('رمز الطالب');
    expect(d.tables[0].columns).not.toContain('حالة الالتحاق');
    expect(d.tables[0].columns.join()).not.toMatch(/الدور الثاني/);
    // Official order: the terms, the annual work, the final exam, the final grade, the result.
    const at = (c: string) => d.tables[0].columns.indexOf(c);
    expect(at('السعي السنوي')).toBeLessThan(at('الامتحان النهائي'));
    expect(at('الامتحان النهائي')).toBeLessThan(at('الدرجة النهائية'));
    expect(d.tables[0].columns.at(-1)).toBe('النتيجة');
  });
  it('keeps zero scores separate from missing cells and respects the book policy', () => {
    const {s, o} = setup();
    const e = s.grades.roster.enrollments[0];
    for (const c of s.grades.cells) if (c.enrollmentId === e.id) c.score = 0;
    const d = buildReport(s, o, stamp),
      row = d.tables[0].rows.find(r => r[0] === nameOf(s, 'ST-001'))!;
    expect(row.at(-2)).toBe(0);
    expect(row.at(-1)).toBe('راسب');
    expect(d.metrics.find(m => m.label === 'نسبة النجاح')?.value).toBeCloseTo(200 / 3);
  });
  it('filters sections without including other enrollments', () => {
    const {s, o} = setup();
    o.sectionId = s.grades.roster.academic.sections[1].id;
    const d = buildReport(s, o, stamp);
    expect(new Set(d.tables[0].rows.map(r => r[0]))).toEqual(new Set([nameOf(s, 'ST-002'), nameOf(s, 'ST-004')]));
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
    expect(d.tables[0].title).toBe('بيانات الطالب');
    expect(d.tables.find(t => t.title === 'نتائج المواد')!.rows[0].at(-2)).toBe(79);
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
    // Attendance lists the class, and keeps an archived student who has records in the period.
    const rows = buildReport(s, {...o, kind: 'attendance', bookId: null}, stamp).tables[0].rows;
    expect(rows.map(r => r[0])).toContain(s.grades.roster.students[0].name);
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
  it('keeps daily and monthly follow-up columns out of the official sheet', () => {
    const {s, o} = setup();
    for (let i = 0; i < 15; i++)
      s.grades.columns.push({...s.grades.columns[0], id: crypto.randomUUID(), name: `عمود ${i}`, sortOrder: i + 10});
    const d = buildReport(s, o, stamp);
    expect(d.tables.filter(t => t.title.startsWith('كشف درجات الصف'))).toHaveLength(1);
    expect(d.tables[0].columns.filter(c => c.startsWith('عمود'))).toHaveLength(0);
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
    // Numbers stay numbers in the workbook.
    let numeric = 0;
    wb.worksheets[0].eachRow(row => row.eachCell(c => void (typeof c.value === 'number' && numeric++)));
    expect(numeric).toBeGreaterThan(0);
  });
  it('results report shows the overall year result across all class subjects, with no second round', () => {
    const {s, o} = setup();
    const opts = {...o, kind: 'results' as const, bookId: null};
    const summary = (d: ReturnType<typeof buildReport>) => d.tables.find(t => t.title === 'الخلاصة')!.rows[0];
    let d = buildReport(s, opts, stamp);
    expect(d.tables[0].columns.at(-1)).toBe('النتيجة العامة');
    expect(summary(d).slice(1, 4)).toEqual([3, 0, 1]);
    const e = s.grades.roster.enrollments.find(e => e.classId === o.classId)!;
    for (const c of s.grades.cells) if (c.enrollmentId === e.id) c.score = 20;
    // Even with an old second-round allowance saved, a failed subject fails the year.
    s.grades.roster.academic.workspace.secondRoundMaxSubjects = 2;
    d = buildReport(s, opts, stamp);
    expect(d.tables[0].rows.find(r => r[0] === nameOf(s, 'ST-001'))?.at(-1)).toBe('راسب');
    expect(JSON.stringify(d)).not.toMatch(/دور ثان|الدور الثاني|مكمل/);
    const cls = s.grades.roster.academic.classes.find(c => c.id === o.classId)!;
    cls.subjectIds = [...cls.subjectIds, s.grades.roster.academic.subjects[1].id];
    d = buildReport(s, opts, stamp);
    expect(summary(d)[3]).toBe(4);
    expect(() => buildReport(s, {...opts, classId: null}, stamp)).toThrow('INVALID_REFERENCE');
  });
  it('an exempt subject reads «ناجح (معفو)» and its final grade is the annual work, as on the grade sheet', () => {
    const {s, o} = setup();
    s.grades.roster.academic.workspace.exemptionEnabled = true;
    const book = s.grades.books[0];
    const e = s.grades.roster.enrollments.find(x => x.classId === o.classId)!;
    for (const id of book.policy.annualIds) {
      const col = s.grades.columns.find(c => c.id === id)!;
      const cell = s.grades.cells.find(c => c.columnId === id && c.enrollmentId === e.id);
      if (cell) cell.score = col.maxScore;
      else s.grades.cells.push({enrollmentId: e.id, columnId: id, bookId: book.id, score: col.maxScore, version: 1});
    }
    const name = s.grades.roster.students.find(st => st.id === e.studentId)!.name;
    const t = buildReport(s, o, stamp).tables[0];
    const row = t.rows.find(r => r[0] === name)!;
    expect(row.at(-1)).toBe('ناجح (معفو)');
    expect(row[t.columns.indexOf('الدرجة النهائية')]).toBe(row[t.columns.indexOf('السعي السنوي')]);
  });
  it('optional absence limit flags students and counts them', () => {
    const {s, o} = setup();
    const opts = {...o, kind: 'attendance' as const, bookId: null};
    let d = buildReport(s, opts, stamp);
    expect(d.tables[0].columns.some(c => c.startsWith('تجاوز حد الغياب'))).toBe(false);
    d = buildReport(s, {...opts, absenceLimit: 1}, stamp);
    expect(d.tables[0].columns.at(-1)).toBe('تجاوز حد الغياب 1%');
    expect(d.tables[0].rows.every(r => r.at(-1) === 'نعم' || r.at(-1) === 'لا')).toBe(true);
    expect(() => buildReport(s, {...opts, absenceLimit: 0}, stamp)).toThrow('INVALID_INPUT');
  });
});
describe('weekly attendance register', () => {
  it('a one-week period lists every working day by name, marks present with ✓ and is titled as the weekly register', () => {
    const {s, o} = setup();
    const d = buildReport(
      s,
      {...o, kind: 'attendance', bookId: null, studentId: null, from: '2026-10-04', to: '2026-10-10'},
      stamp
    );
    expect(d.title).toBe('سجل الحضور الأسبوعي');
    const sheet = d.tables.find(t => t.title.startsWith('سجل الحضور الأسبوعي'))!;
    // Sunday to Thursday by default, recorded or not.
    expect(sheet.columns.slice(1, 6)).toEqual([
      'الأحد 4/10',
      'الاثنين 5/10',
      'الثلاثاء 6/10',
      'الأربعاء 7/10',
      'الخميس 8/10',
    ]);
    expect(sheet.rows.flat()).toContain('✓');
    // The school's own working days are followed.
    const sixDays = buildReport(
      s,
      {
        ...o,
        kind: 'attendance',
        bookId: null,
        studentId: null,
        from: '2026-10-04',
        to: '2026-10-10',
        weekdays: [0, 1, 2, 3, 4, 6],
      },
      stamp
    ).tables.find(t => t.title.startsWith('سجل الحضور الأسبوعي'))!;
    expect(sixDays.columns).toContain('السبت 10/10');
  });
  it('longer periods keep the monthly register', () => {
    const {s, o} = setup();
    const d = buildReport(s, {...o, kind: 'monthly', bookId: null, from: '2026-10-01', to: '2026-10-31'}, stamp);
    expect(d.title).toBe('التقرير الشهري');
    expect(d.tables.some(t => t.title.startsWith('سجل الحضور الأسبوعي'))).toBe(false);
  });
});
