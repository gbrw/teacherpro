import {createDemoReports} from './report-fixtures';
import {exportTables, type WorkspaceExport} from '@/lib/workspace-export';
export function createDemoExport(): WorkspaceExport {
  const {grades: g, attendance: a} = createDemoReports(),
    r = g.roster,
    w = r.academic.workspace;
  const data: WorkspaceExport['data'] = Object.fromEntries(exportTables.map(t => [t, []]));
  const aliases: Record<string, string> = {yearId: 'academic_year_id', bookId: 'book_id', date: 'session_date'};
  const convert = (rows: object[]) =>
    rows.map(row =>
      Object.fromEntries([
        ['workspace_id', w.id],
        ...Object.entries(row)
          .filter(([k]) => k !== 'subjectIds')
          .map(([k, v]) => [aliases[k] ?? k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), v]),
      ])
    );
  data.academic_years = convert(r.academic.years);
  data.subjects = convert(r.academic.subjects);
  data.classes = convert(r.academic.classes);
  data.sections = convert(r.academic.sections);
  data.students = convert(r.students);
  data.student_enrollments = convert(r.enrollments);
  data.grade_books = convert(g.books);
  data.grade_columns = convert(g.columns);
  data.grades = convert(g.cells);
  data.attendance_sessions = convert(a.sessions);
  data.attendance_records = convert(a.records);
  data.class_subjects = r.academic.classes.flatMap(c =>
    c.subjectIds.map(s => ({workspace_id: w.id, academic_year_id: c.yearId, class_id: c.id, subject_id: s}))
  );
  return {
    format: 'teacherpro-academic-export',
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    workspaceId: w.id,
    workspaceVersion: w.version,
    workspace: {id: w.id, name: w.name, school_name: w.schoolName},
    demo: true,
    recordCounts: Object.fromEntries(exportTables.map(t => [t, data[t].length])),
    data,
  };
}
