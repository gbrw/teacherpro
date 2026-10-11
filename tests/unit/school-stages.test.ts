import {describe, it, expect} from 'vitest';
import {
  catalog,
  catalogFor,
  groupByStage,
  stageOf,
  standardClassNames,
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
