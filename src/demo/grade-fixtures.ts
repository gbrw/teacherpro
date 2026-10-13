import {createDemoStudents} from './student-fixtures';
import type {GradeBook, GradeColumn, GradeSnapshot} from '@/domain/grades';
export function createDemoGrades(): GradeSnapshot {
  const roster = createDemoStudents();
  roster.academic.classes[1].subjectIds = [roster.academic.subjects[0].id];
  const books: GradeBook[] = [],
    columns: GradeColumn[] = [],
    cells: GradeSnapshot['cells'] = [];
  for (const [index, cls] of [roster.academic.classes[0], roster.academic.classes[2]].entries()) {
    const id = `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
    const kinds = ['first_term', 'mid_year', 'second_term', 'final_exam'] as const;
    const group = kinds.map((kind, i) => ({
      id: `60000000-0000-4000-8000-${String(index * 10 + i + 1).padStart(12, '0')}`,
      bookId: id,
      name: kind,
      kind,
      maxScore: 100,
      enabled: true,
      archived: false,
      sortOrder: i,
      version: 1,
    }));
    columns.push(...group);
    // Daily kinds for the dated daily sheet.
    for (const [i, [name, kind]] of (
      [
        ['واجب يومي', 'homework'],
        ['نشاط', 'activity'],
        ['شفهي', 'oral'],
      ] as const
    ).entries())
      columns.push({
        id: `61000000-0000-4000-8000-${String(index * 10 + i + 1).padStart(12, '0')}`,
        bookId: id,
        name,
        kind,
        maxScore: 10,
        enabled: true,
        archived: false,
        sortOrder: 4 + i,
        version: 1,
      });
    books.push({
      id,
      yearId: cls.yearId,
      classId: cls.id,
      subjectId: cls.subjectIds[0],
      version: 1,
      policy: {
        annualIds: group.slice(0, 3).map(c => c.id),
        annualWeights: [1, 1, 1],
        examId: group[3].id,
        annualWeight: 1,
        examWeight: 1,
        missing: 'incomplete',
        rounding: 'half_up',
        decimals: 2,
        passingScore: 50,
        passBasis: 'rounded',
      },
    });
    for (const [eIndex, e] of roster.enrollments.filter(e => e.classId === cls.id).entries())
      for (const [cIndex, c] of group.entries()) {
        if (index === 0 && eIndex === 3 && cIndex === 3) continue;
        cells.push({
          enrollmentId: e.id,
          columnId: c.id,
          bookId: id,
          score: index === 0 ? [80, 70, 90, 85][cIndex] - eIndex * 12 : 75 + cIndex * 2,
          version: 1,
        });
      }
  }
  return {roster, books, columns, cells};
}
