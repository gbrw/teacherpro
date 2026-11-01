import {z} from 'zod';
import {AcademicError} from './academic';
import type {StudentSnapshot} from './students';
export const gradeKinds = [
  'daily',
  'homework',
  'oral',
  'activity',
  'quiz',
  'monthly',
  'first_term',
  'mid_year',
  'second_term',
  'final_exam',
  'second_round',
  'custom',
] as const;
export const decimal = z
  .number()
  .finite()
  .min(0)
  .max(10000)
  .refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7);
export const gradingPolicySchema = z
  .object({
    annualIds: z.array(z.uuid()).min(1).max(20),
    annualWeights: z.array(z.int().min(1).max(100)).min(1).max(20),
    examId: z.uuid(),
    annualWeight: z.int().min(1).max(100),
    examWeight: z.int().min(1).max(100),
    missing: z.enum(['incomplete', 'zero', 'ignore']),
    rounding: z.enum(['none', 'half_up']),
    decimals: z.int().min(0).max(2),
    passingScore: decimal.refine(n => n <= 100),
    passBasis: z.enum(['raw', 'rounded']),
    secondRound: z.enum(['with_annual', 'exam_only']).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (
      p.annualIds.length !== p.annualWeights.length ||
      new Set(p.annualIds).size !== p.annualIds.length ||
      p.annualIds.includes(p.examId)
    )
      ctx.addIssue({code: 'custom', message: 'INVALID_POLICY'});
  });
export type GradingPolicy = z.infer<typeof gradingPolicySchema>;
const base = {operationId: z.uuid(), workspaceId: z.uuid(), workspaceVersion: z.int().positive()};
const target = {targetId: z.uuid(), baseVersion: z.int().positive()};
const column = {
  name: z.string().trim().min(1).max(100),
  kind: z.enum(gradeKinds),
  maxScore: decimal.refine(n => n > 0),
};
export const gradeCommandSchema = z
  .discriminatedUnion('action', [
    z
      .object({...base, action: z.literal('book.create'), yearId: z.uuid(), classId: z.uuid(), subjectId: z.uuid()})
      .strict(),
    z.object({...base, action: z.literal('column.create'), bookId: z.uuid(), ...column}).strict(),
    z.object({...base, action: z.literal('column.update'), ...target, ...column, enabled: z.boolean()}).strict(),
    z
      .object({...base, action: z.literal('column.archive'), ...target, reason: z.string().trim().min(5).max(500)})
      .strict(),
    z.object({...base, action: z.literal('column.restore'), ...target}).strict(),
    z.object({...base, action: z.literal('column.move'), ...target, direction: z.enum(['up', 'down'])}).strict(),
    z.object({...base, action: z.literal('policy.update'), ...target, policy: gradingPolicySchema}).strict(),
    z
      .object({
        ...base,
        action: z.literal('grades.save'),
        bookId: z.uuid(),
        cells: z
          .array(
            z
              .object({
                enrollmentId: z.uuid(),
                columnId: z.uuid(),
                baseVersion: z.int().min(0),
                score: decimal.nullable(),
              })
              .strict()
          )
          .min(1)
          .max(5000),
      })
      .strict(),
  ])
  .superRefine((c, ctx) => {
    if (
      c.action === 'grades.save' &&
      new Set(c.cells.map(r => `${r.enrollmentId}:${r.columnId}`)).size !== c.cells.length
    )
      ctx.addIssue({code: 'custom', message: 'DUPLICATE_CELL'});
  });
