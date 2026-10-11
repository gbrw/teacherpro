import {AcademicError} from '@/domain/academic';
import {
  buildPromotionRecords,
  demoPromotionHash,
  requirePromotionPermission,
  type PromotionCommand,
  type PromotionSnapshot,
} from '@/domain/promotion';
export function applyDemoPromotion(initial: PromotionSnapshot, c: PromotionCommand) {
  requirePromotionPermission(initial, c.workspaceId, c.workspaceVersion);
  const s = structuredClone(initial);
  if (c.action === 'promotion.preview') {
    const rows = buildPromotionRecords(initial, c),
      id = crypto.randomUUID();
    s.batches.push({
      id,
      sourceYearId: c.sourceYearId,
      sourceClassId: c.sourceClassId,
      sourceSectionId: c.sourceSectionId,
      targetYearId: c.targetYearId,
      referenceBookId: null,
      status: 'preview',
      version: 1,
      workspaceVersion: c.workspaceVersion + 1,
      sourceHash: demoPromotionHash(s),
      createdAt: new Date().toISOString(),
      executedAt: null,
    });
    s.records.push(...rows.map(r => ({...r, batchId: id, newEnrollmentId: null})));
  } else {
    const batch = s.batches.find(b => b.id === c.batchId);
    if (!batch) throw new AcademicError('NOT_FOUND');
    if (batch.status === 'executed') throw new AcademicError('BATCH_ALREADY_EXECUTED');
    if (batch.version !== c.baseVersion) throw new AcademicError('VERSION_CONFLICT');
    if (batch.workspaceVersion !== c.workspaceVersion || batch.sourceHash !== demoPromotionHash(s))
      throw new AcademicError('PREVIEW_STALE');
    const rows = s.records.filter(r => r.batchId === batch.id);
    buildPromotionRecords(s, {
      operationId: c.operationId,
      workspaceId: c.workspaceId,
      workspaceVersion: c.workspaceVersion,
      action: 'promotion.preview',
      sourceYearId: batch.sourceYearId,
      sourceClassId: batch.sourceClassId,
      sourceSectionId: batch.sourceSectionId,
      targetYearId: batch.targetYearId,
      choices: rows.map(r => ({
        sourceEnrollmentId: r.sourceEnrollmentId,
        decision: r.decision,
        targetClassId: r.targetClassId,
        targetSectionId: r.targetSectionId,
        reason: r.reason,
      })),
    });
    for (const row of rows)
      if (row.decision !== 'skip') {
        row.newEnrollmentId = crypto.randomUUID();
        s.grades.roster.enrollments.push({
          id: row.newEnrollmentId,
          studentId: row.studentId,
          yearId: batch.targetYearId,
          classId: row.targetClassId!,
          sectionId: row.targetSectionId!,
          status: 'active',
          version: 1,
        });
      }
    batch.status = 'executed';
    batch.version++;
    batch.executedAt = new Date().toISOString();
  }
  s.grades.roster.academic.workspace.version++;
  s.attendance.roster = s.grades.roster;
  return s;
}
