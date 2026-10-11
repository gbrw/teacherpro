import {describe, it, expect} from 'vitest';
import {applyDemoMembers, membersCommandSchema, canInvite, canManage, type MembersSnapshot} from '@/domain/members';
const ws = '10000000-0000-4000-8000-000000000001',
  owner = '70000000-0000-4000-8000-000000000001',
  teacher = '70000000-0000-4000-8000-000000000002',
  admin = '70000000-0000-4000-8000-000000000003';
const state = (role: MembersSnapshot['role'] = 'owner'): MembersSnapshot => ({
  workspace: {id: ws, name: 'م', schoolName: 'م', version: 1},
  role,
  members: [
    {profileId: owner, name: 'المالك', role: 'owner', version: 1, self: role === 'owner'},
    {profileId: admin, name: 'مدير', role: 'admin', version: 1, self: role === 'admin'},
    {profileId: teacher, name: 'مدرس', role: 'teacher', version: 1, self: false},
  ],
  invitations: [],
});
describe('workspace members', () => {
  it('owner invites admins and teachers; admin invites teachers only', () => {
    expect(canInvite('owner', 'admin')).toBe(true);
    expect(canInvite('admin', 'admin')).toBe(false);
    expect(canInvite('admin', 'teacher')).toBe(true);
    expect(canInvite('teacher', 'teacher')).toBe(false);
    const r = applyDemoMembers(state(), {action: 'invite.create', workspaceId: ws, role: 'admin'});
    expect(r.result.token).toMatch(/^[a-f0-9]{64}$/);
    expect(r.state.invitations).toHaveLength(1);
    expect(() => applyDemoMembers(state('admin'), {action: 'invite.create', workspaceId: ws, role: 'admin'})).toThrow(
      'FORBIDDEN'
    );
    expect(() =>
      applyDemoMembers(state('teacher'), {action: 'invite.create', workspaceId: ws, role: 'teacher'})
    ).toThrow('FORBIDDEN');
  });
  it('the owner cannot be removed; admins manage teachers only; only the owner changes roles', () => {
    const s = state();
    expect(canManage('owner', s.members[0])).toBe(false);
    expect(() => applyDemoMembers(s, {action: 'member.remove', workspaceId: ws, profileId: owner})).toThrow(
      'FORBIDDEN'
    );
    expect(
      applyDemoMembers(s, {
        action: 'member.role',
        workspaceId: ws,
        profileId: teacher,
        role: 'admin',
      }).state.members.find(m => m.profileId === teacher)?.role
    ).toBe('admin');
    expect(() =>
      applyDemoMembers(state('admin'), {action: 'member.remove', workspaceId: ws, profileId: admin})
    ).toThrow('FORBIDDEN');
    expect(
      applyDemoMembers(state('admin'), {action: 'member.remove', workspaceId: ws, profileId: teacher}).state.members
    ).toHaveLength(2);
    expect(() =>
      applyDemoMembers(state('admin'), {action: 'member.role', workspaceId: ws, profileId: teacher, role: 'admin'})
    ).toThrow('FORBIDDEN');
  });
  it('commands are strict and tokens are 64 hex characters', () => {
    expect(membersCommandSchema.safeParse({action: 'invite.create', workspaceId: ws, role: 'owner'}).success).toBe(
      false
    );
    expect(membersCommandSchema.safeParse({action: 'invite.accept', token: 'abc'}).success).toBe(false);
    expect(
      membersCommandSchema.safeParse({action: 'invite.create', workspaceId: ws, role: 'teacher', actorId: owner})
        .success
    ).toBe(false);
  });
});
