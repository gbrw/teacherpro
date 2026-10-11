import {describe, it, expect} from 'vitest';
import {
  gradeCommandSchema,
  calculateGrade,
  calculateSubjectResult,
  overallStatus,
  studentOverall,
  gradingPolicySchema,
  requireGradeAction,
  parseScore,
  pasteScores,
} from '@/domain/grades';
import {createDemoGrades} from '@/demo/grade-fixtures';
import {applyDemoGrades} from '@/demo/grade-reducer';
const command = (s: ReturnType<typeof createDemoGrades>, extra: Record<string, unknown>) =>
  gradeCommandSchema.parse({
    operationId: crypto.randomUUID(),
    workspaceId: s.roster.academic.workspace.id,
    workspaceVersion: s.roster.academic.workspace.version,
    ...extra,
  });
const setup = () => {
  const s = createDemoGrades();
  return {s, p: s.books[0].policy, cols: s.columns.filter(c => c.bookId === s.books[0].id)};
};
describe('grading policies and exact calculations', () => {
  it('implements the default formulas', () => {
    const {p, cols} = setup();
    const values = Object.fromEntries(cols.map((c, i) => [c.id, [80, 70, 90, 85][i]]));
    expect(calculateGrade(p, cols, values)).toEqual({annualAverage: 80, finalGrade: 82.5, passed: true});
  });
  it('keeps empty different from zero', () => {
    const {p, cols} = setup();
    const values = Object.fromEntries(cols.map(c => [c.id, 0]));
    expect(calculateGrade(p, cols, values).finalGrade).toBe(0);
    values[cols[3].id] = null as unknown as number;
    expect(calculateGrade(p, cols, values).finalGrade).toBeNull();
    expect(calculateGrade({...p, missing: 'zero'}, cols, values).finalGrade).toBe(0);
  });
  it('handles missing-ignore and empty denominators', () => {
    const {p, cols} = setup();
    expect(calculateGrade({...p, missing: 'ignore'}, cols, {[cols[0].id]: 60})).toEqual({
      annualAverage: 60,
      finalGrade: 60,
      passed: true,
    });
    expect(calculateGrade({...p, missing: 'ignore'}, cols, {}).finalGrade).toBeNull();
  });
  it('normalizes maxima and honors weights', () => {
    const {p, cols} = setup();
    cols[0].maxScore = 20;
    const values = Object.fromEntries(cols.map((c, i) => [c.id, [10, 80, 90, 100][i]]));
    const r = calculateGrade({...p, annualWeights: [2, 1, 1], annualWeight: 3, examWeight: 1}, cols, values);
    expect(r.annualAverage).toBe(67.5);
    expect(r.finalGrade).toBe(75.63);
  });
  it('uses exact half-up rounding and selectable success basis', () => {
    const {p, cols} = setup();
    const values = Object.fromEntries(cols.map(c => [c.id, 49.5]));
    const policy = {...p, decimals: 0, passingScore: 50};
    expect(calculateGrade(policy, cols, values).passed).toBe(true);
    expect(calculateGrade({...policy, passBasis: 'raw'}, cols, values).passed).toBe(false);
    expect(calculateGrade({...policy, rounding: 'none'}, cols, values).finalGrade).toBe(49.5);
  });
  it('does not round the intermediate annual result', () => {
    const {p, cols} = setup();
    const values = Object.fromEntries(cols.map((c, i) => [c.id, [1, 0, 0, 1][i]]));
    const r = calculateGrade({...p, decimals: 0}, cols, values);
    expect(r.annualAverage).toBe(0);
    expect(r.finalGrade).toBe(1);
  });
  it('rejects executable formulas, duplicate references and inactive policy columns', () => {
    const {s, p, cols} = setup();
    expect(gradingPolicySchema.safeParse({...p, formula: 'eval(1)'}).success).toBe(false);
    expect(gradingPolicySchema.safeParse({...p, examId: p.annualIds[0]}).success).toBe(false);
    cols[0].enabled = false;
    expect(() => calculateGrade(p, cols, {})).toThrow('INVALID_POLICY');
    expect(() =>
      requireGradeAction(
        s,
        command(s, {
          action: 'policy.update',
          targetId: s.books[0].id,
          baseVersion: 1,
          policy: {...p, annualIds: [crypto.randomUUID()], annualWeights: [1]},
        })
      )
    ).toThrow('INVALID_POLICY');
  });
});
describe('grade validation, clipboard and versioning', () => {
  it('parses Arabic/Persian numerals and retains blank', () => {
    expect(parseScore('٨٥٫٥', 100)).toBe(85.5);
    expect(parseScore('۹۰,۲۵', 100)).toBe(90.25);
    expect(parseScore(' ', 100)).toBeNull();
    expect(parseScore('0', 100)).toBe(0);
    for (const value of ['-1', '101', 'NaN', '=1+1', '1.234'])
      expect(() => parseScore(value, 100)).toThrow('SCORE_RANGE');
  });
  it('validates the complete pasted rectangle before application', () => {
    expect(pasteScores('80\t\n0\t90\n', [100, 100], 2)).toEqual([
      [80, null],
      [0, 90],
    ]);
    expect(() => pasteScores('80\t101', [100, 100], 1)).toThrow('SCORE_RANGE');
    expect(() => pasteScores('1\t2\t3', [100, 100], 1)).toThrow('PASTE_RANGE');
    expect(() => pasteScores('1\n2', [100], 1)).toThrow('PASTE_RANGE');
  });
  it('rejects duplicated cells and spoofed identity', () => {
    const {s} = setup();
    const row = {enrollmentId: s.cells[0].enrollmentId, columnId: s.cells[0].columnId, baseVersion: 1, score: 50};
    expect(() => command(s, {action: 'grades.save', bookId: s.books[0].id, cells: [row, row]})).toThrow();
    expect(() =>
      command(s, {action: 'grades.save', bookId: s.books[0].id, cells: [row], actorId: crypto.randomUUID()})
    ).toThrow();
  });
  it('protects closed years and stale workspace/cell versions', () => {
    const {s} = setup();
    const c = command(s, {
      action: 'grades.save',
      bookId: s.books[0].id,
      cells: [{enrollmentId: s.cells[0].enrollmentId, columnId: s.cells[0].columnId, baseVersion: 99, score: 90}],
    });
    expect(() => requireGradeAction(s, c)).toThrow('VERSION_CONFLICT');
    s.roster.academic.years[0].status = 'closed';
    expect(() => requireGradeAction(s, c)).toThrow('YEAR_CLOSED');
  });
  it('rejects foreign enrollment and inactive student cells', () => {
    const {s} = setup();
    const row = {enrollmentId: s.roster.enrollments[4].id, columnId: s.cells[0].columnId, baseVersion: 0, score: 50};
    expect(() =>
      requireGradeAction(s, command(s, {action: 'grades.save', bookId: s.books[0].id, cells: [row]}))
    ).toThrow('INVALID_CELL');
    row.enrollmentId = s.cells[0].enrollmentId;
    row.baseVersion = 1;
    s.roster.students[0].archived = true;
    expect(() =>
      requireGradeAction(s, command(s, {action: 'grades.save', bookId: s.books[0].id, cells: [row]}))
    ).toThrow('ENTITY_ARCHIVED');
  });
  it('protects policy references and stored scores when updating columns', () => {
    const {s} = setup();
    const col = s.columns[0];
    expect(() =>
      requireGradeAction(
        s,
        command(s, {action: 'column.archive', targetId: col.id, baseVersion: 1, reason: 'أرشفة عمود قديم'})
      )
    ).toThrow('POLICY_COLUMN');
    expect(() =>
      requireGradeAction(
        s,
        command(s, {
          action: 'column.update',
          targetId: col.id,
          baseVersion: 1,
          name: col.name,
          kind: col.kind,
          maxScore: 10,
          enabled: true,
        })
      )
    ).toThrow('MAX_BELOW_EXISTING');
  });
  it('clears a grade without deleting its versioned record', () => {
    const {s} = setup();
    const r = s.cells[0];
    const next = applyDemoGrades(
      s,
      command(s, {
        action: 'grades.save',
        bookId: s.books[0].id,
        cells: [{enrollmentId: r.enrollmentId, columnId: r.columnId, baseVersion: 1, score: null}],
      })
    );
    expect(next.cells[0].score).toBeNull();
    expect(next.cells[0].version).toBe(2);
    expect(s.cells[0].score).toBe(80);
  });
  it('archives and restores custom columns without losing scores', () => {
    let {s} = setup();
    s = applyDemoGrades(
      s,
      command(s, {action: 'column.create', bookId: s.books[0].id, name: 'واجب خاص', kind: 'homework', maxScore: 20})
    );
    const col = s.columns.at(-1)!;
    s = applyDemoGrades(
      s,
      command(s, {
        action: 'grades.save',
        bookId: s.books[0].id,
        cells: [{enrollmentId: s.cells[0].enrollmentId, columnId: col.id, baseVersion: 0, score: 0}],
      })
    );
    s = applyDemoGrades(
      s,
      command(s, {action: 'column.archive', targetId: col.id, baseVersion: 1, reason: 'أرشفة مع حفظ البيانات'})
    );
    expect(s.cells.at(-1)?.score).toBe(0);
    s = applyDemoGrades(s, command(s, {action: 'column.restore', targetId: col.id, baseVersion: 2}));
    expect(s.columns.at(-1)?.archived).toBe(false);
    expect(s.cells.at(-1)?.version).toBe(1);
  });
  it('second round replaces the final exam only for a failed subject, using the final exam weights', () => {
    const {s, p, cols} = setup();
    const second = {
      ...cols[3],
      id: crypto.randomUUID(),
      name: 'second_round',
      kind: 'second_round' as const,
      sortOrder: 9,
    };
    const all = [...cols, second];
    const failing = Object.fromEntries(cols.map((c, i) => [c.id, [40, 40, 40, 30][i]]));
    expect(calculateSubjectResult(p, all, failing)).toMatchObject({
      finalGrade: 35,
      passed: false,
      secondRoundGrade: null,
      effectivePassed: false,
    });
    expect(calculateSubjectResult(p, all, {...failing, [second.id]: 70})).toMatchObject({
      passed: false,
      secondRoundGrade: 55,
      secondRoundPassed: true,
      effectiveGrade: 55,
      effectivePassed: true,
    });
    const passing = Object.fromEntries(cols.map(c => [c.id, 80]));
    expect(calculateSubjectResult(p, all, {...passing, [second.id]: 10})).toMatchObject({
      passed: true,
      secondRoundGrade: null,
      effectiveGrade: 80,
    });
    expect(() => calculateGrade({...p, examId: second.id}, all, passing)).toThrow('INVALID_POLICY');
    const cmd = command(s, {
      action: 'column.create',
      bookId: s.books[0].id,
      name: 'دور ثان',
      kind: 'second_round',
      maxScore: 100,
    });
    s.columns.push({...second, bookId: s.books[0].id});
    expect(() => requireGradeAction(s, cmd)).toThrow('DUPLICATE_SECOND_ROUND');
  });
  it('overall year result: all passed, second round within the allowance, failed beyond it or in the second round, incomplete when any subject is missing', () => {
    const ok = {passed: true, secondRoundPassed: null},
      fail = {passed: false, secondRoundPassed: null};
    expect(overallStatus([ok, ok], 3)).toBe('passed');
    expect(overallStatus([ok, fail], 3)).toBe('second_round');
    expect(overallStatus([fail, fail, fail, fail], 3)).toBe('failed');
    expect(overallStatus([ok, fail], 0)).toBe('failed');
    expect(overallStatus([ok, {passed: false, secondRoundPassed: true}], 3)).toBe('passed');
    expect(
      overallStatus(
        [
          {passed: false, secondRoundPassed: true},
          {passed: false, secondRoundPassed: false},
        ],
        3
      )
    ).toBe('failed');
    expect(overallStatus([{passed: false, secondRoundPassed: false}, fail], 3)).toBe('failed');
    expect(overallStatus([ok, {passed: null, secondRoundPassed: null}], 3)).toBe('incomplete');
    expect(overallStatus([], 3)).toBe('incomplete');
    const {s} = setup();
    const e = s.roster.enrollments.find(e => e.classId === s.books[0].classId)!;
    expect(studentOverall(s, e)).toMatchObject({status: 'passed', average: 82.5, failedSubjects: 0});
    const cls = s.roster.academic.classes.find(c => c.id === e.classId)!;
    cls.subjectIds = [...cls.subjectIds, s.roster.academic.subjects[1].id];
    expect(studentOverall(s, e)).toMatchObject({status: 'incomplete', average: null});
  });
  it('cell saves ignore unrelated workspace changes but structural changes still require the current version', () => {
    const {s} = setup();
    const cell = s.cells[0];
    const save = command(s, {
      action: 'grades.save',
      bookId: cell.bookId,
      cells: [{enrollmentId: cell.enrollmentId, columnId: cell.columnId, baseVersion: cell.version, score: 60}],
    });
    s.roster.academic.workspace.version += 3;
    expect(() => requireGradeAction(s, save)).not.toThrow();
    expect(() =>
      requireGradeAction(
        s,
        command(s, {
          action: 'grades.save',
          bookId: cell.bookId,
          cells: [{enrollmentId: cell.enrollmentId, columnId: cell.columnId, baseVersion: cell.version + 1, score: 60}],
        })
      )
    ).toThrow('VERSION_CONFLICT');
    expect(() =>
      requireGradeAction(
        s,
        command(s, {
          action: 'column.create',
          bookId: cell.bookId,
          name: 'عمود',
          kind: 'custom',
          maxScore: 10,
          workspaceVersion: 1,
        })
      )
    ).toThrow('VERSION_CONFLICT');
  });
  it('second round can use the second-round exam alone', () => {
    const {p, cols} = setup();
    const second = {
      ...cols[3],
      id: crypto.randomUUID(),
      name: 'second_round',
      kind: 'second_round' as const,
      sortOrder: 9,
    };
    const scores = {...Object.fromEntries(cols.map(c => [c.id, 30])), [second.id]: 60};
    expect(calculateSubjectResult(p, [...cols, second], scores)).toMatchObject({
      secondRoundGrade: 45,
      secondRoundPassed: false,
    });
    expect(calculateSubjectResult({...p, secondRound: 'exam_only'}, [...cols, second], scores)).toMatchObject({
      secondRoundGrade: 60,
      secondRoundPassed: true,
      effectivePassed: true,
    });
    expect(gradingPolicySchema.safeParse({...p, secondRound: 'other'}).success).toBe(false);
  });
});
