import {attendanceStats} from './attendance';
import {gradeScale, studentOverall} from './grades';
import type {ReportSnapshot} from './reports';

// The statistics page: how a year (or one class) is going, apart from the official reports.
// Results follow the grade sheet exactly (studentOverall: exemption, scale), attendance follows the register.
export type SubjectStat = {
  classId: string;
  className: string;
  subject: string;
  students: number;
  passed: number;
  failed: number;
  incomplete: number;
  rate: number | null;
  average: number | null;
  scale: number;
};
export type ClassStat = {
  classId: string;
  name: string;
  students: number;
  passed: number;
  failed: number;
  incomplete: number;
  rate: number | null;
  attendance: number | null;
};
export type Stats = {
  students: number;
  passRate: number | null;
  // What the pass rate is made of: passed students out of completed results, and those still incomplete.
  passed: number;
  decided: number;
  incomplete: number;
  attendanceRate: number | null;
  absences: number;
  classes: ClassStat[];
  subjects: SubjectStat[];
  months: {month: string; rate: number | null; absent: number}[];
};
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 10000) / 100 : null);
const mean = (v: number[]) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null);

export function buildStats(s: ReportSnapshot, yearId: string, classId: string | null): Stats {
  const g = s.grades,
    a = g.roster.academic;
  const classes = a.classes
    .filter(c => c.yearId === yearId && !c.archived && (!classId || c.id === classId))
    .sort((x, y) => x.sortOrder - y.sortOrder);
  const active = g.roster.enrollments.filter(
    e =>
      e.yearId === yearId &&
      e.status === 'active' &&
      classes.some(c => c.id === e.classId) &&
      !g.roster.students.find(st => st.id === e.studentId)?.archived
  );
  const overall = new Map(active.map(e => [e.id, studentOverall(g, e)]));
  const sessions = s.attendance.sessions.filter(
    r => !r.archived && r.yearId === yearId && classes.some(c => c.id === r.classId)
  );
  const sessionIds = new Set(sessions.map(r => r.id));
  const ids = new Set(active.map(e => e.id));
  const records = s.attendance.records.filter(r => sessionIds.has(r.sessionId) && ids.has(r.enrollmentId));
  const classStats: ClassStat[] = classes.map(c => {
    const list = active.filter(e => e.classId === c.id);
    const statuses = list.map(e => overall.get(e.id)!.status);
    const passed = statuses.filter(v => v === 'passed').length,
      failed = statuses.filter(v => v === 'failed' || v === 'second_round').length;
    const own = new Set(list.map(e => e.id));
    return {
      classId: c.id,
      name: c.name,
      students: list.length,
      passed,
      failed,
      incomplete: list.length - passed - failed,
      rate: percent(passed, passed + failed),
      attendance: attendanceStats(records.filter(r => own.has(r.enrollmentId))).rate,
    };
  });
  const subjects: SubjectStat[] = [];
  for (const c of classes)
    for (const subjectId of c.subjectIds) {
      const list = active.filter(e => e.classId === c.id);
      const results = list.map(e => overall.get(e.id)!.subjects.find(r => r.subjectId === subjectId)?.result ?? null);
      const book = g.books.find(b => b.yearId === yearId && b.classId === c.id && b.subjectId === subjectId);
      if (!book) continue;
      const passed = results.filter(r => r?.effectivePassed === true).length,
        failed = results.filter(r => r?.effectivePassed === false).length;
      const grades = results.flatMap(r => (r?.effectiveGrade == null ? [] : [r.effectiveGrade]));
      subjects.push({
        classId: c.id,
        className: c.name,
        subject: a.subjects.find(x => x.id === subjectId)?.name ?? '',
        students: list.length,
        passed,
        failed,
        incomplete: list.length - passed - failed,
        rate: percent(passed, passed + failed),
        average: mean(grades),
        scale: gradeScale(c.name),
      });
    }
  const months = [...new Set(sessions.map(r => r.date.slice(0, 7)))].sort().map(month => {
    const own = new Set(sessions.filter(r => r.date.startsWith(month)).map(r => r.id));
    const t = attendanceStats(records.filter(r => own.has(r.sessionId)));
    return {month, rate: t.rate, absent: t.absent};
  });
  const passed = classStats.reduce((n, c) => n + c.passed, 0),
    failed = classStats.reduce((n, c) => n + c.failed, 0);
  const all = attendanceStats(records);
  return {
    students: active.length,
    passRate: percent(passed, passed + failed),
    passed,
    decided: passed + failed,
    incomplete: classStats.reduce((n, c) => n + c.incomplete, 0),
    attendanceRate: all.rate,
    absences: all.absent,
    classes: classStats,
    subjects,
    months,
  };
}
