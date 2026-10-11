import {describe, it, expect} from 'vitest';
import {
  catalog,
  catalogFor,
  groupByStage,
  stageOf,
  standardClassNames,
  suggestedClasses,
  vocationalClasses,
} from '@/domain/school-stages';

describe('Iraqi school structure', () => {
  it('academic: six primary, three intermediate, and scientific/literary for each preparatory grade', () => {
    expect(catalog.filter(c => c.stage === 'primary').map(c => c.name)).toEqual([
      'الأول الابتدائي',
      'الثاني الابتدائي',
      'الثالث الابتدائي',
      'الرابع الابتدائي',
      'الخامس الابتدائي',
      'السادس الابتدائي',
    ]);
    expect(catalog.filter(c => c.stage === 'intermediate').map(c => c.name)).toEqual([
      'الأول المتوسط',
      'الثاني المتوسط',
      'الثالث المتوسط',
    ]);
    expect(catalog.filter(c => c.stage === 'preparatory').map(c => c.name)).toEqual([
      'الرابع العلمي',
      'الرابع الأدبي',
      'الخامس العلمي',
      'الخامس الأدبي',
      'السادس العلمي',
      'السادس الأدبي',
    ]);
    expect(new Set(standardClassNames).size).toBe(standardClassNames.length);
    expect(catalog.every(c => c.subjects.length > 0 && new Set(c.subjects).size === c.subjects.length)).toBe(true);
  });
  it('Islamic education runs from the first to the sixth grade', () => {
    expect(catalogFor('islamic', []).map(c => c.name)).toEqual([
      'الأول الإسلامي',
      'الثاني الإسلامي',
      'الثالث الإسلامي',
      'الرابع الإسلامي',
      'الخامس الإسلامي',
      'السادس الإسلامي',
    ]);
    expect(catalogFor('islamic', [])[0].subjects).toContain('القرآن الكريم');
  });
  it('vocational education has three grades in each chosen department, typed departments included', () => {
    expect(catalogFor('vocational', [], ['الكهرباء', 'تجميع وصيانة الحاسوب']).map(c => c.name)).toEqual([
      'الأول المهني · الكهرباء',
      'الثاني المهني · الكهرباء',
      'الثالث المهني · الكهرباء',
      'الأول المهني · تجميع وصيانة الحاسوب',
      'الثاني المهني · تجميع وصيانة الحاسوب',
      'الثالث المهني · تجميع وصيانة الحاسوب',
    ]);
    // Vocational classes offer only the basic subjects; specialty subjects are typed by the teacher.
    expect(vocationalClasses('المحاسبة')[0].subjects).toEqual([
      'التربية الإسلامية',
      'اللغة العربية',
      'اللغة الإنكليزية',
      'الرياضيات',
    ]);
  });
  it('a secondary school offers intermediate and the chosen preparatory branches only', () => {
    const names = catalogFor('secondary', ['scientific']).map(c => c.name);
    expect(names).toContain('الثالث المتوسط');
    expect(names).toContain('السادس العلمي');
    expect(names).not.toContain('الرابع الأدبي');
    expect(names).not.toContain('الأول الابتدائي');
    expect(names).not.toContain('الأول الإسلامي');
  });
  it('recognizes stages in names teachers type and groups them in order', () => {
    expect(stageOf('الصف الثالث الابتدائي')).toBe('primary');
    expect(stageOf('اول متوسط')).toBe('intermediate');
    expect(stageOf('الخامس الاعدادي العلمي')).toBe('preparatory');
    expect(stageOf('الثاني مهني كهرباء')).toBe('vocational');
    expect(stageOf('الرابع الإسلامي')).toBe('islamic');
    expect(stageOf('الأول')).toBeNull();
    const groups = groupByStage(
      ['الأول الإسلامي', 'الرابع العلمي', 'صف التقوية', 'الأول المهني · الكهرباء', 'الأول المتوسط', 'الثاني الابتدائي'],
      n => n
    );
    expect(groups.map(g => g.label)).toEqual([
      'المرحلة الابتدائية',
      'المرحلة المتوسطة',
      'المرحلة الإعدادية',
      'التعليم المهني',
      'التعليم الإسلامي',
      'صفوف أخرى',
    ]);
  });
});
describe('classes offered when adding a class later', () => {
  const names = (list: {name: string}[]) => list.map(c => c.name);
  it('a primary school sees only the primary classes it has not added', () => {
    const offered = names(suggestedClasses(['الأول الابتدائي', 'الثاني الابتدائي']));
    expect(offered).toEqual(['الثالث الابتدائي', 'الرابع الابتدائي', 'الخامس الابتدائي', 'السادس الابتدائي']);
  });
  it('keeps to the branches and departments the school already teaches', () => {
    const prep = names(suggestedClasses(['الرابع العلمي']));
    expect(prep).toContain('السادس العلمي');
    expect(prep).not.toContain('الرابع الأدبي');
    expect(prep).not.toContain('الأول المتوسط');
    const voc = names(suggestedClasses(['الأول المهني · الكهرباء', 'الأول المهني · الطباعة']));
    expect(voc).toEqual([
      'الثاني المهني · الكهرباء',
      'الثالث المهني · الكهرباء',
      'الثاني المهني · الطباعة',
      'الثالث المهني · الطباعة',
    ]);
  });
  it('offers everything when the school has no recognizable classes or asks for all stages', () => {
    expect(suggestedClasses([]).length).toBe(standardClassNames.length);
    expect(names(suggestedClasses(['الأول الابتدائي'], true))).toContain('الرابع العلمي');
    expect(suggestedClasses(['صف التقوية']).length).toBe(standardClassNames.length);
  });
});
