import {
  requireAttendanceAction,
  eligibleAttendance,
  type AttendanceCommand,
  type AttendanceSnapshot,
} from '@/domain/attendance';
export function applyDemoAttendance(initial: AttendanceSnapshot, c: AttendanceCommand) {
  requireAttendanceAction(initial, c);
  const s = structuredClone(initial);
  if (c.action === 'session.create') {
    const session = {
      id: c.sessionId ?? crypto.randomUUID(),
      yearId: c.yearId,
      classId: c.classId,
      sectionId: c.sectionId,
      subjectId: c.subjectId,
      date: c.date,
      version: 1,
      archived: false,
    };
    s.sessions.push(session);
    for (const e of eligibleAttendance(s, session))
      s.records.push({
        sessionId: session.id,
        enrollmentId: e.id,
        status: c.defaultPresent ? 'present' : null,
        notes: '',
        version: 1,
      });
  } else if (c.action === 'attendance.save')
    for (const row of c.records) {
      const record = s.records.find(r => r.sessionId === c.sessionId && r.enrollmentId === row.enrollmentId)!;
      Object.assign(record, {status: row.status, notes: row.notes, version: record.version + 1});
    }
  else {
    const session = s.sessions.find(r => r.id === c.targetId)!;
    if (c.action === 'session.includeNew')
      for (const e of eligibleAttendance(s, session)) {
        if (!s.records.some(r => r.sessionId === session.id && r.enrollmentId === e.id))
          s.records.push({sessionId: session.id, enrollmentId: e.id, status: null, notes: '', version: 1});
      }
    else session.archived = c.action === 'session.archive';
    session.version++;
  }
  s.roster.academic.workspace.version++;
  return s;
}
