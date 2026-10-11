import {z} from 'zod';
import {AcademicError} from './academic';
import {studentOverall, type GradeSnapshot, type OverallStatus} from './grades';
import type {AttendanceSnapshot} from './attendance';
export const promotionDecisions = ['promote', 'repeat', 'skip'] as const;
export const promotionChoiceSchema = z
  .object({
    sourceEnrollmentId: z.uuid(),
    decision: z.enum(promotionDecisions),
    targetClassId: z.uuid().nullable(),
    targetSectionId: z.uuid().nullable(),
    reason: z.string().trim().max(500),
  })
  .strict();
const base = {operationId: z.uuid(), workspaceId: z.uuid(), workspaceVersion: z.int().positive()};
export const promotionCommandSchema = z
  .discriminatedUnion('action', [
    z
      .object({
        ...base,
        action: z.literal('promotion.preview'),
        sourceYearId: z.uuid(),
        sourceClassId: z.uuid(),
        sourceSectionId: z.uuid(),
        targetYearId: z.uuid(),
        choices: z.array(promotionChoiceSchema).min(1).max(200),
      })
      .strict(),
    z
      .object({
        ...base,
        action: z.literal('promotion.execute'),
        batchId: z.uuid(),
        baseVersion: z.int().positive(),
        confirmed: z.literal(true),
      })
      .strict(),
  ])
  .superRefine((c, ctx) => {
    if (c.action === 'promotion.preview' && new Set(c.choices.map(r => r.sourceEnrollmentId)).size !== c.choices.length)
      ctx.addIssue({code: 'custom', message: 'DUPLICATE_STUDENT'});
  });
export type PromotionChoice = z.infer<typeof promotionChoiceSchema>;
export type PromotionCommand = z.infer<typeof promotionCommandSchema>;
export type PromotionRecord = PromotionChoice & {
  batchId: string;
  studentId: string;
  sourceVersion: number;
  studentVersion: number;
  suggested: 'promote' | 'repeat' | 'skip';
  annualAverage: number | null;
  finalGrade: number | null;
  passed: boolean | null;
  newEnrollmentId: string | null;
};
export type PromotionBatch = {
  id: string;
  sourceYearId: string;
  sourceClassId: string;
  sourceSectionId: string;
  targetYearId: string;
  referenceBookId: string | null;
  status: 'preview' | 'executed';
  version: number;
  workspaceVersion: number;
  createdAt: string;
  executedAt: string | null;
  sourceHash: string;
};
export type PromotionSnapshot = {
  grades: GradeSnapshot;
  attendance: AttendanceSnapshot;
  batches: PromotionBatch[];
  records: PromotionRecord[];
  enabled: boolean;
};
export type PromotionScope = {
  sourceYearId: string;
  sourceClassId: string;
  sourceSectionId: string;
  targetYearId: string;
};
// Suggestions follow the year result across all class subjects: passed → promote, failed → repeat,
// pending second round or incomplete → skip, so the student can join a later batch after the second round.
export const suggestionFor = (status: OverallStatus): PromotionRecord['suggested'] =>
  status === 'passed' ? 'promote' : status === 'failed' ? 'repeat' : 'skip';
