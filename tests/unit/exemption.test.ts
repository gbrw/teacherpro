import {describe, expect, it} from 'vitest';
import {
  calculateSubjectResult,
  exemptionFor,
  studentOverall,
  type GradeColumn,
  type GradingPolicy,
} from '@/domain/grades';
import {createDemoGrades} from '@/demo/grade-fixtures';

const col = (id: string, kind: GradeColumn['kind']): GradeColumn => ({
  id,
  bookId: 'b',
  name: kind,
  kind,
  maxScore: 100,
  enabled: true,
  archived: false,
  sortOrder: 0,
  version: 1,
});
const ids = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
];
const columns = [
  col(ids[0], 'first_term'),
  col(ids[1], 'mid_year'),
  col(ids[2], 'second_term'),
  col(ids[3], 'final_exam'),
];
const policy: GradingPolicy = {
  annualIds: ids.slice(0, 3),
  annualWeights: [1, 1, 1],
  examId: ids[3],
  annualWeight: 1,
  examWeight: 1,
  missing: 'incomplete',
  rounding: 'half_up',
  decimals: 2,
  passingScore: 50,
  passBasis: 'rounded',
};
const scores = (t1: number, mid: number, t2: number, fin: number | null) => ({
  [ids[0]]: t1,
  [ids[1]]: mid,
  [ids[2]]: t2,
  [ids[3]]: fin,
});
describe('exemption (الإعفاء)', () => {
  it('annual work = (first term + mid-year + second term) ÷ 3 and final = (annual + final exam) ÷ 2', () => {
    const r = calculateSubjectResult(policy, columns, scores(80, 70, 90, 60));
    expect(r.annualAverage).toBe(80);
    expect(r.finalGrade).toBe(70);
    expect(r.exempt).toBeUndefined();
  });
  it('a subject with annual work of 90 or more is exempt when exemption is on: its final grade is the annual work', () => {
    const r = calculateSubjectResult(policy, columns, scores(92, 90, 91, null), 'auto');
    expect(r.exempt).toBe(true);
    expect(r.finalGrade).toBe(91);
    expect(r.effectivePassed).toBe(true);
    // 89.67 is not enough.
    expect(calculateSubjectResult(policy, columns, scores(90, 89, 90, 80), 'auto').exempt).toBeUndefined();
    // Without the setting nothing changes.
    expect(calculateSubjectResult(policy, columns, scores(92, 90, 91, null)).finalGrade).toBeNull();
  });
  it('there is no general exemption: an average of 86 exempts nothing', () => {
    const s = createDemoGrades();
    s.roster.academic.workspace.exemptionEnabled = true;
    const e = s.roster.enrollments[0];
    const cls = s.roster.academic.classes.find(c => c.id === e.classId)!;
    const book = s.books.find(b => b.classId === e.classId && cls.subjectIds.includes(b.subjectId))!;
    cls.subjectIds = [book.subjectId];
    const terms = s.columns.filter(c => c.bookId === book.id && book.policy.annualIds.includes(c.id));
    for (const c of terms) {
      const cell = s.cells.find(x => x.enrollmentId === e.id && x.columnId === c.id);
      if (cell) cell.score = (86 / 100) * c.maxScore;
      else
        s.cells.push({bookId: book.id, columnId: c.id, enrollmentId: e.id, score: (86 / 100) * c.maxScore, version: 1});
    }
    expect(studentOverall(s, e).subjects.some(x => x.result?.exempt)).toBe(false);
  });
  it('primary and final classes (الثالث، السادس) have no exemption', () => {
    expect(exemptionFor({exemptionEnabled: true}, 'الأول المتوسط')).toBe('auto');
    expect(exemptionFor({exemptionEnabled: true}, 'السادس الابتدائي')).toBe(false);
    expect(exemptionFor({exemptionEnabled: false}, 'الأول المتوسط')).toBe(false);
    // The final classes have ministerial exams.
    expect(exemptionFor({exemptionEnabled: true}, 'الثالث المتوسط')).toBe(false);
    expect(exemptionFor({exemptionEnabled: true}, 'السادس العلمي')).toBe(false);
    expect(exemptionFor({exemptionEnabled: true}, 'الخامس الأدبي')).toBe('auto');
  });
});