export type GradeCommand = z.infer<typeof gradeCommandSchema>;
export type GradeBook = {
  id: string;
  yearId: string;
  classId: string;
  subjectId: string;
  policy: GradingPolicy;
  version: number;
};
export type GradeColumn = {
  id: string;
  bookId: string;
  name: string;
  kind: (typeof gradeKinds)[number];
  maxScore: number;
  enabled: boolean;
  archived: boolean;
  sortOrder: number;
  version: number;
};
export type GradeCell = {enrollmentId: string; columnId: string; bookId: string; score: number | null; version: number};
export type GradeSnapshot = {roster: StudentSnapshot; books: GradeBook[]; columns: GradeColumn[]; cells: GradeCell[]};
export const cellKey = (enrollmentId: string, columnId: string) => `${enrollmentId}:${columnId}`;
export function validatePolicy(policy: GradingPolicy, columns: GradeColumn[]) {
  const parsed = gradingPolicySchema.safeParse(policy);
  if (
    !parsed.success ||
    [...policy.annualIds, policy.examId].some(
      id => !columns.some(c => c.id === id && c.enabled && !c.archived && c.kind !== 'second_round')
    )
  )
    throw new AcademicError('INVALID_POLICY');
}
// The second-round exam is outside the policy: it replaces the final exam only for a subject failed in the first round.
export const secondRoundColumn = (columns: GradeColumn[]) =>
  columns.find(c => c.kind === 'second_round' && c.enabled && !c.archived);
export function requireGradeAction(s: GradeSnapshot, c: GradeCommand, now = Date.now()) {
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  const ws = s.roster.academic.workspace;
  if (ws.id !== c.workspaceId || !['owner', 'admin', 'teacher'].includes(ws.role)) fail('FORBIDDEN');
  if (!['active', 'trialing'].includes(ws.subscriptionStatus) || Date.parse(ws.subscriptionEndsAt) <= now)
    fail('SUBSCRIPTION_READ_ONLY');
  // Cell saves are protected by per-cell versions; only structural changes require the current workspace version.
  if (c.action !== 'grades.save' && ws.version !== c.workspaceVersion) fail('VERSION_CONFLICT');
  const col = 'targetId' in c && c.action.startsWith('column.') ? s.columns.find(r => r.id === c.targetId) : undefined;
  const book =
    c.action === 'policy.update'
      ? s.books.find(r => r.id === c.targetId)
      : 'bookId' in c
        ? s.books.find(r => r.id === c.bookId)
        : col
          ? s.books.find(b => b.id === col.bookId)
          : undefined;
  if ('targetId' in c) {
    const row = c.action === 'policy.update' ? book : col;
    if (!row) fail('NOT_FOUND');
    if (row?.version !== c.baseVersion) fail('VERSION_CONFLICT');
  } else if (c.action !== 'book.create' && !book) fail('NOT_FOUND');
  const yearId = c.action === 'book.create' ? c.yearId : book?.yearId;
  const clsId = c.action === 'book.create' ? c.classId : book?.classId;
  const year = s.roster.academic.years.find(y => y.id === yearId);
  const cls = s.roster.academic.classes.find(r => r.id === clsId && r.yearId === yearId);
  if (!year || !cls) fail('NOT_FOUND');
  if (year?.status !== 'open') fail('YEAR_CLOSED');
  if (cls?.archived) fail('ENTITY_ARCHIVED');
  if (c.action === 'book.create') {
    if (
      !s.roster.academic.subjects.some(r => r.id === c.subjectId && !r.archived) ||
      !cls?.subjectIds.includes(c.subjectId)
    )
      fail('INVALID_SUBJECT');
    if (s.books.some(b => b.yearId === c.yearId && b.classId === c.classId && b.subjectId === c.subjectId))
      fail('DUPLICATE_BOOK');
  }
  if (col?.archived && c.action !== 'column.restore') fail('ENTITY_ARCHIVED');
  if (c.action === 'column.restore' && !col?.archived) fail('INVALID_TRANSITION');
  if (c.action === 'column.create' || c.action === 'column.restore') {
    if (s.columns.filter(r => r.bookId === book?.id && !r.archived).length >= 40) fail('COLUMN_LIMIT');
  }
  if (c.action === 'column.create' || c.action === 'column.update') {
    if (s.columns.some(r => r.bookId === book?.id && r.name === c.name && r.id !== col?.id)) fail('DUPLICATE_NAME');
  }
  if (
    (c.action === 'column.create' || c.action === 'column.update' || c.action === 'column.restore') &&
    (c.action === 'column.restore' ? col?.kind : c.kind) === 'second_round' &&
    s.columns.some(r => r.bookId === book?.id && r.kind === 'second_round' && !r.archived && r.id !== col?.id)
  )
    fail('DUPLICATE_SECOND_ROUND');
  if (
    c.action === 'column.update' &&
    c.kind === 'second_round' &&
    (book?.policy.annualIds.includes(col!.id) || book?.policy.examId === col!.id)
  )
    fail('POLICY_COLUMN');
  if (
    c.action === 'column.update' &&
    s.cells.some(r => r.columnId === col?.id && r.score !== null && r.score > c.maxScore)
  )
    fail('MAX_BELOW_EXISTING');
  if (c.action === 'column.archive' || (c.action === 'column.update' && !c.enabled)) {
    if (book?.policy.annualIds.includes(col!.id) || book?.policy.examId === col!.id) fail('POLICY_COLUMN');
  }
  if (c.action === 'policy.update')
    validatePolicy(
      c.policy,
      s.columns.filter(r => r.bookId === book!.id)
    );
  if (c.action === 'grades.save')
    for (const r of c.cells) {
      const column = s.columns.find(col => col.id === r.columnId && col.bookId === c.bookId);
      const e = s.roster.enrollments.find(
        e => e.id === r.enrollmentId && e.yearId === book?.yearId && e.classId === book?.classId
      );
      const st = s.roster.students.find(st => st.id === e?.studentId);
      if (!column || !e || !st) fail('INVALID_CELL');
      if (!column?.enabled || column.archived || e?.status !== 'active' || st?.archived) fail('ENTITY_ARCHIVED');
      if (r.score !== null && r.score > column!.maxScore) fail('SCORE_RANGE');
      const stored = s.cells.find(g => g.enrollmentId === r.enrollmentId && g.columnId === r.columnId);
      if ((stored?.version ?? 0) !== r.baseVersion) fail('VERSION_CONFLICT');
    }
}
type Fraction = {n: bigint; d: bigint};
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const fraction = (n: bigint, d: bigint): Fraction => {
  const g = gcd(n, d);
  return {n: n / g, d: d / g};
};
function weighted(values: (Fraction | null)[], weights: number[], missing: GradingPolicy['missing']): Fraction | null {
  if (missing === 'incomplete' && values.some(v => v === null)) return null;
  let result: Fraction = {n: 0n, d: 1n},
    total = 0;
  values.forEach((v, i) => {
    if (v === null && missing === 'ignore') return;
    const value = v ?? {n: 0n, d: 1n};
    result = fraction(result.n * value.d + value.n * BigInt(weights[i]) * result.d, result.d * value.d);
    total += weights[i];
  });
  return total ? fraction(result.n, result.d * BigInt(total)) : null;
}
function display(value: Fraction | null, p: GradingPolicy) {
  if (!value) return null;
  if (p.rounding === 'none') return Number(value.n) / Number(value.d);
  const scale = 10n ** BigInt(p.decimals);
  return Number((2n * value.n * scale + value.d) / (2n * value.d)) / Number(scale);
}
const normalize =
  (columns: GradeColumn[], scores: Record<string, number | null | undefined>) =>
  (id: string): Fraction | null => {
    const score = scores[id];
    if (score === null || score === undefined) return null;
    const c = columns.find(c => c.id === id)!;
    return fraction(BigInt(Math.round(score * 100)) * 100n, BigInt(Math.round(c.maxScore * 100)));
  };
