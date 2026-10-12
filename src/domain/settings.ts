import {z} from 'zod';
const name = z.string().trim().min(2).max(100);
const base = {workspaceId: z.uuid(), workspaceVersion: z.int().positive(), operationId: z.uuid()};
export const settingsCommandSchema = z.discriminatedUnion('action', [
  z.object({...base, action: z.literal('profile.update'), profileVersion: z.int().positive(), fullName: name}).strict(),
  z
    .object({
      ...base,
      action: z.literal('workspace.update'),
      name,
      schoolName: name,
      passingScore: z
        .number()
        .min(0)
        .max(100)
        .refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 1e-8),
      secondRoundMaxSubjects: z.int().min(0).max(20),
      // Signs every report (the official footer).
      principalName: z.string().trim().max(100).optional(),
      exemptionEnabled: z.boolean().optional(),
    })
    .strict(),
]);
export type SettingsCommand = z.infer<typeof settingsCommandSchema>;
export type SettingsSnapshot = {
  workspace: {
    id: string;
    name: string;
    schoolName: string;
    passingScore: number;
    secondRoundMaxSubjects: number;
    principalName?: string;
    exemptionEnabled?: boolean;
    timezone: string;
    version: number;
    role: 'owner' | 'admin' | 'teacher';
    editable: boolean;
  };
  profile: {fullName: string; version: number};
};
export function applyDemoSettings(state: SettingsSnapshot, input: SettingsCommand): SettingsSnapshot {
  const cmd = settingsCommandSchema.parse(input);
  if (cmd.workspaceId !== state.workspace.id) throw new Error('FORBIDDEN');
  if (
    cmd.action === 'workspace.update' &&
    (!state.workspace.editable || !['owner', 'admin'].includes(state.workspace.role))
  )
    throw new Error('FORBIDDEN');
  if (
    cmd.workspaceVersion !== state.workspace.version ||
    (cmd.action === 'profile.update' && cmd.profileVersion !== state.profile.version)
  )
    throw new Error('VERSION_CONFLICT');
  return {
    ...state,
    workspace: {
      ...state.workspace,
      ...(cmd.action === 'workspace.update'
        ? {
            name: cmd.name,
            schoolName: cmd.schoolName,
            passingScore: cmd.passingScore,
            secondRoundMaxSubjects: cmd.secondRoundMaxSubjects,
            principalName: cmd.principalName ?? state.workspace.principalName ?? '',
            exemptionEnabled: cmd.exemptionEnabled ?? state.workspace.exemptionEnabled ?? false,
          }
        : {}),
      version: state.workspace.version + 1,
    },
    profile:
      cmd.action === 'profile.update' ? {fullName: cmd.fullName, version: state.profile.version + 1} : state.profile,
  };
}
