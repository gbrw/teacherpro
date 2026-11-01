import {z} from 'zod';
import {AcademicError} from './academic';
import type {StudentSnapshot} from './students';
// excused = «غياب بعذر», leave = «إجازة» (migration 0046); neither counts towards the attendance rate.
export const attendanceStates = ['present', 'absent', 'late', 'excused', 'leave'] as const;
export const attendanceDate = z.iso.date().refine(d => d >= '1900-01-01' && d <= '9999-12-31');
const base = {operationId: z.uuid(), workspaceId: z.uuid(), workspaceVersion: z.int().positive()};
const target = {targetId: z.uuid(), baseVersion: z.int().positive()};
export const attendanceCommandSchema = z
  .discriminatedUnion('action', [
    z
      .object({
        ...base,
        action: z.literal('session.create'),
        yearId: z.uuid(),
        classId: z.uuid(),
        sectionId: z.uuid(),
        subjectId: z.uuid().nullable(),
        date: attendanceDate,
        defaultPresent: z.boolean(),
        // Chosen on the device so a day created offline keeps the same id on the server.
        sessionId: z.uuid().optional(),
      })
      .strict(),
    z
      .object({...base, action: z.literal('session.archive'), ...target, reason: z.string().trim().min(5).max(500)})
      .strict(),
    z.object({...base, action: z.literal('session.restore'), ...target}).strict(),
    z.object({...base, action: z.literal('session.includeNew'), ...target}).strict(),
    z
      .object({
        ...base,
        action: z.literal('attendance.save'),
        sessionId: z.uuid(),
        records: z
          .array(
            z
              .object({
                enrollmentId: z.uuid(),
                baseVersion: z.int().positive(),
                status: z.enum(attendanceStates).nullable(),
                notes: z.string().trim().max(500),
              })
              .strict()
          )
          .min(1)
          .max(5000),
      })
      .strict(),
  ])
  .superRefine((c, ctx) => {
    if (c.action === 'attendance.save' && new Set(c.records.map(r => r.enrollmentId)).size !== c.records.length)
      ctx.addIssue({code: 'custom', message: 'DUPLICATE_RECORD'});
  });
