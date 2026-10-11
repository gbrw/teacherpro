import {describe, it, expect} from 'vitest';
import {
  addNames,
  academicErrors,
  allSubjects,
  defaultSchoolYear,
  subjectRules,
  sectionRules,
} from '@/domain/onboarding-builder';
import {onboardingSchema} from '@/domain/validation';
describe('onboarding list builder', () => {
  it('adds one name, or several pasted with Arabic or English commas or new lines, normalizing spaces', () => {
    expect(addNames([], '  الرياضيات  ', subjectRules)).toEqual({list: ['الرياضيات'], error: ''});
    expect(addNames(['الرياضيات'], 'العربية، الإنجليزية,  الفيزياء\nالكيمياء', subjectRules).list).toEqual([
      'الرياضيات',
      'العربية',
      'الإنجليزية',
      'الفيزياء',
      'الكيمياء',
    ]);
    expect(addNames([], 'التربية   الإسلامية', subjectRules).list).toEqual(['التربية الإسلامية']);
  });
  it('explains duplicates, short names, empty input and limits without changing the list', () => {
    expect(addNames(['الرياضيات'], 'الرياضيات ', subjectRules)).toMatchObject({
      list: ['الرياضيات'],
      error: '«الرياضيات» مضاف بالفعل.',
    });
    expect(addNames([], 'أ', subjectRules).error).toContain('قصير');
    expect(addNames([], 'أ', sectionRules)).toEqual({list: ['أ'], error: ''});
    expect(addNames([], '  ', subjectRules).error).toContain('اكتب');
    expect(
      addNames(
        Array.from({length: 30}, (_, i) => `مادة ${i}`),
        'جديدة',
        subjectRules
      ).error
    ).toContain('الحد الأقصى');
  });
  it('defaults to the current Iraqi school year', () => {
    expect(defaultSchoolYear(new Date('2026-10-11T12:00:00'))).toEqual({
      yearName: '2026–2027',
      startsOn: '2026-09-01',
      endsOn: '2027-06-30',
    });
    expect(defaultSchoolYear(new Date('2027-03-01T12:00:00')).startsOn).toBe('2026-09-01');
  });
  it('reports each field precisely and a valid draft passes the server schema', () => {
    const draft = {
      ...defaultSchoolYear(new Date('2026-10-11T12:00:00')),
      passingScore: '50',
      subjects: ['الرياضيات'],
      classes: [{name: 'الأول', sections: ['أ', 'ب'], subjects: ['الرياضيات']}],
    };
    expect(academicErrors(draft)).toEqual({});
    expect(academicErrors({...draft, endsOn: '2026-08-01'}).endsOn).toContain('بعد');
    expect(academicErrors({...draft, subjects: [], classes: []})).toMatchObject({
      subjects: expect.any(String),
      classes: expect.any(String),
    });
    expect(academicErrors({...draft, classes: [{name: 'الأول', sections: [], subjects: []}]}).classes).toContain(
      'الأول'
    );
    // Every class needs at least one subject the teacher teaches there.
    expect(
      academicErrors({
        ...draft,
        classes: [...draft.classes, {name: 'الثاني', sections: ['أ'], subjects: []}],
      }).subjects
    ).toContain('الثاني');
    expect(academicErrors({...draft, passingScore: '150'}).passingScore).toBeDefined();
    expect(
      onboardingSchema.safeParse({
        operationId: crypto.randomUUID(),
        fullName: 'أحمد علي',
        schoolName: 'مدرسة النور',
        workspaceName: 'صفوفي',
        ...draft,
        passingScore: 50,
      }).success
    ).toBe(true);
  });
});
describe('onboarding by school stage', () => {
  it('rejects class subjects that are not workspace subjects and allows up to 60 subjects', () => {
    const base = {
      operationId: crypto.randomUUID(),
      fullName: 'أحمد علي',
      schoolName: 'مدرسة النور',
      workspaceName: 'صفوفي',
      ...defaultSchoolYear(new Date('2026-10-11T12:00:00')),
      passingScore: 50,
    };
    const subjects = Array.from({length: 60}, (_, i) => `مادة ${i + 1}`);
    expect(
      onboardingSchema.safeParse({
        ...base,
        subjects,
        classes: [{name: 'الرابع العلمي', sections: ['أ'], subjects: subjects.slice(0, 9)}],
      }).success
    ).toBe(true);
    expect(
      onboardingSchema.safeParse({
        ...base,
        subjects: ['الرياضيات'],
        classes: [{name: 'الأول', sections: ['أ'], subjects: ['الفيزياء']}],
      }).success
    ).toBe(false);
    expect(
      allSubjects([
        {name: 'أ', sections: ['أ'], subjects: ['س', 'ص']},
        {name: 'ب', sections: ['أ'], subjects: ['ص', 'ع']},
      ])
    ).toEqual(['س', 'ص', 'ع']);
  });
});
