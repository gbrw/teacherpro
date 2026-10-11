import type {AcademicSnapshot} from './academic';
// Header defaults for a new exam: the school, the current year's classes and the workspace's subjects.
export function examDefaults(a: AcademicSnapshot) {
  const year = a.years.find(y => y.isCurrent) ?? a.years[0];
  return {
    school: a.workspace.schoolName,
    year: year?.name ?? '',
    classes: a.classes.filter(c => c.yearId === year?.id && !c.archived).map(c => c.name),
    subjects: a.subjects.filter(s => !s.archived).map(s => s.name),
  };
}
