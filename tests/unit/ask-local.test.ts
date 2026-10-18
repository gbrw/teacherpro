import {describe, expect, it} from 'vitest';
import {localPlan} from '@/domain/ask-local';
import {askPlanSchema, maskStudentNames} from '@/domain/ask';

const ctx = {
  today: '2026-10-18',
  classes: [
    {name: 'الأول المتوسط', sections: ['أ', 'ب']},
    {name: 'الثاني المتوسط', sections: ['أ']},
  ],
  subjects: ['الأحياء', 'الرياضيات', 'اللغة العربية'],
};
const plan = (q: string) => {
  const p = localPlan(q, ctx);
  if (p) askPlanSchema.parse(p);
  return p;
};
const where = (q: string) => Object.fromEntries((plan(q)?.where ?? []).map(c => [c.field, c.value]));
describe('ask Masar: questions answered at once, without the AI', () => {
  it('«عدد الناجحين بالشهر الأول مادة الأحياء الأول متوسط»: the first monthly exam of biology', () => {
    const q = 'اريد عدد الناجحين بالشهر الاول مادة الأحياء الاول متوسط';
    expect(plan(q)?.dataset).toBe('dated');
    expect(where(q)).toMatchObject({
      kind: 'شهري',
      monthOrder: 'الشهر الأول',
      term: 'الفصل الأول',
      subject: 'الأحياء',
      class: 'الأول المتوسط',
      passed: 'ناجح',
    });
    expect(plan(q)?.metrics?.[0]).toMatchObject({fn: 'count', as: 'عدد الناجحين'});
  });
  it('absences this month, with a threshold, in one section', () => {
    const p = plan('منو غاب اكثر من 3 ايام هذا الشهر بالثاني أ');
    expect(p?.dataset).toBe('attendance');
    expect(where('منو غاب اكثر من 3 ايام هذا الشهر بالثاني أ')).toMatchObject({
      status: 'غائب',
      date: '2026-10-01',
      class: 'الثاني المتوسط',
      section: 'أ',
    });
    expect(p?.having).toEqual([{field: 'أيام الغياب', op: 'gt', value: 3}]);
  });
  it('today, and «كم يوم» is not today', () => {
    expect(where('منو غابوا اليوم')).toMatchObject({date: '2026-10-18'});
    expect(plan('كم يوم غاب الطلاب')?.dataset).toBe('students');
  });
  it('a calendar month', () => {
    const p = plan('غياب شهر تشرين الأول');
    expect(p?.where).toContainEqual({field: 'date', op: 'gte', value: '2026-10-01'});
    expect(p?.where).toContainEqual({field: 'date', op: 'lte', value: '2026-10-31'});
  });
  it('the average of a subject in a class', () => {
    const p = plan('شكد معدل الرياضيات للاول متوسط');
    expect(p?.dataset).toBe('results');
    expect(where('شكد معدل الرياضيات للاول متوسط')).toMatchObject({subject: 'الرياضيات', class: 'الأول المتوسط'});
  });
  it('a student’s grades in one column (names are masked first)', () => {
    const masked = maskStudentNames('درجات علي حسن بنصف السنة', [{id: 'x', name: 'علي حسن'}]).masked;
    expect(masked).toContain('STU1');
    expect(where(masked)).toMatchObject({kind: 'نصف السنة', student: ['STU1']});
  });
  it('counts, lists and the failing students', () => {
    expect(plan('كم طالب بالثاني متوسط')?.metrics?.[0].as).toBe('عدد الطلاب');
    expect(plan('اعرض طلاب الاول المتوسط ب')?.select).toContain('student');
    expect(where('الطلاب الراسبين')).toMatchObject({result: 'راسب'});
    expect(plan('جهز رسائل لاولياء امور الراسبين')?.message).toBe(true);
    expect(plan('اعلى الطلاب معدلا')?.sort?.[0]).toEqual({field: 'average', dir: 'desc'});
  });
  it('leaves how-to questions, changes and anything unclear to the AI', () => {
    for (const q of ['كيف اضيف طالب', 'سجل علي غائب', 'خذني للتقارير', 'شنو الطقس اليوم', 'مرحبا'])
      expect(plan(q), q).toBeNull();
  });
});
