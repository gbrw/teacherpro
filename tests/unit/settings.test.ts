import {describe, it, expect} from 'vitest';
import {settingsCommandSchema, applyDemoSettings, type SettingsSnapshot} from '@/domain/settings';
const initial: SettingsSnapshot = {
  workspace: {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'المساحة',
    schoolName: 'المدرسة',
    passingScore: 50,
    secondRoundMaxSubjects: 3,
    timezone: 'Asia/Baghdad',
    version: 1,
    role: 'owner',
    editable: true,
  },
  profile: {fullName: 'أحمد علي', version: 1},
};
const base = {
  workspaceId: initial.workspace.id,
  workspaceVersion: 1,
  operationId: '10000000-0000-4000-8000-000000000010',
};
const update = {
  ...base,
  action: 'workspace.update' as const,
  name: 'مساحة جديدة',
  schoolName: 'مدرسة جديدة',
  passingScore: 60.25,
  secondRoundMaxSubjects: 2,
};
describe('settings', () => {
  it('validates names and score bounds without accepting privileged fields', () => {
    expect(settingsCommandSchema.safeParse(update).success).toBe(true);
    for (const passingScore of [-1, 101, 1.234, NaN, Infinity])
      expect(settingsCommandSchema.safeParse({...update, passingScore}).success).toBe(false);
    expect(settingsCommandSchema.safeParse({...update, role: 'owner'}).success).toBe(false);
    expect(settingsCommandSchema.safeParse({...update, name: '  '}).success).toBe(false);
  });
  it('preserves account while updating only workspace defaults', () => {
    const result = applyDemoSettings(initial, update);
    expect(result.workspace.passingScore).toBe(60.25);
    expect(result.workspace.secondRoundMaxSubjects).toBe(2);
    for (const secondRoundMaxSubjects of [-1, 21, 1.5])
      expect(settingsCommandSchema.safeParse({...update, secondRoundMaxSubjects}).success).toBe(false);
    expect(result.workspace.version).toBe(2);
    expect(result.profile).toEqual(initial.profile);
    expect(initial.workspace.passingScore).toBe(50);
  });
  it('teachers can change their name with a read-only subscription', () => {
    const s = {...initial, workspace: {...initial.workspace, role: 'teacher' as const, editable: false}};
    const result = applyDemoSettings(s, {...base, action: 'profile.update', profileVersion: 1, fullName: 'اسم جديد'});
    expect(result.profile.version).toBe(2);
    expect(result.workspace.passingScore).toBe(50);
    expect(() => applyDemoSettings(s, update)).toThrow('FORBIDDEN');
  });
  it('rejects foreign workspaces and stale workspace or profile versions', () => {
    expect(() => applyDemoSettings(initial, {...update, workspaceId: '10000000-0000-4000-8000-000000000099'})).toThrow(
      'FORBIDDEN'
    );
    expect(() => applyDemoSettings(initial, {...update, workspaceVersion: 2})).toThrow('VERSION_CONFLICT');
    expect(() =>
      applyDemoSettings(initial, {...base, action: 'profile.update', profileVersion: 2, fullName: 'اسم جديد'})
    ).toThrow('VERSION_CONFLICT');
  });
});
