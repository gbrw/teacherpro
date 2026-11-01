import {describe, expect, it} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {absenceLimit, needsFollowUp, parentMessage, studentSummary, whatsappTo} from '@/domain/follow-up';

describe('following up students', () => {
  it('lists students with many absences or a term grade below the pass mark', () => {
    const s = createDemoReports();
    const g = s.grades,
      year = g.roster.academic.years.find(y => y.isCurrent)!;
    const e = g.roster.enrollments.find(x => x.yearId === year.id && x.status === 'active')!;
    const session = s.attendance.sessions.find(r => r.classId === e.classId && r.yearId === year.id)!;
    for (let i = 0; i < absenceLimit; i++)
      s.attendance.records.push({
        ...s.attendance.records[0],
        sessionId: crypto.randomUUID(),
        enrollmentId: e.id,
        status: 'absent',
      });
    for (let i = 0; i < absenceLimit; i++)
      s.attendance.sessions.push({
        ...session,
        id: s.attendance.records.at(-1 - i)!.sessionId,
        date: `2026-10-0${i + 1}`,
      });
    const summary = studentSummary(s, e.id)!;
    expect(summary.absences).toBeGreaterThanOrEqual(absenceLimit);
    expect(summary.reasons).toContain('absences');
    expect(needsFollowUp(s, year.id, null).some(x => x.enrollmentId === e.id)).toBe(true);
    const message = parentMessage(summary, 'مدرسة المستقبل', 'أ. غيث');
    expect(message).toContain(summary.name);
    expect(message).toContain('عدد أيام الغياب');
    expect(message).toContain('مدرسة المستقبل');
  });
  it('turns Iraqi phone numbers into WhatsApp links', () => {
    expect(whatsappTo('0770 123 4567', 'مرحبا')).toBe(
      'https://wa.me/9647701234567?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7'
    );
    expect(whatsappTo('+964 770 123 4567', 'x')).toBe('https://wa.me/9647701234567?text=x');
    expect(whatsappTo('', 'x')).toBeNull();
  });
});
