import {ar} from '@/i18n/ar';
import type {ReportSnapshot} from './reports';
import type {GradeColumn} from './grades';

// Following up students: a short summary per student (absences, term grades), the list of students who need
// attention (many absences, or a term grade below the pass mark), and the WhatsApp message for a parent.
export const absenceLimit = 5;
const termKinds: GradeColumn['kind'][] = ['first_term', 'mid_year', 'second_term', 'final_exam'];
export type SubjectSummary = {subject: string; grades: {label: string; score: number; max: number}[]; low: boolean};
export type StudentSummary = {
  enrollmentId: string;
  studentId: string;
  name: string;
  phone: string;
  className: string;
  sectionName: string;
  absences: number;
  excused: number;
  leave: number;
  lastAbsences: string[];
  subjects: SubjectSummary[];
  reasons: ('absences' | 'low')[];
};
const columnLabel = (c: GradeColumn) => (c.name === c.kind ? ar.gradeKinds[c.kind] : c.name);
export function studentSummary(s: ReportSnapshot, enrollmentId: string): StudentSummary | null {
  const g = s.grades,
    a = g.roster.academic;
  const e = g.roster.enrollments.find(x => x.id === enrollmentId);
  const st = e && g.roster.students.find(x => x.id === e.studentId);
  if (!e || !st) return null;
  const cls = a.classes.find(c => c.id === e.classId);
  const sessions = new Map(
    s.attendance.sessions.filter(r => !r.archived && r.yearId === e.yearId).map(r => [r.id, r.date] as const)
  );
  const own = s.attendance.records.filter(r => r.enrollmentId === e.id && sessions.has(r.sessionId));
  const absentDays = own
    .filter(r => r.status === 'absent')
    .map(r => sessions.get(r.sessionId)!)
    .sort()
    .reverse();
  const subjects: SubjectSummary[] = [];
  for (const subjectId of cls?.subjectIds ?? []) {
    const book = g.books.find(b => b.yearId === e.yearId && b.classId === e.classId && b.subjectId === subjectId);
    if (!book) continue;
    const grades = g.columns
      .filter(c => c.bookId === book.id && !c.archived && c.enabled && termKinds.includes(c.kind))
      .sort((x, y) => termKinds.indexOf(x.kind) - termKinds.indexOf(y.kind))
      .flatMap(c => {
        const score = g.cells.find(v => v.bookId === book.id && v.enrollmentId === e.id && v.columnId === c.id)?.score;
        return score === null || score === undefined ? [] : [{label: columnLabel(c), score, max: c.maxScore}];
      });
    // Below the pass mark in any term grade entered so far.
    const low = grades.some(x => (x.score / x.max) * 100 < book.policy.passingScore);
    subjects.push({subject: a.subjects.find(x => x.id === subjectId)?.name ?? '', grades, low});
  }
  const reasons: StudentSummary['reasons'] = [];
  if (absentDays.length >= absenceLimit) reasons.push('absences');
  if (subjects.some(x => x.low)) reasons.push('low');
  return {
    enrollmentId: e.id,
    studentId: st.id,
    name: st.name,
    phone: st.phone ?? '',
    className: cls?.name ?? '',
    sectionName: a.sections.find(x => x.id === e.sectionId)?.name ?? '',
    absences: absentDays.length,
    excused: own.filter(r => r.status === 'excused').length,
    leave: own.filter(r => r.status === 'leave').length,
    lastAbsences: absentDays.slice(0, 5),
    subjects,
    reasons,
  };
}
// Students of a year (or one class) who need attention, those with both reasons first.
export function needsFollowUp(s: ReportSnapshot, yearId: string, classId: string | null) {
  return s.grades.roster.enrollments
    .filter(
      e =>
        e.yearId === yearId &&
        e.status === 'active' &&
        (!classId || e.classId === classId) &&
        !s.grades.roster.students.find(st => st.id === e.studentId)?.archived
    )
    .map(e => studentSummary(s, e.id))
    .filter((x): x is StudentSummary => !!x && x.reasons.length > 0)
    .sort(
      (x, y) => y.reasons.length - x.reasons.length || y.absences - x.absences || x.name.localeCompare(y.name, 'ar')
    );
}
const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}/${y}`;
};
// The message for the parent: who, absences (with the latest days), and the term grades of each subject.
export function parentMessage(x: StudentSummary, school: string, teacher: string) {
  const lines = [ar.followUp.greeting(x.name), ar.followUp.intro(school), ''];
  lines.push(
    x.absences
      ? `• ${ar.followUp.absenceLine(x.absences)}${x.lastAbsences.length ? ` (${ar.followUp.latest}: ${x.lastAbsences.map(day).join('، ')})` : ''}`
      : `• ${ar.followUp.noAbsences}`
  );
  const graded = x.subjects.filter(s => s.grades.length);
  if (graded.length) {
    lines.push(`• ${ar.followUp.grades}:`);
    for (const s of graded)
      lines.push(`   - ${s.subject}: ${s.grades.map(g => `${g.label} ${g.score}/${g.max}`).join('، ')}`);
  }
  lines.push('', ar.followUp.closing, teacher ? `${teacher} · ${school}` : school);
  return lines.join('\n');
}
// A WhatsApp link to the parent's number (Iraqi numbers written 07… become 9647…); null when there is no number.
export function whatsappTo(phone: string, text: string) {
  let digits = phone
    .replace(/[^\d+]/g, '')
    .replace(/^\+/, '')
    .replace(/^00/, '');
  if (/^07\d{9}$/.test(digits)) digits = '964' + digits.slice(1);
  if (!/^\d{8,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
