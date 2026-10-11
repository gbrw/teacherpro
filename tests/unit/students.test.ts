import {describe, it, expect} from 'vitest';
import {studentCommandSchema, requireStudentAction, nextStudentCode, nextStudentCodes} from '@/domain/students';
import {createDemoStudents} from '@/demo/student-fixtures';
import {applyDemoStudents} from '@/demo/student-reducer';
import {studentCounts} from '@/domain/student-counts';
const fields = {code: 'NEW-1', name: 'طالب جديد', phone: '', notes: ''};
const command = (s: ReturnType<typeof createDemoStudents>, extra: Record<string, unknown>) =>
  studentCommandSchema.parse({
    operationId: crypto.randomUUID(),
    workspaceId: s.academic.workspace.id,
    workspaceVersion: s.academic.workspace.version,
    ...extra,
  });
const placement = (s: ReturnType<typeof createDemoStudents>) => ({
  yearId: s.academic.years[0].id,
  classId: s.academic.classes[0].id,
  sectionId: s.academic.sections[0].id,
});
describe('students and enrollment rules', () => {
  it('creates a separate enrollment and preserves initial data', () => {
    const s = createDemoStudents();
    const next = applyDemoStudents(s, command(s, {action: 'student.create', ...fields, ...placement(s)}));
    expect(next.students).toHaveLength(9);
    expect(next.enrollments).toHaveLength(10);
    expect(s.students).toHaveLength(8);
  });
  it('rejects client actor and formula codes', () => {
    const s = createDemoStudents();
    expect(() =>
      command(s, {action: 'student.create', ...fields, ...placement(s), actorId: crypto.randomUUID()})
    ).toThrow();
    expect(() => command(s, {action: 'student.create', ...fields, code: '=SUM(A1)', ...placement(s)})).toThrow();
  });
  it('checks class/year/section membership together', () => {
    const s = createDemoStudents();
    expect(() =>
      requireStudentAction(
        s,
        command(s, {action: 'student.create', ...fields, ...placement(s), sectionId: s.academic.sections[2].id})
      )
    ).toThrow('INVALID_PLACEMENT');
  });
  it('blocks expired writes and stale snapshots', () => {
    const s = createDemoStudents();
    const c = command(s, {action: 'student.create', ...fields, ...placement(s)});
    s.academic.workspace.version++;
    expect(() => requireStudentAction(s, c)).toThrow('VERSION_CONFLICT');
    s.academic.workspace.version--;
    s.academic.workspace.subscriptionStatus = 'expired';
    expect(() => requireStudentAction(s, c)).toThrow('SUBSCRIPTION_READ_ONLY');
  });
  it('blocks global identity changes if any historical year is closed', () => {
    const s = createDemoStudents();
    expect(() =>
      requireStudentAction(
        s,
        command(s, {action: 'student.update', targetId: s.students[0].id, baseVersion: 1, ...fields})
      )
    ).toThrow('YEAR_CLOSED');
  });
  it('allows current-year enrollment changes when earlier year is closed', () => {
    const s = createDemoStudents();
    const e = s.enrollments[0];
    const c = command(s, {
      action: 'enrollment.update',
      targetId: e.id,
      baseVersion: 1,
      classId: e.classId,
      sectionId: e.sectionId,
      status: 'withdrawn',
      reason: 'انتقال الطالب',
    });
    expect(() => requireStudentAction(s, c)).not.toThrow();
    const result = applyDemoStudents(s, c);
    expect(result.enrollments[0].status).toBe('withdrawn');
    expect(result.enrollments[8]).toEqual(s.enrollments[8]);
  });
  it('archives without deleting enrollment records and restores', () => {
    let s = createDemoStudents();
    const st = s.students[1];
    s = applyDemoStudents(
      s,
      command(s, {action: 'student.archive', targetId: st.id, baseVersion: 1, reason: 'انتقال الطالب'})
    );
    expect(s.enrollments).toHaveLength(9);
    expect(() =>
      requireStudentAction(
        s,
        command(s, {
          action: 'enrollment.update',
          targetId: s.enrollments[1].id,
          baseVersion: 1,
          classId: s.enrollments[1].classId,
          sectionId: s.enrollments[1].sectionId,
          status: 'active',
          reason: 'عودة الطالب',
        })
      )
    ).toThrow('ENTITY_ARCHIVED');
    s = applyDemoStudents(s, command(s, {action: 'student.restore', targetId: st.id, baseVersion: 2}));
    expect(s.students[1].archived).toBe(false);
  });
  it('reserves archived codes and rejects duplicate enrollment', () => {
    const s = createDemoStudents();
    s.students[1].archived = true;
    expect(() =>
      requireStudentAction(
        s,
        command(s, {action: 'student.create', ...fields, code: s.students[1].code.toLowerCase(), ...placement(s)})
      )
    ).toThrow('DUPLICATE_CODE');
    expect(() =>
      requireStudentAction(s, command(s, {action: 'enrollment.create', studentId: s.students[0].id, ...placement(s)}))
    ).toThrow('DUPLICATE_ENROLLMENT');
  });
  it('skip import leaves existing identities untouched', () => {
    const s = createDemoStudents();
    const next = applyDemoStudents(
      s,
      command(s, {
        action: 'students.import',
        ...placement(s),
        policy: 'skip',
        rows: [{...fields, code: s.students[0].code}, fields],
      })
    );
    expect(next.students[0]).toEqual(s.students[0]);
    expect(next.students).toHaveLength(9);
  });
  it('checks quota after skipping existing rows and counts restores', () => {
    const s = createDemoStudents();
    s.maxStudents = 8;
    expect(() =>
      requireStudentAction(
        s,
        command(s, {
          action: 'students.import',
          ...placement(s),
          policy: 'skip',
          rows: [{...fields, code: s.students[0].code}],
        })
      )
    ).not.toThrow();
    expect(() => requireStudentAction(s, command(s, {action: 'student.create', ...fields, ...placement(s)}))).toThrow(
      'ENTITLEMENT_LIMIT'
    );
  });
  it('counts only active enrollments of live students', () => {
    const s = createDemoStudents();
    s.enrollments[1].status = 'withdrawn';
    s.students[2].archived = true;
    const count = studentCounts(s);
    expect(count[s.academic.classes[0].id]).toBe(2);
    expect(count[s.academic.classes[2].id]).toBe(1);
  });
  it('accepts Arabic letters and Arabic-Indic digits in student codes but not formulas', () => {
    const s = createDemoStudents();
    expect(command(s, {action: 'student.create', ...fields, code: 'ط-٠١٢', ...placement(s)}).action).toBe(
      'student.create'
    );
    for (const code of ['=1+1', '-٥', '@a'])
      expect(() => command(s, {action: 'student.create', ...fields, code, ...placement(s)})).toThrow();
  });
  it('suggests the next student code keeping prefix and padding', () => {
    expect(nextStudentCode(['ST-001', 'ST-008', 'ST-003'])).toBe('ST-009');
    expect(nextStudentCode(['9', '10'])).toBe('11');
    expect(nextStudentCode([])).toBe('1');
    expect(nextStudentCode(['ABC'])).toBe('1');
    expect(nextStudentCode(['ABC', '1'])).toBe('2');
    expect(nextStudentCodes(['7'], 3)).toEqual(['8', '9', '10']);
  });
});
