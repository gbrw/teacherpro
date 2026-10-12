import {createDemoGrades} from './grade-fixtures';
import {createDemoAttendance} from './attendance-fixtures';
import type {PromotionSnapshot} from '@/domain/promotion';
// withTargetYear: an empty next year prepared by hand (the old per-section promotion needs one; the one-button new
// year creates it itself).
export function createDemoPromotion(withTargetYear = true): PromotionSnapshot {
  const grades = createDemoGrades();
  const a = grades.roster.academic;
  const yearId = '80000000-0000-4000-8000-000000000001';
  if (withTargetYear)
    a.years.push({
      id: yearId,
      name: '2027–2028',
      startsOn: '2027-09-01',
      endsOn: '2028-06-30',
      status: 'open',
      isCurrent: false,
      version: 1,
    });
  for (const [i, name] of (withTargetYear ? ['الثاني', 'الأول'] : []).entries()) {
    const classId = `80000000-0000-4000-8000-00000000000${i + 2}`;
    a.classes.push({
      id: classId,
      yearId,
      name,
      sortOrder: i,
      archived: false,
      version: 1,
      subjectIds: [a.subjects[0].id],
    });
    a.sections.push({
      id: `80000000-0000-4000-8000-00000000000${i + 4}`,
      yearId,
      classId,
      name: 'أ',
      sortOrder: 0,
      archived: false,
      version: 1,
    });
  }
  const mohammed = grades.roster.enrollments.find(
    e => e.studentId === grades.roster.students[2].id && e.yearId === a.years[0].id
  )!;
  for (const c of grades.cells) if (c.enrollmentId === mohammed.id) c.score = 40;
  // Failed in the first round (40) and again in the second round (30): (40+30)/2 = 35, so the year is failed.
  const book = grades.books[0];
  const second = {
    id: '60000000-0000-4000-8000-000000000099',
    bookId: book.id,
    name: 'second_round',
    kind: 'second_round' as const,
    maxScore: 100,
    enabled: true,
    archived: false,
    sortOrder: 4,
    version: 1,
  };
  grades.columns.push(second);
  grades.cells.push({enrollmentId: mohammed.id, columnId: second.id, bookId: book.id, score: 30, version: 1});
  const attendance = createDemoAttendance();
  attendance.roster = grades.roster;
  return {grades, attendance, batches: [], records: [], enabled: true};
}
