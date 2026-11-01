import type {AcademicSnapshot} from './academic';
import {detectSubject, subjectKinds, type SubjectKind} from './exams';
// Header defaults for a new exam: the school, the current year's classes, the subjects the teacher set up, and for each
// class the subjects assigned to it (all of them when none were assigned).
export function examDefaults(a: AcademicSnapshot) {
  const year = a.years.find(y => y.isCurrent) ?? a.years[0];
  const subjects = a.subjects.filter(s => !s.archived);
  const classes = a.classes.filter(c => c.yearId === year?.id && !c.archived);
  const classSubjects = Object.fromEntries(
    classes.map(c => {
      const own = subjects.filter(s => c.subjectIds?.includes(s.id)).map(s => s.name);
      return [c.name, own.length ? own : subjects.map(s => s.name)];
    })
  );
  return {
    school: a.workspace.schoolName,
    year: year?.name ?? '',
    classes: classes.map(c => c.name),
    subjects: subjects.map(s => s.name),
    subjectRefs: subjects.map(s => ({id: s.id, name: s.name})),
    classSubjects,
  };
}
// The kinds of subject (for the paper's tools) among the subjects a teacher teaches; all kinds when none is recognised.
export function teacherSubjectKinds(subjects: string[]): SubjectKind[] {
  const found = new Set(subjects.map(n => detectSubject(`المادة: ${n}`)));
  const kinds = subjectKinds.filter(k => found.has(k));
  return kinds.length ? kinds : [...subjectKinds];
}