export function promotionCandidates(s: PromotionSnapshot, scope: PromotionScope) {
  const g = s.grades;
  return g.roster.enrollments
    .filter(
      e =>
        e.yearId === scope.sourceYearId &&
        e.classId === scope.sourceClassId &&
        e.sectionId === scope.sourceSectionId &&
        e.status === 'active'
    )
    .map(e => ({e, student: g.roster.students.find(st => st.id === e.studentId)!}))
    .filter(r => !r.student.archived)
    .map(r => {
      const overall = studentOverall(g, r.e);
      const existing = g.roster.enrollments.find(e => e.studentId === r.student.id && e.yearId === scope.targetYearId);
      return {
        ...r,
        overall,
        annualAverage: null,
        finalGrade: overall.average,
        passed: overall.status === 'passed' ? true : overall.status === 'failed' ? false : null,
        existing,
        suggested: existing ? 'skip' : suggestionFor(overall.status),
      };
    })
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
}
export function requirePromotionPermission(
  s: PromotionSnapshot,
  workspaceId: string,
  workspaceVersion: number,
  now = Date.now()
) {
  const ws = s.grades.roster.academic.workspace;
  if (ws.id !== workspaceId || !['owner', 'admin'].includes(ws.role)) throw new AcademicError('FORBIDDEN');
  if (!['active', 'trialing'].includes(ws.subscriptionStatus) || Date.parse(ws.subscriptionEndsAt) <= now)
    throw new AcademicError('SUBSCRIPTION_READ_ONLY');
  if (!s.enabled) throw new AcademicError('FEATURE_DISABLED');
  if (ws.version !== workspaceVersion) throw new AcademicError('VERSION_CONFLICT');
}
export function buildPromotionRecords(
  s: PromotionSnapshot,
  c: Extract<PromotionCommand, {action: 'promotion.preview'}>
) {
  requirePromotionPermission(s, c.workspaceId, c.workspaceVersion);
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  const a = s.grades.roster.academic;
  const source = a.years.find(y => y.id === c.sourceYearId),
    target = a.years.find(y => y.id === c.targetYearId);
  if (!source || !target || source.id === target.id) fail('INVALID_YEARS');
  if (target?.status !== 'open') fail('YEAR_CLOSED');
  if (target!.startsOn <= source!.endsOn) fail('INVALID_YEARS');
  const cls = a.classes.find(r => r.id === c.sourceClassId && r.yearId === source!.id);
  const sec = a.sections.find(r => r.id === c.sourceSectionId && r.classId === cls?.id && r.yearId === source!.id);
  if (!cls || !sec) fail('INVALID_PLACEMENT');
  const candidates = promotionCandidates(s, c);
  if (!candidates.length) fail('EMPTY_ROSTER');
  if (candidates.length > 200) fail('PROMOTION_LIMIT');
  if (
    candidates.length !== c.choices.length ||
    candidates.some(r => !c.choices.some(ch => ch.sourceEnrollmentId === r.e.id))
  )
    fail('ROSTER_CHANGED');
  const rows: Omit<PromotionRecord, 'batchId' | 'newEnrollmentId'>[] = c.choices.map(choice => {
    const r = candidates.find(r => r.e.id === choice.sourceEnrollmentId)!;
    if (r.existing && choice.decision !== 'skip') fail('DESTINATION_ENROLLMENT_EXISTS');
    if (choice.decision === 'skip') {
      if (choice.targetClassId || choice.targetSectionId) fail('INVALID_PLACEMENT');
    } else {
      const cls = a.classes.find(cl => cl.id === choice.targetClassId && cl.yearId === c.targetYearId && !cl.archived);
      if (
        !cls ||
        !a.sections.some(
          sec =>
            sec.id === choice.targetSectionId &&
            sec.classId === cls.id &&
            sec.yearId === c.targetYearId &&
            !sec.archived
        )
      )
        fail('INVALID_PLACEMENT');
    }
    if (choice.decision !== r.suggested && choice.reason.length < 5) fail('OVERRIDE_REASON');
    return {
      ...choice,
      studentId: r.student.id,
      sourceVersion: r.e.version,
      studentVersion: r.student.version,
      suggested: r.suggested,
      annualAverage: r.annualAverage,
      finalGrade: r.finalGrade,
      passed: r.passed,
    };
  });
  if (!rows.some(r => r.decision !== 'skip')) fail('NO_PROMOTIONS');
  return rows;
}
export function demoPromotionHash(s: PromotionSnapshot) {
  const grades = structuredClone(s.grades),
    attendance = structuredClone(s.attendance);
  grades.roster.academic.workspace.version = 0;
  attendance.roster.academic.workspace.version = 0;
  return JSON.stringify({grades, attendance});
}