const passes = (value: Fraction, shown: number | null, p: GradingPolicy) =>
  p.passBasis === 'rounded'
    ? shown! >= p.passingScore
    : value.n * 100n >= BigInt(Math.round(p.passingScore * 100)) * value.d;
export function calculateGrade(
  policy: GradingPolicy,
  columns: GradeColumn[],
  scores: Record<string, number | null | undefined>
) {
  validatePolicy(policy, columns);
  const normalized = normalize(columns, scores);
  const annual = weighted(policy.annualIds.map(normalized), policy.annualWeights, policy.missing);
  const final = weighted([annual, normalized(policy.examId)], [policy.annualWeight, policy.examWeight], policy.missing);
  const finalGrade = display(final, policy);
  const annualAverage = display(annual, policy);
  const passed = final === null ? null : passes(final, finalGrade, policy);
  return {annualAverage, finalGrade, passed};
}
export type SubjectResult = ReturnType<typeof calculateGrade> & {
  // Exempt from the final exam: the final grade is the annual work.
  exempt?: boolean;
  secondRoundGrade: number | null;
  secondRoundPassed: boolean | null;
  effectiveGrade: number | null;
  effectivePassed: boolean | null;
};
// Second round: by default the annual effort is combined with the second-round exam using the final exam's weights;
// policy.secondRound='exam_only' uses the second-round exam alone.
// Exemption (الإعفاء), when the school switches it on: annual work of 90 or more exempts the subject. The final grade
// of an exempt subject is the annual work.
export const exemptSubjectScore = 90;
// Exemption is per subject only, when the school switches it on. Primary classes never have it, nor do the final
// classes of a stage (الثالث and السادس), whose final exams are ministerial.
export const primaryClass = (name?: string | null) => !!name && /ابتدائي/.test(name);
const finalClass = (name?: string | null) => !!name && /^(الثالث|السادس)(\s|$)/.test(name.trim());
export const exemptionFor = (workspace: {exemptionEnabled?: boolean}, className?: string | null) =>
  workspace.exemptionEnabled && !primaryClass(className) && !finalClass(className) ? ('auto' as const) : false;