export type AttendanceCommand = z.infer<typeof attendanceCommandSchema>;
export type AttendanceStatus = (typeof attendanceStates)[number];
export type AttendanceSession = {
  id: string;
  yearId: string;
  classId: string;
  sectionId: string;
  subjectId: string | null;
  date: string;
  archived: boolean;
  version: number;
};
export type AttendanceRecord = {
  sessionId: string;
  enrollmentId: string;
  status: AttendanceStatus | null;
  notes: string;
  version: number;
};
export type AttendanceSnapshot = {roster: StudentSnapshot; sessions: AttendanceSession[]; records: AttendanceRecord[]};
export function eligibleAttendance(
  s: AttendanceSnapshot,
  session: Pick<AttendanceSession, 'yearId' | 'classId' | 'sectionId'>
) {
  return s.roster.enrollments.filter(
    e =>
      e.yearId === session.yearId &&
      e.classId === session.classId &&
      e.sectionId === session.sectionId &&
      e.status === 'active' &&
      s.roster.students.some(st => st.id === e.studentId && !st.archived)
  );
}
export function requireAttendanceAction(s: AttendanceSnapshot, c: AttendanceCommand, now = Date.now()) {
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  const ws = s.roster.academic.workspace;
  if (ws.id !== c.workspaceId || !['owner', 'admin', 'teacher'].includes(ws.role)) fail('FORBIDDEN');
  if (!['active', 'trialing'].includes(ws.subscriptionStatus) || Date.parse(ws.subscriptionEndsAt) <= now)
    fail('SUBSCRIPTION_READ_ONLY');
  // Record saves are protected by per-record versions; only session changes require the current workspace version.
  if (
    c.action !== 'attendance.save' &&
    !(c.action === 'session.create' && c.sessionId) &&
    ws.version !== c.workspaceVersion
  )
    fail('VERSION_CONFLICT');
  const session =
    c.action === 'session.create' ? c : s.sessions.find(r => r.id === ('targetId' in c ? c.targetId : c.sessionId));
  if (!session) fail('NOT_FOUND');
  if ('targetId' in c && 'version' in session! && session.version !== c.baseVersion) fail('VERSION_CONFLICT');
  const year = s.roster.academic.years.find(y => y.id === session!.yearId);
  if (!year) fail('NOT_FOUND');
  if (year?.status !== 'open') fail('YEAR_CLOSED');
  const cls = s.roster.academic.classes.find(r => r.id === session!.classId && r.yearId === year!.id && !r.archived);
  const section = s.roster.academic.sections.find(
    r => r.id === session!.sectionId && r.classId === cls?.id && r.yearId === year!.id && !r.archived
  );
  if (!cls || !section) fail('INVALID_PLACEMENT');
  if (c.action === 'session.create') {
    if (c.date < year!.startsOn || c.date > year!.endsOn) fail('DATE_OUTSIDE_YEAR');
    if (
      c.subjectId &&
      (!cls?.subjectIds.includes(c.subjectId) ||
        !s.roster.academic.subjects.some(r => r.id === c.subjectId && !r.archived))
    )
      fail('INVALID_SUBJECT');
    if (
      s.sessions.some(
        r =>
          r.yearId === c.yearId &&
          r.classId === c.classId &&
          r.sectionId === c.sectionId &&
          r.subjectId === c.subjectId &&
          r.date === c.date
      )
    )
      fail('DUPLICATE_SESSION');
    if (!eligibleAttendance(s, c).length) fail('EMPTY_ROSTER');
  } else {
    const row = session as AttendanceSession;
    if (row.archived && c.action !== 'session.restore') fail('ENTITY_ARCHIVED');
    if (!row.archived && c.action === 'session.restore') fail('INVALID_TRANSITION');
    if (
      c.action === 'session.includeNew' &&
      !eligibleAttendance(s, row).some(e => !s.records.some(r => r.sessionId === row.id && r.enrollmentId === e.id))
    )
      fail('NO_NEW_STUDENTS');
    if (c.action === 'attendance.save')
      for (const r of c.records) {
        const record = s.records.find(g => g.sessionId === row.id && g.enrollmentId === r.enrollmentId);
        if (!record || !eligibleAttendance(s, row).some(e => e.id === r.enrollmentId)) fail('INVALID_RECORD');
        if (record?.version !== r.baseVersion) fail('VERSION_CONFLICT');
      }
  }
}
// Rate counts recorded opportunities: late is attended, excused and leave are excluded; unmarked is never absent.
export function attendanceStats(records: Pick<AttendanceRecord, 'status'>[]) {
  const counts = {present: 0, absent: 0, late: 0, excused: 0, leave: 0, unmarked: 0};
  for (const r of records) counts[r.status ?? 'unmarked']++;
  const denominator = counts.present + counts.absent + counts.late;
  return {...counts, rate: denominator ? ((counts.present + counts.late) / denominator) * 100 : null};
}
export function attendancePeriod(
  s: AttendanceSnapshot,
  filter: {
    yearId: string;
    classId: string;
    sectionId: string;
    subjectId: string | null;
    from: string;
    to: string;
    allSubjects?: boolean;
  }
) {
  const ids = new Set(
    s.sessions
      .filter(
        r =>
          !r.archived &&
          r.yearId === filter.yearId &&
          r.classId === filter.classId &&
          r.sectionId === filter.sectionId &&
          (filter.allSubjects || r.subjectId === filter.subjectId) &&
          r.date >= filter.from &&
          r.date <= filter.to
      )
      .map(r => r.id)
  );
  return s.records.filter(r => ids.has(r.sessionId));
}
