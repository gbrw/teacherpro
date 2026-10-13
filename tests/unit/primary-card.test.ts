import {describe, it, expect} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {buildReport, type ReportOptions} from '@/domain/reports';
import {buildStats} from '@/domain/stats';
import {primaryCardColumns, primaryMonths, type GradeColumn} from '@/domain/grades';
const stamp = '2026-10-09T12:00:00.000Z';
// The demo's first class becomes «الأول الابتدائي» with the grade card months.
function setup() {
  const s = createDemoReports(),
    a = s.grades.roster.academic;
  const cls = a.classes[0];
  cls.name = 'الأول الابتدائي';
  const book = s.grades.books.find(b => b.classId === cls.id)!;
  primaryMonths.forEach((name, i) =>
    s.grades.columns.push({
      id: `70000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      bookId: book.id,
      name,
      kind: 'monthly',
      maxScore: 10,
      enabled: true,
      archived: false,
      sortOrder: 20 + i,
      version: 1,
    } as GradeColumn)
  );
  const e = s.grades.roster.enrollments.find(x => x.classId === cls.id)!;
  s.grades.cells.push({
    enrollmentId: e.id,
    columnId: '70000000-0000-4000-8000-000000000001',
    bookId: book.id,
    score: 9,
    version: 1,
  });
  const o: ReportOptions = {
    kind: 'student',
    yearId: a.years[0].id,
    classId: cls.id,
    sectionId: null,
    bookId: null,
    studentId: e.studentId,
    from: a.years[0].startsOn,
    to: a.years[0].endsOn,
    includeInactive: false,
    header: '',
    footer: '',
    teacher: '',
    signature: '',
    orientation: 'portrait',
  };
  return {s, o, book, e};
}
describe('primary one to three: the grade card', () => {
  it('orders the card: four months, mid-year, four months, the final exam', () => {
    const {s, book} = setup();
    const names = primaryCardColumns(s.grades.columns.filter(c => c.bookId === book.id)).map(c =>
      c.kind === 'monthly' ? c.name : c.kind
    );
    expect(names).toEqual([...primaryMonths.slice(0, 4), 'mid_year', ...primaryMonths.slice(4), 'final_exam']);
  });
  it('a student report is the grade card: subjects as rows, a total row and a result row, no attendance', () => {
    const {s, o} = setup();
    const d = buildReport(s, o, stamp);
    expect(d.tables).toHaveLength(1);
    const t = d.tables[0];
    expect(t.title).toMatch(/^كارت درجات/);
    expect(t.columns[0]).toBe('الدروس');
    expect(t.columns.slice(1, 6)).toEqual([...primaryMonths.slice(0, 4), 'نصف السنة']);
    expect(t.columns.at(-2)).toBe('الامتحان النهائي');
    expect(t.columns.at(-1)).toBe('الملاحظات');
    expect(t.rows.at(-2)?.[0]).toBe('المجموع');
    expect(t.rows.at(-1)?.[0]).toBe('النتيجة');
    expect(t.rows[0][1]).toBe(9);
  });
  it('without a chosen student, every student of the class gets a card on its own page', () => {
    const {s, o} = setup();
    const d = buildReport(s, {...o, studentId: null}, stamp);
    expect(d.tables.length).toBeGreaterThan(1);
    expect(d.tables[0].breakBefore).toBe(false);
    expect(d.tables.slice(1).every(t => t.breakBefore)).toBe(true);
  });
  it('the class sheet shows the card columns and no result yet', () => {
    const {s, o, book} = setup();
    const t = buildReport(s, {...o, kind: 'grades', studentId: null, bookId: book.id}, stamp).tables[0];
    expect(t.columns).toContain('نصف السنة');
    expect(t.columns).not.toContain('النتيجة');
  });
});
describe('statistics', () => {
  it('counts students, pass rates by class and subject, and attendance by month', () => {
    const s = createDemoReports();
    const a = s.grades.roster.academic;
    const st = buildStats(s, a.years[0].id, null);
    expect(st.students).toBeGreaterThan(0);
    expect(st.classes.length).toBeGreaterThan(0);
    expect(st.subjects[0].passed + st.subjects[0].failed + st.subjects[0].incomplete).toBe(st.subjects[0].students);
    expect(st.months.every(m => m.rate === null || (m.rate >= 0 && m.rate <= 100))).toBe(true);
  });
});
