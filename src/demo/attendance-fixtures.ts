import {createDemoStudents} from './student-fixtures';
import type {AttendanceSnapshot, AttendanceStatus} from '@/domain/attendance';
export function createDemoAttendance(): AttendanceSnapshot {
  const roster = createDemoStudents();
  const sessions: AttendanceSnapshot['sessions'] = [],
    records: AttendanceSnapshot['records'] = [];
  for (const [index, date] of ['2026-10-08', '2026-10-09', '2025-10-09'].entries()) {
    const historical = index === 2;
    const cls = roster.academic.classes[historical ? 2 : 0];
    const sec = roster.academic.sections[historical ? 2 : 0];
    const session = {
      id: `70000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      yearId: cls.yearId,
      classId: cls.id,
      sectionId: sec.id,
      subjectId: null,
      date,
      archived: false,
      version: 1,
    };
    sessions.push(session);
    for (const [i, e] of roster.enrollments.filter(e => e.sectionId === sec.id && e.yearId === cls.yearId).entries())
      records.push({
        sessionId: session.id,
        enrollmentId: e.id,
        status: (historical
          ? 'late'
          : index === 0
            ? ['present', 'absent'][i]
            : ['present', null][i]) as AttendanceStatus | null,
        notes: historical ? 'تأخر بعذر' : index === 0 && i === 1 ? 'غياب تجريبي' : '',
        version: 1,
      });
  }
  return {roster, sessions, records};
}
