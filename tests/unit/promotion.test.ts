import {describe, it, expect} from 'vitest';
import {createDemoPromotion} from '@/demo/promotion-fixtures';
import {applyDemoPromotion} from '@/demo/promotion-reducer';
import {
  promotionCommandSchema,
  promotionCandidates,
  buildPromotionRecords,
  type PromotionChoice,
} from '@/domain/promotion';
// Zero second-round allowance: any failed subject fails the year, so the repeat path stays covered.
const setup = () => {
  const s = createDemoPromotion(),
    a = s.grades.roster.academic;
  a.workspace.secondRoundMaxSubjects = 0;
  const scope = {
    sourceYearId: a.years[0].id,
    sourceClassId: a.classes[0].id,
    sourceSectionId: a.sections[0].id,
    targetYearId: a.years[2].id,
  };
  const candidates = promotionCandidates(s, scope);
  const targetClasses = a.classes.filter(c => c.yearId === scope.targetYearId);
  const choices: PromotionChoice[] = candidates.map(r => {
    const cls = targetClasses[r.suggested === 'repeat' ? 1 : 0];
    return {
      sourceEnrollmentId: r.e.id,
      decision: r.suggested,
      targetClassId: r.suggested === 'skip' ? null : cls.id,
      targetSectionId: r.suggested === 'skip' ? null : a.sections.find(sec => sec.classId === cls.id)!.id,
      reason: '',
    };
  });
  return {s, scope, choices};
};
const cmd = (s: ReturnType<typeof createDemoPromotion>, extra: Record<string, unknown>) =>
  promotionCommandSchema.parse({
    operationId: crypto.randomUUID(),
    workspaceId: s.grades.roster.academic.workspace.id,
    workspaceVersion: s.grades.roster.academic.workspace.version,
    ...extra,
  });
