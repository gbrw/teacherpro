import {describe, it, expect} from 'vitest';
import {createDemoExport} from '@/demo/export-fixtures';
import {serializeWorkspaceExport} from '@/lib/workspace-export';
describe('academic export', () => {
  it('includes historical years and separate relational records', () => {
    const value = createDemoExport(),
      parsed = JSON.parse(serializeWorkspaceExport(value));
    expect(parsed.demo).toBe(true);
    expect(parsed.data.academic_years.some((r: {status: string}) => r.status === 'closed')).toBe(true);
    expect(parsed.data.grades.length).toBeGreaterThan(0);
    expect(parsed.data.students).toHaveLength(8);
    expect(parsed.data).not.toHaveProperty('profiles');
  });
  it('refuses cross-workspace records', () => {
    const value = createDemoExport();
    value.data.students[0].workspace_id = 'foreign';
    expect(() => serializeWorkspaceExport(value)).toThrow('INVALID_EXPORT');
  });
  it('refuses missing tables and incorrect counts', () => {
    const value = createDemoExport();
    delete value.data.grades;
    expect(() => serializeWorkspaceExport(value)).toThrow('INVALID_EXPORT');
    const other = createDemoExport();
    other.recordCounts.students++;
    expect(() => serializeWorkspaceExport(other)).toThrow('INVALID_EXPORT');
  });
  it('preserves zero and null grades', () => {
    const value = createDemoExport();
    value.data.grades[0].score = 0;
    value.data.grades[1].score = null;
    const parsed = JSON.parse(serializeWorkspaceExport(value));
    expect(parsed.data.grades[0].score).toBe(0);
    expect(parsed.data.grades[1].score).toBeNull();
  });
  it('refuses oversized exports without truncation', () => {
    const value = createDemoExport();
    value.data.students[0].notes = 'x'.repeat(26214400);
    expect(() => serializeWorkspaceExport(value)).toThrow('EXPORT_LIMIT');
  });
});
