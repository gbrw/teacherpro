import {describe, expect, it} from 'vitest';
import {authorityBlock, ministryBlock} from '@/domain/school-authority';
import {fillPlaceholders, officialLayoutFor} from '@/domain/report-layout';
import type {ReportDocument} from '@/domain/reports';
const doc = (authority?: string): ReportDocument => ({
  title: 'سجل درجات المدرسين',
  metadata: [['المدرسة', 'مدرسة النور']],
  header: '',
  footer: '',
  teacher: '',
  signature: '',
  orientation: 'landscape',
  generatedAt: '2026-11-01T08:00:00Z',
  authority,
  tables: [],
  metrics: [],
  notes: [],
});
describe('the school authority header', () => {
  it('names the endowment of Islamic schools and keeps the ministry for the others', () => {
    expect(authorityBlock({authority: 'ministry', directorate: ''})).toBe(ministryBlock);
    expect(authorityBlock({authority: 'sunni', directorate: ''})).toContain('ديوان الوقف السني');
    expect(authorityBlock({authority: 'shia', directorate: 'دائرة التعليم الديني'})).toBe(
      'جمهورية العراق\nديوان الوقف الشيعي\nدائرة التعليم الديني'
    );
  });
  it('fills the official layout with the school authority', () => {
    const header = officialLayoutFor('grades').headerRight;
    expect(fillPlaceholders(header, doc())).toContain('وزارة التربية');
    const islamic = fillPlaceholders(header, doc(authorityBlock({authority: 'sunni', directorate: ''})));
    expect(islamic).toContain('ديوان الوقف السني');
    expect(islamic).not.toContain('وزارة التربية');
    expect(islamic).toContain('مدرسة النور');
  });
  it('replaces the ministry block of templates saved before the setting existed', () => {
    const saved = `${ministryBlock}\n{المدرسة}`;
    expect(fillPlaceholders(saved, doc(authorityBlock({authority: 'shia', directorate: ''})))).toMatch(
      /^جمهورية العراق\nديوان الوقف الشيعي/
    );
  });
});
