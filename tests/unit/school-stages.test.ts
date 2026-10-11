import {describe, it, expect} from 'vitest';
import {catalog, catalogFor, groupByStage, stageOf} from '@/domain/school-stages';

describe('Iraqi school stages', () => {
  it('builds the ladder: six primary, three intermediate, and four branches for each preparatory grade', () => {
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
    const prep = catalog.filter(c => c.stage === 'preparatory');
    expect(prep).toHaveLength(12);
    expect(prep.slice(0, 4).map(c => c.name)).toEqual([
      'الرابع العلمي',
      'الرابع الأدبي',
      'الرابع المهني',
      'الرابع الإسلامي',
    ]);
    expect(new Set(catalog.map(c => c.name)).size).toBe(catalog.length);
    expect(catalog.every(c => c.subjects.length > 0 && new Set(c.subjects).size === c.subjects.length)).toBe(true);
  });
  it('a secondary school offers intermediate and the chosen preparatory branches only', () => {
    const names = catalogFor('secondary', ['scientific', 'islamic']).map(c => c.name);
    expect(names).toContain('الثالث المتوسط');
    expect(names).toContain('السادس الإسلامي');
    expect(names).not.toContain('الرابع الأدبي');
    expect(names).not.toContain('الأول الابتدائي');
    expect(catalogFor('primary', []).map(c => c.stage)).toEqual(Array(6).fill('primary'));
  });
  it('recognizes stages in names teachers type and groups in ladder order', () => {
    expect(stageOf('الصف الثالث الابتدائي')).toBe('primary');
    expect(stageOf('اول متوسط')).toBe('intermediate');
    expect(stageOf('الخامس الاعدادي العلمي')).toBe('preparatory');
    expect(stageOf('السادس الإسلامي')).toBe('preparatory');
    expect(stageOf('الأول')).toBeNull();
    const groups = groupByStage(['الرابع العلمي', 'صف التقوية', 'الأول المتوسط', 'الثاني الابتدائي'], n => n);
    expect(groups.map(g => [g.label, g.items])).toEqual([
      ['المرحلة الابتدائية', ['الثاني الابتدائي']],
      ['المرحلة المتوسطة', ['الأول المتوسط']],
      ['المرحلة الإعدادية', ['الرابع العلمي']],
      ['صفوف أخرى', ['صف التقوية']],
    ]);
  });
});
