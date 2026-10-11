import type {StudentSnapshot} from './students';
export function studentCounts(s: StudentSnapshot) {
  const counts: Record<string, number> = {};
  const active = new Set(s.students.filter(r => !r.archived).map(r => r.id));
  for (const e of s.enrollments) {
    if (e.status === 'active' && active.has(e.studentId)) {
      counts[e.classId] = (counts[e.classId] ?? 0) + 1;
      counts[e.sectionId] = (counts[e.sectionId] ?? 0) + 1;
    }
  }
  return counts;
}
