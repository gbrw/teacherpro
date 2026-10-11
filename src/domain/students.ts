import {z} from 'zod';
import type {AcademicSnapshot} from './academic';
import {AcademicError} from './academic';
export const studentFields = z
  .object({
    code: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9ء-ي٠-٩][A-Za-z0-9ء-ي٠-٩_-]*$/),
    name: z.string().trim().min(2).max(150),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d\s()-]*$/),
    notes: z.string().trim().max(1000),
  })
  .strict();
const base = {operationId: z.uuid(), workspaceId: z.uuid(), workspaceVersion: z.int().positive()};
const target = {targetId: z.uuid(), baseVersion: z.int().positive()};
export const placement = z.object({yearId: z.uuid(), classId: z.uuid(), sectionId: z.uuid()}).strict();
export const studentCommandSchema = z.discriminatedUnion('action', [
  z.object({...base, action: z.literal('student.create'), ...studentFields.shape, ...placement.shape}).strict(),
  z.object({...base, action: z.literal('student.update'), ...target, ...studentFields.shape}).strict(),
  z
    .object({...base, action: z.literal('student.archive'), ...target, reason: z.string().trim().min(5).max(500)})
    .strict(),
  z.object({...base, action: z.literal('student.restore'), ...target}).strict(),
  z.object({...base, action: z.literal('enrollment.create'), studentId: z.uuid(), ...placement.shape}).strict(),
  z
    .object({
      ...base,
      action: z.literal('enrollment.update'),
      ...target,
      classId: z.uuid(),
      sectionId: z.uuid(),
      status: z.enum(['active', 'withdrawn']),
      reason: z.string().trim().min(5).max(500),
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal('students.import'),
      ...placement.shape,
      policy: z.enum(['reject', 'skip']),
      rows: z.array(studentFields).min(1).max(200),
    })
    .strict(),
]);
export type StudentFields = z.infer<typeof studentFields>;
export type StudentCommand = z.infer<typeof studentCommandSchema>;
export type Student = StudentFields & {id: string; archived: boolean; version: number};
export type Enrollment = {
  id: string;
  studentId: string;
  yearId: string;
  classId: string;
  sectionId: string;
  status: 'active' | 'withdrawn';
  version: number;
};
export type StudentSnapshot = {
  academic: AcademicSnapshot;
  students: Student[];
  enrollments: Enrollment[];
  maxStudents: number | null;
};
export function requireStudentAction(s: StudentSnapshot, c: StudentCommand, now = Date.now()) {
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  const ws = s.academic.workspace;
  if (ws.id !== c.workspaceId || !['owner', 'admin', 'teacher'].includes(ws.role)) fail('FORBIDDEN');
  if (!['trialing', 'active'].includes(ws.subscriptionStatus) || Date.parse(ws.subscriptionEndsAt) <= now)
    fail('SUBSCRIPTION_READ_ONLY');
  if (ws.version !== c.workspaceVersion) fail('VERSION_CONFLICT');
  const enrollment =
    'targetId' in c && c.action === 'enrollment.update' ? s.enrollments.find(r => r.id === c.targetId) : undefined;
  const student =
    'targetId' in c && c.action.startsWith('student.')
      ? s.students.find(r => r.id === c.targetId)
      : 'studentId' in c
        ? s.students.find(r => r.id === c.studentId)
        : enrollment
          ? s.students.find(r => r.id === enrollment.studentId)
          : undefined;
  if ('targetId' in c) {
    const row = c.action === 'enrollment.update' ? enrollment : student;
    if (!row) fail('NOT_FOUND');
    if (row?.version !== c.baseVersion) fail('VERSION_CONFLICT');
  }
  if (c.action === 'enrollment.create' && !student) fail('NOT_FOUND');
  if (student?.archived && c.action !== 'student.restore') fail('ENTITY_ARCHIVED');
  if (c.action === 'student.restore' && !student?.archived) fail('INVALID_TRANSITION');
  const yearId = 'yearId' in c ? c.yearId : enrollment?.yearId;
  if (yearId) {
    const year = s.academic.years.find(y => y.id === yearId);
    if (!year) fail('NOT_FOUND');
    if (year?.status !== 'open') fail('YEAR_CLOSED');
    const cls = s.academic.classes.find(r => r.id === ('classId' in c ? c.classId : ''));
    const sec = s.academic.sections.find(r => r.id === ('sectionId' in c ? c.sectionId : ''));
    if (
      !cls ||
      !sec ||
      cls.yearId !== yearId ||
      sec.yearId !== yearId ||
      sec.classId !== cls.id ||
      cls.archived ||
      sec.archived
    )
      fail('INVALID_PLACEMENT');
  }
  // Global identity changes would alter historical records: require reopening all affected years first.
  if (
    student &&
    c.action.startsWith('student.') &&
    s.enrollments.some(
      e => e.studentId === student.id && s.academic.years.some(y => y.id === e.yearId && y.status !== 'open')
    )
  )
    fail('YEAR_CLOSED');
  if (c.action === 'enrollment.create' && s.enrollments.some(e => e.studentId === student?.id && e.yearId === c.yearId))
    fail('DUPLICATE_ENROLLMENT');
  if (c.action === 'student.create' || c.action === 'student.update') {
    if (s.students.some(r => r.code.toLocaleLowerCase() === c.code.toLocaleLowerCase() && r.id !== student?.id))
      fail('DUPLICATE_CODE');
  }
  const existing = new Set(s.students.map(r => r.code.toLocaleLowerCase()));
  let added = c.action === 'student.create' || c.action === 'student.restore' ? 1 : 0;
  if (c.action === 'students.import') {
    const seen = new Set<string>();
    added = 0;
    for (const row of c.rows) {
      const code = row.code.toLocaleLowerCase();
      if (seen.has(code)) fail('DUPLICATE_CODE');
      seen.add(code);
      if (existing.has(code)) {
        if (c.policy === 'reject') fail('DUPLICATE_CODE');
      } else added++;
    }
  }
  if (added && (s.maxStudents === null || s.students.filter(r => !r.archived).length + added > s.maxStudents))
    fail('ENTITLEMENT_LIMIT');
}

// The automatic student code: the next number after the highest numbered code, keeping its prefix and zero padding
// (ST-008 → ST-009). Without numbered codes it counts from 1. It never repeats an existing code.
export function nextStudentCode(codes: string[]) {
  return nextStudentCodes(codes, 1)[0];
}
export function nextStudentCodes(codes: string[], count: number) {
  const taken = new Set(codes.map(c => c.toLocaleLowerCase()));
  let best = {prefix: '', number: 0, width: 1};
  for (const code of codes) {
    const match = /^(.*?)(\d+)$/.exec(code);
    if (match && Number(match[2]) > best.number)
      best = {prefix: match[1], number: Number(match[2]), width: match[2].length};
  }
  const result: string[] = [];
  for (let n = best.number + 1; result.length < count; n++) {
    const code = `${best.prefix}${String(n).padStart(best.width, '0')}`;
    if (!taken.has(code.toLocaleLowerCase())) result.push(code);
  }
  return result;
}
