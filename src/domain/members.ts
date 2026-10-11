import {z} from 'zod';
import {AcademicError} from './academic';
import type {WorkspaceRole} from './validation';

export const memberRoles = ['admin', 'teacher'] as const;
export type MemberRole = (typeof memberRoles)[number];
export const roleNames: Record<WorkspaceRole, string> = {owner: 'المالك', admin: 'مدير', teacher: 'مدرّس'};
export const inviteTokenPattern = /^[a-f0-9]{64}$/;
// Browser-only convenience: keeps an opened invitation across login or registration.
export const pendingInviteKey = 'teacherpro-pending-invite';

export const membersCommandSchema = z.discriminatedUnion('action', [
  z.object({action: z.literal('invite.create'), workspaceId: z.uuid(), role: z.enum(memberRoles)}).strict(),
  z.object({action: z.literal('invite.revoke'), workspaceId: z.uuid(), invitationId: z.uuid()}).strict(),
  z.object({action: z.literal('member.remove'), workspaceId: z.uuid(), profileId: z.uuid()}).strict(),
  z
    .object({action: z.literal('member.role'), workspaceId: z.uuid(), profileId: z.uuid(), role: z.enum(memberRoles)})
    .strict(),
  z
    .object({
      action: z.literal('invite.accept'),
      token: z.string().regex(inviteTokenPattern),
      fullName: z.string().trim().min(2).max(100).optional(),
    })
    .strict(),
]);
export type MembersCommand = z.infer<typeof membersCommandSchema>;
export type Member = {profileId: string; name: string; role: WorkspaceRole; version: number; self: boolean};
export type Invitation = {id: string; role: MemberRole; createdAt: string; expiresAt: string};
export type MembersSnapshot = {
  workspace: {id: string; name: string; schoolName: string; version: number};
  role: WorkspaceRole;
  members: Member[];
  invitations: Invitation[];
};
export type MembersResult = {
  invitationId?: string;
  token?: string;
  expiresAt?: string;
  profileId?: string;
  workspaceId?: string;
};

export const inviteLink = (origin: string, token: string) => `${origin}/invite/${token}`;
export const canInvite = (role: WorkspaceRole, target: MemberRole) =>
  role === 'owner' || (role === 'admin' && target === 'teacher');
export const canManage = (role: WorkspaceRole, member: Member) =>
  !member.self && member.role !== 'owner' && (role === 'owner' || (role === 'admin' && member.role === 'teacher'));

// Same rules as private.members_mutate, for the local demo only.
export function applyDemoMembers(
  state: MembersSnapshot,
  input: MembersCommand,
  now = new Date()
): {state: MembersSnapshot; result: MembersResult} {
  const cmd = membersCommandSchema.parse(input);
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  if (cmd.action === 'invite.accept') return fail('FORBIDDEN');
  if (cmd.workspaceId !== state.workspace.id || !['owner', 'admin'].includes(state.role)) fail('FORBIDDEN');
  const next = structuredClone(state);
  next.workspace.version++;
  if (cmd.action === 'invite.create') {
    if (!canInvite(state.role, cmd.role)) fail('FORBIDDEN');
    if (state.invitations.length >= 20) fail('INVITATION_LIMIT');
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    const id = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + 7 * 86400000).toISOString();
    next.invitations.unshift({id, role: cmd.role, createdAt: now.toISOString(), expiresAt});
    return {state: next, result: {invitationId: id, token, expiresAt}};
  }
  if (cmd.action === 'invite.revoke') {
    const inv = state.invitations.find(i => i.id === cmd.invitationId);
    if (!inv) fail('NOT_FOUND');
    if (inv!.role === 'admin' && state.role !== 'owner') fail('FORBIDDEN');
    next.invitations = next.invitations.filter(i => i.id !== cmd.invitationId);
    return {state: next, result: {invitationId: cmd.invitationId}};
  }
  const member = state.members.find(m => m.profileId === cmd.profileId);
  if (!member) return fail('NOT_FOUND');
  if (!canManage(state.role, member)) fail('FORBIDDEN');
  if (cmd.action === 'member.remove') next.members = next.members.filter(m => m.profileId !== cmd.profileId);
  else {
    if (state.role !== 'owner') fail('FORBIDDEN');
    next.members = next.members.map(m =>
      m.profileId === cmd.profileId ? {...m, role: cmd.role, version: m.version + 1} : m
    );
  }
  return {state: next, result: {profileId: cmd.profileId}};
}
