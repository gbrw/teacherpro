import {requireGradeAction, type GradeSnapshot, type GradeCommand, gradeKinds} from '@/domain/grades';
import {AcademicError} from '@/domain/academic';
export function applyDemoGrades(initial: GradeSnapshot, c: GradeCommand): GradeSnapshot {
  requireGradeAction(initial, c);
  const s = structuredClone(initial);
  const col = 'targetId' in c ? s.columns.find(r => r.id === c.targetId) : undefined;
  if (c.action === 'book.create') {
    const id = crypto.randomUUID();
    const cols = gradeKinds
      .filter(k => ['first_term', 'mid_year', 'second_term', 'final_exam'].includes(k))
      .map((kind, i) => ({
        id: crypto.randomUUID(),
        bookId: id,
        name: kind,
        kind,
        maxScore: 100,
        enabled: true,
        archived: false,
        sortOrder: i,
        version: 1,
      }));
    s.columns.push(...cols);
    s.books.push({
      id,
      yearId: c.yearId,
      classId: c.classId,
      subjectId: c.subjectId,
      version: 2,
      policy: {
        annualIds: cols.slice(0, 3).map(r => r.id),
        annualWeights: [1, 1, 1],
        examId: cols[3].id,
        annualWeight: 1,
        examWeight: 1,
        missing: 'incomplete',
        rounding: 'half_up',
        decimals: 2,
        passingScore: 50,
        passBasis: 'rounded',
      },
    });
  }
  if (c.action === 'column.create')
    s.columns.push({
      id: crypto.randomUUID(),
      bookId: c.bookId,
      name: c.name,
      kind: c.kind,
      maxScore: c.maxScore,
      enabled: true,
      archived: false,
      sortOrder: Math.max(-1, ...s.columns.filter(r => r.bookId === c.bookId).map(r => r.sortOrder)) + 1,
      version: 1,
    });
  if (c.action === 'column.update')
    Object.assign(col!, {name: c.name, kind: c.kind, maxScore: c.maxScore, enabled: c.enabled});
  if (c.action === 'column.archive') col!.archived = true;
  if (c.action === 'column.restore') col!.archived = false;
  if (c.action === 'column.move') {
    const list = s.columns
      .filter(r => r.bookId === col!.bookId && !r.archived)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const i = list.findIndex(r => r.id === col!.id),
      other = list[i + (c.direction === 'up' ? -1 : 1)];
    if (!other) throw new AcademicError('INVALID_TRANSITION');
    [col!.sortOrder, other.sortOrder] = [other.sortOrder, col!.sortOrder];
    other.version++;
  }
  if (col) col.version++;
  if (c.action === 'policy.update') {
    const b = s.books.find(r => r.id === c.targetId)!;
    b.policy = c.policy;
    b.version++;
  }
  if (c.action === 'grades.save')
    for (const r of c.cells) {
      const stored = s.cells.find(g => g.enrollmentId === r.enrollmentId && g.columnId === r.columnId);
      if (stored) {
        stored.score = r.score;
        stored.version++;
      } else s.cells.push({...r, bookId: c.bookId, version: 1});
    }
  s.roster.academic.workspace.version++;
  return s;
}