// Iraqi primary classes one to three are marked out of 10; every other class out of 100. Results are worked out as
// percentages (pass marks and exemption keep their usual meaning) and shown on the class scale.
export const tenPointClass = (name: string) => /^(الأول|الاول|الثاني|الثالث)\s+(ال)?ابتدائي/.test(name.trim());
// Primary one to three keep a grade card: four months, mid-year, four months, the final exam (all out of 10).
// How the annual work and the result follow from these is set later by the school; until then no result is shown.
export const primaryMonths = [
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
];
export function primaryCardColumns(columns: GradeColumn[]) {
  const live = columns.filter(c => !c.archived && c.enabled);
  const month = (name: string) => live.find(c => c.kind === 'monthly' && c.name === name);
  const mid = live.find(c => c.kind === 'mid_year');
  const exam = live.find(c => c.kind === 'final_exam');
  return [...primaryMonths.slice(0, 4).map(month), mid, ...primaryMonths.slice(4).map(month), exam].filter(
    (c): c is GradeColumn => !!c
  );
}
export const gradeScale = (className?: string | null) => (className && tenPointClass(className) ? 10 : 100);
const onScale = (v: number | null, scale: number) => (v === null || scale === 100 ? v : Math.round(v * scale) / 100);
const scaled = (r: SubjectResult, scale: number): SubjectResult =>
  scale === 100
    ? r
    : {
        ...r,
        annualAverage: onScale(r.annualAverage, scale),
        finalGrade: onScale(r.finalGrade, scale),
        secondRoundGrade: onScale(r.secondRoundGrade, scale),
        effectiveGrade: onScale(r.effectiveGrade, scale),
      };