describe('academic promotion', () => {
  it('suggests from the overall result of all class subjects and separates incomplete results', () => {
    const {s, scope} = setup();
    const rows = promotionCandidates(s, scope);
    expect(rows.find(r => r.student.code === 'ST-001')).toMatchObject({
      suggested: 'promote',
      finalGrade: 82.5,
      passed: true,
    });
    expect(rows.find(r => r.student.code === 'ST-003')).toMatchObject({
      suggested: 'repeat',
      finalGrade: 35,
      overall: {status: 'failed'},
    });
    const sec = s.grades.roster.academic.sections[1].id;
    expect(
      promotionCandidates(s, {...scope, sourceSectionId: sec}).find(r => r.student.code === 'ST-004')?.suggested
    ).toBe('skip');
  });
  it('keeps second-round students out of the batch until their second-round result is saved', () => {
    const {s, scope} = setup();
    const g = s.grades;
    g.roster.academic.workspace.secondRoundMaxSubjects = 3;
    const book = g.books[0];
    const col = g.columns.find(c => c.bookId === book.id && c.kind === 'second_round')!;
    const e = promotionCandidates(s, scope).find(r => r.student.code === 'ST-003')!.e;
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)).toMatchObject({
      suggested: 'repeat',
      passed: false,
      overall: {status: 'failed'},
    });
    g.cells = g.cells.filter(c => c.columnId !== col.id);
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)).toMatchObject({
      suggested: 'skip',
      passed: null,
      overall: {status: 'second_round', failedSubjects: 1},
    });
    g.cells.push({enrollmentId: e.id, columnId: col.id, bookId: book.id, score: 70, version: 1});
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)).toMatchObject({
      suggested: 'promote',
      passed: true,
      overall: {status: 'passed'},
    });
    g.cells.at(-1)!.score = 30;
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)).toMatchObject({
      suggested: 'repeat',
      passed: false,
    });
    g.cells.pop();
    g.roster.academic.workspace.secondRoundMaxSubjects = 0;
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)?.suggested).toBe('repeat');
  });
  it('requires an explicit reason for overrides and manual decisions', () => {
    const {s, scope, choices} = setup();
    const changed = choices.map(r => ({...r, decision: 'promote' as const}));
    expect(() =>
      buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices: changed}) as never)
    ).toThrow('OVERRIDE_REASON');
    expect(
      buildPromotionRecords(
        s,
        cmd(s, {
          action: 'promotion.preview',
          ...scope,
          choices: changed.map(r => ({...r, reason: 'قرار بعد مراجعة النتائج'})),
        }) as never
      )
    ).toHaveLength(2);
    const a = s.grades.roster.academic;
    a.classes[0].subjectIds = [...a.classes[0].subjectIds, a.subjects[1].id];
    expect(promotionCandidates(s, scope).every(r => r.suggested === 'skip' && r.overall.status === 'incomplete')).toBe(
      true
    );
    expect(() => buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices}) as never)).toThrow(
      'OVERRIDE_REASON'
    );
  });
  it('preview never creates enrollments; execution preserves all source data and creates only new enrollments', () => {
    const {s, scope, choices} = setup();
    const before = structuredClone(s);
    const preview = applyDemoPromotion(s, cmd(s, {action: 'promotion.preview', ...scope, choices}));
    expect(preview.grades.roster.enrollments).toEqual(before.grades.roster.enrollments);
    expect(preview.records).toHaveLength(2);
    const batch = preview.batches[0];
    const result = applyDemoPromotion(
      preview,
      cmd(preview, {action: 'promotion.execute', batchId: batch.id, baseVersion: 1, confirmed: true})
    );
    expect(result.grades.roster.enrollments.filter(e => e.yearId === scope.sourceYearId)).toEqual(
      before.grades.roster.enrollments.filter(e => e.yearId === scope.sourceYearId)
    );
    expect(result.grades.roster.enrollments.filter(e => e.yearId === scope.targetYearId)).toHaveLength(2);
    expect(result.grades.cells).toEqual(before.grades.cells);
    expect(result.attendance.records).toEqual(before.attendance.records);
    expect(result.batches[0]).toMatchObject({status: 'executed', version: 2});
    expect(() =>
      applyDemoPromotion(
        result,
        cmd(result, {action: 'promotion.execute', batchId: batch.id, baseVersion: 2, confirmed: true})
      )
    ).toThrow('BATCH_ALREADY_EXECUTED');
  });
  it('rejects changed source hashes and intervening workspace revisions', () => {
    const {s, scope, choices} = setup();
    const p = applyDemoPromotion(s, cmd(s, {action: 'promotion.preview', ...scope, choices}));
    p.grades.cells[0].score = 2;
    expect(() =>
      applyDemoPromotion(
        p,
        cmd(p, {action: 'promotion.execute', batchId: p.batches[0].id, baseVersion: 1, confirmed: true})
      )
    ).toThrow('PREVIEW_STALE');
    const other = applyDemoPromotion(s, cmd(s, {action: 'promotion.preview', ...scope, choices}));
    other.grades.roster.academic.workspace.version++;
    expect(() =>
      applyDemoPromotion(
        other,
        cmd(other, {action: 'promotion.execute', batchId: other.batches[0].id, baseVersion: 1, confirmed: true})
      )
    ).toThrow('PREVIEW_STALE');
  });
  it('existing destination enrollments are always skipped and never replaced', () => {
    const {s, scope, choices} = setup();
    const e = s.grades.roster.enrollments[0];
    s.grades.roster.enrollments.push({
      ...e,
      id: crypto.randomUUID(),
      yearId: scope.targetYearId,
      classId: choices[0].targetClassId!,
      sectionId: choices[0].targetSectionId!,
    });
    expect(promotionCandidates(s, scope).find(r => r.e.id === e.id)?.suggested).toBe('skip');
    expect(() => buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices}) as never)).toThrow(
      'DESTINATION_ENROLLMENT_EXISTS'
    );
  });
  it('denies teacher, missing entitlement and expired subscriptions', () => {
    const {s, scope, choices} = setup();
    const check = () => buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices}) as never);
    s.grades.roster.academic.workspace.role = 'teacher';
    expect(check).toThrow('FORBIDDEN');
    s.grades.roster.academic.workspace.role = 'owner';
    s.enabled = false;
    expect(check).toThrow('FEATURE_DISABLED');
    s.enabled = true;
    s.grades.roster.academic.workspace.subscriptionStatus = 'expired';
    expect(check).toThrow('SUBSCRIPTION_READ_ONLY');
  });
  it('denies same or earlier destination years, closed targets and mismatched placements', () => {
    const {s, scope, choices} = setup();
    const preview = (extra: Record<string, unknown>) =>
      buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices, ...extra}) as never);
    expect(() => preview({targetYearId: scope.sourceYearId})).toThrow('INVALID_YEARS');
    expect(() => preview({targetYearId: s.grades.roster.academic.years[1].id})).toThrow('YEAR_CLOSED');
    expect(() =>
      preview({
        choices: choices.map(c => ({...c, targetClassId: scope.sourceClassId, targetSectionId: scope.sourceSectionId})),
      })
    ).toThrow('INVALID_PLACEMENT');
    s.grades.roster.academic.years[2].status = 'closed';
    expect(() => preview({})).toThrow('YEAR_CLOSED');
  });
  it('requires a complete unique source roster without silently dropping students', () => {
    const {s, scope, choices} = setup();
    expect(() =>
      buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices: choices.slice(0, 1)}) as never)
    ).toThrow('ROSTER_CHANGED');
    expect(
      promotionCommandSchema.safeParse({
        ...cmd(s, {action: 'promotion.preview', ...scope, choices}),
        choices: [choices[0], choices[0]],
      }).success
    ).toBe(false);
    expect(
      promotionCommandSchema.safeParse({
        ...cmd(s, {action: 'promotion.preview', ...scope, choices}),
        actor: crypto.randomUUID(),
      }).success
    ).toBe(false);
    expect(
      promotionCommandSchema.safeParse({
        ...cmd(s, {action: 'promotion.execute', batchId: crypto.randomUUID(), baseVersion: 1, confirmed: true}),
        confirmed: false,
      }).success
    ).toBe(false);
  });
  it('rejects empty or skip-only drafts', () => {
    const {s, scope, choices} = setup();
    expect(() =>
      buildPromotionRecords(
        s,
        cmd(s, {
          action: 'promotion.preview',
          ...scope,
          choices: choices.map(c => ({
            ...c,
            decision: 'skip',
            reason: 'استبعاد من الترحيل',
            targetClassId: null,
            targetSectionId: null,
          })),
        }) as never
      )
    ).toThrow('NO_PROMOTIONS');
    s.grades.roster.enrollments.forEach(e => (e.status = 'withdrawn'));
    expect(() => buildPromotionRecords(s, cmd(s, {action: 'promotion.preview', ...scope, choices}) as never)).toThrow(
      'EMPTY_ROSTER'
    );
  });
});
