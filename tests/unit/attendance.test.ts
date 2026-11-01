import {describe, it, expect} from 'vitest';
import {attendanceCommandSchema, attendanceStats, attendancePeriod, requireAttendanceAction} from '@/domain/attendance';
import {createDemoAttendance} from '@/demo/attendance-fixtures';
import {applyDemoAttendance} from '@/demo/attendance-reducer';
const cmd = (s: ReturnType<typeof createDemoAttendance>, extra: Record<string, unknown>) =>
  attendanceCommandSchema.parse({
    operationId: crypto.randomUUID(),
    workspaceId: s.roster.academic.workspace.id,
    workspaceVersion: s.roster.academic.workspace.version,
    ...extra,
  });
const create = (s: ReturnType<typeof createDemoAttendance>, extra: Record<string, unknown> = {}) =>
  cmd(s, {
    action: 'session.create',
    yearId: s.sessions[0].yearId,
    classId: s.sessions[0].classId,
    sectionId: s.sessions[0].sectionId,
    subjectId: null,
    date: '2026-10-10',
    defaultPresent: false,
    ...extra,
  });
describe('attendance rules and summaries', () => {
  it('keeps unmarked distinct from absent and excludes excused and leave from rate', () => {
    expect(
      attendanceStats(
        ['present', 'absent', 'late', 'excused', 'leave', null].map(status => ({
          status: status as 'present' | 'absent' | 'late' | 'excused' | 'leave' | null,
        }))
      )
    ).toEqual({present: 1, absent: 1, late: 1, excused: 1, leave: 1, unmarked: 1, rate: (2 / 3) * 100});
    expect(attendanceStats([{status: null}, {status: 'excused'}]).rate).toBeNull();
  });
  it('creates a frozen section roster without marking by default', () => {
    const s = createDemoAttendance(),
      next = applyDemoAttendance(s, create(s));
    const session = next.sessions.at(-1)!;
    expect(next.records.filter(r => r.sessionId === session.id)).toHaveLength(2);
    expect(next.records.filter(r => r.sessionId === session.id).every(r => r.status === null)).toBe(true);
    expect(s.sessions).toHaveLength(3);
  });
  it('requires an explicit choice for default present', () => {
    const s = createDemoAttendance(),
      next = applyDemoAttendance(s, create(s, {defaultPresent: true}));
    expect(next.records.filter(r => r.sessionId === next.sessions.at(-1)!.id).every(r => r.status === 'present')).toBe(
      true
    );
    expect(attendanceCommandSchema.safeParse({...create(s), defaultPresent: undefined}).success).toBe(false);
  });
  it('rejects duplicate daily scope including archives, invalid dates and unassigned subjects', () => {
    const s = createDemoAttendance();
    expect(() => requireAttendanceAction(s, create(s, {date: s.sessions[0].date}))).toThrow('DUPLICATE_SESSION');
    s.sessions[0].archived = true;
    expect(() => requireAttendanceAction(s, create(s, {date: s.sessions[0].date}))).toThrow('DUPLICATE_SESSION');
    expect(() => requireAttendanceAction(s, create(s, {date: '2028-01-01'}))).toThrow('DATE_OUTSIDE_YEAR');
    expect(attendanceCommandSchema.safeParse({...create(s), date: '2026-02-30'}).success).toBe(false);
    expect(() => requireAttendanceAction(s, create(s, {subjectId: s.roster.academic.subjects[1].id}))).toThrow(
      'INVALID_SUBJECT'
    );
  });
  it('denies scope spoof, expiration, closed years and stale workspace', () => {
    const s = createDemoAttendance();
    expect(() => requireAttendanceAction(s, create(s, {workspaceId: crypto.randomUUID()}))).toThrow('FORBIDDEN');
    expect(() => requireAttendanceAction(s, create(s, {workspaceVersion: 999}))).toThrow('VERSION_CONFLICT');
    s.roster.academic.workspace.subscriptionStatus = 'expired';
    expect(() => requireAttendanceAction(s, create(s))).toThrow('SUBSCRIPTION_READ_ONLY');
    s.roster.academic.workspace.subscriptionStatus = 'active';
    s.roster.academic.years[0].status = 'closed';
    expect(() => requireAttendanceAction(s, create(s))).toThrow('YEAR_CLOSED');
  });
  it('saves nullable status, notes and monotonic record versions', () => {
    const s = createDemoAttendance(),
      r = s.records[0];
    const next = applyDemoAttendance(
      s,
      cmd(s, {
        action: 'attendance.save',
        sessionId: r.sessionId,
        records: [{enrollmentId: r.enrollmentId, baseVersion: r.version, status: null, notes: 'ملاحظة'}],
      })
    );
    expect(next.records[0]).toMatchObject({status: null, notes: 'ملاحظة', version: 2});
  });
  it('rejects stale record versions, outside-section and inactive students', () => {
    const s = createDemoAttendance(),
      r = s.records[0];
    const save = (extra: Record<string, unknown>) =>
      cmd(s, {
        action: 'attendance.save',
        sessionId: r.sessionId,
        records: [{enrollmentId: r.enrollmentId, baseVersion: r.version, status: 'absent', notes: '', ...extra}],
      });
    expect(() => requireAttendanceAction(s, save({baseVersion: 9}))).toThrow('VERSION_CONFLICT');
    expect(() => requireAttendanceAction(s, save({enrollmentId: s.roster.enrollments[1].id}))).toThrow(
      'INVALID_RECORD'
    );
    s.roster.enrollments[0].status = 'withdrawn';
    expect(() => requireAttendanceAction(s, save({}))).toThrow('INVALID_RECORD');
  });
  it('validates duplicate records, note limit, unsupported states and actor fields', () => {
    const s = createDemoAttendance(),
      r = s.records[0],
      record = {enrollmentId: r.enrollmentId, baseVersion: 1, status: 'present', notes: ''};
    const input = {...create(s), action: 'attendance.save', sessionId: r.sessionId, records: [record]};
    for (const records of [[record, record], [{...record, notes: 'a'.repeat(501)}], [{...record, status: 'unknown'}]])
      expect(
        attendanceCommandSchema.safeParse({
          operationId: input.operationId,
          workspaceId: input.workspaceId,
          workspaceVersion: input.workspaceVersion,
          action: 'attendance.save',
          sessionId: r.sessionId,
          records,
        }).success
      ).toBe(false);
    expect(attendanceCommandSchema.safeParse({...create(s), actor: crypto.randomUUID()}).success).toBe(false);
  });
  it('adds new students explicitly without overwriting prior records', () => {
    const s = createDemoAttendance(),
      session = s.sessions[0];
    const e = {...s.roster.enrollments[0], id: crypto.randomUUID(), studentId: s.roster.students[1].id};
    s.roster.enrollments.push(e);
    const prior = structuredClone(s.records.filter(r => r.sessionId === session.id));
    const next = applyDemoAttendance(s, cmd(s, {action: 'session.includeNew', targetId: session.id, baseVersion: 1}));
    expect(next.records.filter(r => r.sessionId === session.id && r.enrollmentId !== e.id)).toEqual(prior);
    expect(next.records.find(r => r.enrollmentId === e.id)).toMatchObject({status: null, version: 1});
    expect(() =>
      requireAttendanceAction(next, cmd(next, {action: 'session.includeNew', targetId: session.id, baseVersion: 2}))
    ).toThrow('NO_NEW_STUDENTS');
  });
  it('archives without loss and restores session with optimistic version', () => {
    const s = createDemoAttendance(),
      session = s.sessions[0];
    let next = applyDemoAttendance(
      s,
      cmd(s, {action: 'session.archive', targetId: session.id, baseVersion: 1, reason: 'حفظ التاريخ'})
    );
    expect(next.records).toEqual(s.records);
    expect(() =>
      requireAttendanceAction(next, cmd(next, {action: 'session.restore', targetId: session.id, baseVersion: 1}))
    ).toThrow('VERSION_CONFLICT');
    next = applyDemoAttendance(next, cmd(next, {action: 'session.restore', targetId: session.id, baseVersion: 2}));
    expect(next.sessions[0]).toMatchObject({archived: false, version: 3});
  });
  it('period reports enforce scope, dates, subjects and archive exclusion', () => {
    const s = createDemoAttendance(),
      session = s.sessions[0];
    const filter = {
      yearId: session.yearId,
      classId: session.classId,
      sectionId: session.sectionId,
      subjectId: null,
      from: '2026-10-08',
      to: '2026-10-09',
    };
    expect(attendancePeriod(s, filter)).toHaveLength(4);
    s.sessions[0].archived = true;
    expect(attendancePeriod(s, filter)).toHaveLength(2);
    expect(attendancePeriod(s, {...filter, subjectId: s.roster.academic.subjects[0].id})).toHaveLength(0);
    expect(attendancePeriod(s, {...filter, from: '2026-10-09', to: '2026-10-09', allSubjects: true})).toHaveLength(2);
  });
  it('refuses empty rosters and archived placements', () => {
    const s = createDemoAttendance();
    s.roster.enrollments.forEach(e => (e.status = 'withdrawn'));
    expect(() => requireAttendanceAction(s, create(s))).toThrow('EMPTY_ROSTER');
    s.roster.academic.sections[0].archived = true;
    expect(() => requireAttendanceAction(s, create(s))).toThrow('INVALID_PLACEMENT');
  });
});