const exemptResult = (first: ReturnType<typeof calculateGrade>): SubjectResult => ({
  ...first,
  finalGrade: first.annualAverage,
  passed: true,
  exempt: true,
  secondRoundGrade: null,
  secondRoundPassed: null,
  effectiveGrade: first.annualAverage,
  effectivePassed: true,
});
export function calculateSubjectResult(
  policy: GradingPolicy,
  columns: GradeColumn[],
  scores: Record<string, number | null | undefined>,
  exemption: false | 'auto' = false,
  scale = 100
): SubjectResult {
  return scaled(subjectResult(policy, columns, scores, exemption), scale);
}
function subjectResult(
  policy: GradingPolicy,
  columns: GradeColumn[],
  scores: Record<string, number | null | undefined>,
  exemption: false | 'auto'
): SubjectResult {
  const first = calculateGrade(policy, columns, scores);
  if (exemption && first.annualAverage !== null && first.annualAverage >= exemptSubjectScore)
    return exemptResult(first);
  const second = secondRoundColumn(columns);
  let secondRoundGrade: number | null = null,
    secondRoundPassed: boolean | null = null;
  if (first.passed === false && second) {
    const normalized = normalize(columns, scores);
    const exam = normalized(second.id);
    const annual = weighted(policy.annualIds.map(normalized), policy.annualWeights, policy.missing);
    const final =
      policy.secondRound === 'exam_only'
        ? exam
        : exam && annual
          ? weighted([annual, exam], [policy.annualWeight, policy.examWeight], 'incomplete')
          : null;
    if (final) {
      secondRoundGrade = display(final, policy);
      secondRoundPassed = passes(final, secondRoundGrade, policy);
    }
  }
  return {
    ...first,
    secondRoundGrade,
    secondRoundPassed,
    effectiveGrade: secondRoundGrade ?? first.finalGrade,
    effectivePassed: first.passed === false ? (secondRoundPassed ?? false) : first.passed,
  };
}
export const overallStatuses = ['passed', 'second_round', 'failed', 'incomplete'] as const;
export type OverallStatus = (typeof overallStatuses)[number];
// Year result across every subject linked to the class. Failing more subjects than the second-round allowance, or failing any second-round exam, fails the year.
export function overallStatus(
  subjects: Pick<SubjectResult, 'passed' | 'secondRoundPassed'>[],
  maxSecondRoundSubjects: number
): OverallStatus {
  if (!subjects.length || subjects.some(r => r.passed === null)) return 'incomplete';
  const failed = subjects.filter(r => r.passed === false);
  if (!failed.length) return 'passed';
  if (failed.length > maxSecondRoundSubjects || failed.some(r => r.secondRoundPassed === false)) return 'failed';
  return failed.every(r => r.secondRoundPassed === true) ? 'passed' : 'second_round';
}
export type StudentOverall = {
  status: OverallStatus;
  average: number | null;
  failedSubjects: number;
  subjects: {subjectId: string; book: GradeBook | null; result: SubjectResult | null}[];
};
// A class subject without a grade book leaves the year result incomplete.
export function studentOverall(
  s: GradeSnapshot,
  enrollment: {id: string; yearId: string; classId: string}
): StudentOverall {
  const cls = s.roster.academic.classes.find(c => c.id === enrollment.classId && c.yearId === enrollment.yearId);
  const exemption = exemptionFor(s.roster.academic.workspace, cls?.name);
  const scale = gradeScale(cls?.name);
  const compute = (mode: false | 'auto') =>
    (cls?.subjectIds ?? []).map(subjectId => {
      const book =
        s.books.find(
          b => b.yearId === enrollment.yearId && b.classId === enrollment.classId && b.subjectId === subjectId
        ) ?? null;
      const result = book
        ? calculateSubjectResult(
            book.policy,
            s.columns.filter(c => c.bookId === book.id),
            Object.fromEntries(
              s.cells
                .filter(c => c.bookId === book.id && c.enrollmentId === enrollment.id)
                .map(c => [c.columnId, c.score])
            ),
            mode,
            scale
          )
        : null;
      return {subjectId, book, result};
    });
  const subjects = compute(exemption);
  const results = subjects.map(r => r.result ?? {passed: null, secondRoundPassed: null});
  const grades = subjects.flatMap(r => (r.result?.effectiveGrade == null ? [] : [r.result.effectiveGrade]));
  return {
    // There is no second round: any failed subject fails the year.
    status: overallStatus(results, 0),
    average:
      grades.length && grades.length === subjects.length
        ? Math.round((grades.reduce((a, b) => a + b, 0) / grades.length) * 100) / 100
        : null,
    failedSubjects: results.filter(r => r.passed === false).length,
    subjects,
  };
}
export function parseScore(value: string, max: number): number | null {
  const clean = value
    .trim()
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
    .replace(/[٫,]/g, '.');
  if (clean === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) throw new AcademicError('SCORE_RANGE');
  const n = Number(clean);
  if (!decimal.safeParse(n).success || n > max) throw new AcademicError('SCORE_RANGE');
  return n;
}
export function pasteScores(text: string, maxima: number[], availableRows: number) {
  if (text.length > 65536) throw new AcademicError('PASTE_RANGE');
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (!lines.length || lines.length > availableRows) throw new AcademicError('PASTE_RANGE');
  const rows = lines.map(line => line.split('\t'));
  if (rows.some(r => r.length > maxima.length) || rows.reduce((n, r) => n + r.length, 0) > 5000)
    throw new AcademicError('PASTE_RANGE');
  return rows.map(row => row.map((v, i) => parseScore(v, maxima[i])));
}
