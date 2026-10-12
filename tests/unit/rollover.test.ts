import {describe, expect, it} from 'vitest';
import {applyDemoRollover, nextGradeNames, nextYearName, rolloverPlan, rolloverStudents} from '@/domain/rollover';
import {createDemoPromotion} from '@/demo/promotion-fixtures';
describe('one-button new year', () => {
  it('knows the next class in the Iraqi ladder', () => {
    expect(nextGradeNames('الأول الابتدائي')).toEqual(['الثاني الابتدائي']);
    expect(nextGradeNames('السادس الابتدائي')).toEqual(['الأول المتوسط']);
    expect(nextGradeNames('الثالث المتوسط')).toEqual(['الرابع العلمي', 'الرابع الأدبي']);
    expect(nextGradeNames('الخامس الأدبي')).toEqual(['السادس الأدبي']);
    expect(nextGradeNames('السادس العلمي')).toEqual([]);
    expect(nextGradeNames('الأول المهني · الكهرباء')).toEqual(['الثاني المهني · الكهرباء']);
    expect(nextGradeNames('الثالث المهني · الكهرباء')).toEqual([]);
    expect(nextGradeNames('الأول')).toEqual(['الثاني']);
    expect(nextGradeNames('صف التقوية')).toEqual([]);
  });
  it('names the next year from the current one', () => {
    expect(nextYearName('2026–2027', '2026-09-01', '2027-06-30')).toBe('2027–2028');
    expect(nextYearName('السنة الحالية', '2026-09-01', '2027-06-30')).toBe('2027–2028');
  });
  it('plans every active student and applies the rollover to demo data', () => {
    const s = createDemoPromotion(false).grades;
    const plan = rolloverPlan(s)!;
    const students = rolloverStudents(plan, {});
    const year = plan.year;
    const active = s.roster.enrollments.filter(
      e => e.yearId === year.id && e.status === 'active' && !s.roster.students.find(x => x.id === e.studentId)?.archived
    );
    expect(students).toHaveLength(active.length);
    const {state, result} = applyDemoRollover(s, {
      workspaceId: s.roster.academic.workspace.id,
      workspaceVersion: s.roster.academic.workspace.version,
      operationId: crypto.randomUUID(),
      sourceYearId: year.id,
      name: plan.next.name,
      startsOn: plan.next.startsOn,
      endsOn: plan.next.endsOn,
      confirmed: true,
      students,
    });
    expect(result.promoted + result.repeated + result.left).toBe(active.length);
    const closed = state.roster.academic.years.find(y => y.id === year.id)!;
    expect([closed.status, closed.isCurrent]).toEqual(['closed', false]);
    expect(state.roster.academic.years.find(y => y.id === result.yearId)?.isCurrent).toBe(true);
    expect(state.roster.enrollments.filter(e => e.yearId === result.yearId)).toHaveLength(
      result.promoted + result.repeated
    );
  });
});
