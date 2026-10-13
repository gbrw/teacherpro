import {describe, it, expect} from 'vitest';
import {applyDated, datedAverage, datedSaveSchema, isDatedColumn} from '@/domain/dated';
import {calculateSubjectResult, gradeScale, tenPointClass, type GradeColumn, type GradingPolicy} from '@/domain/grades';
const col = (id: string, kind: GradeColumn['kind'], maxScore = 10): GradeColumn =>
  ({
    id,
    bookId: 'b',
    name: id,
    kind,
    maxScore,
    enabled: true,
    archived: false,
    sortOrder: 0,
    version: 1,
  }) as GradeColumn;
describe('primary one to three are marked out of 10', () => {
  it('recognises the classes by name', () => {
    expect(tenPointClass('الأول الابتدائي')).toBe(true);
    expect(tenPointClass('الثالث الابتدائي')).toBe(true);
    expect(tenPointClass('الرابع الابتدائي')).toBe(false);
    expect(tenPointClass('الأول المتوسط')).toBe(false);
    expect(gradeScale('الثاني الابتدائي')).toBe(10);
    expect(gradeScale('السادس الإعدادي')).toBe(100);
  });
  it('shows annual work and the final grade out of 10, with the usual pass mark', () => {
    const [t1, t2, t3, ex] = [
      '11111111-1111-4111-8111-000000000001',
      '11111111-1111-4111-8111-000000000002',
      '11111111-1111-4111-8111-000000000003',
      '11111111-1111-4111-8111-000000000004',
    ];
    const columns = [col(t1, 'first_term'), col(t2, 'mid_year'), col(t3, 'second_term'), col(ex, 'final_exam')];
    const policy: GradingPolicy = {
      annualIds: [t1, t2, t3],
      annualWeights: [1, 1, 1],
      examId: ex,
      annualWeight: 1,
      examWeight: 1,
      missing: 'incomplete',
      rounding: 'half_up',
      decimals: 2,
      passingScore: 50,
      passBasis: 'rounded',
    } as GradingPolicy;
    const r = calculateSubjectResult(policy, columns, {[t1]: 8, [t2]: 7, [t3]: 9, [ex]: 6}, false, 10);
    expect(r.annualAverage).toBe(8);
    expect(r.finalGrade).toBe(7);
    expect(r.passed).toBe(true);
    const low = calculateSubjectResult(policy, columns, {[t1]: 4, [t2]: 4, [t3]: 4, [ex]: 4}, false, 10);
    expect(low.finalGrade).toBe(4);
    expect(low.passed).toBe(false);
  });
});
describe('dated follow-up grades', () => {
  it('only follow-up columns are dated, and saving or clearing a day updates the list', () => {
    expect(isDatedColumn(col('h', 'homework'))).toBe(true);
    expect(isDatedColumn(col('m', 'monthly'))).toBe(true);
    expect(isDatedColumn(col('f', 'first_term'))).toBe(false);
    let list = applyDated([], [{enrollmentId: 'e', columnId: 'h', day: '2026-10-04', score: 8}]);
    list = applyDated(list, [{enrollmentId: 'e', columnId: 'h', day: '2026-10-05', score: 6}]);
    expect(datedAverage(list, 'e', col('h', 'homework'))).toBe(7);
    expect(datedAverage(list, 'e', col('h', 'homework'), new Set(['2026-10-05']))).toBe(6);
    list = applyDated(list, [{enrollmentId: 'e', columnId: 'h', day: '2026-10-05', score: null}]);
    expect(list).toHaveLength(1);
  });
  it('validates what is sent', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const ok = {workspaceId: id, bookId: id, cells: [{enrollmentId: id, columnId: id, day: '2026-10-04', score: 9.5}]};
    expect(datedSaveSchema.safeParse(ok).success).toBe(true);
    expect(datedSaveSchema.safeParse({...ok, cells: []}).success).toBe(false);
    expect(datedSaveSchema.safeParse({...ok, cells: [{...ok.cells[0], day: '4/10/2026'}]}).success).toBe(false);
  });
});
