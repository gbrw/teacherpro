import {z} from 'zod';
const name = z.string().trim().min(2).max(100);
export const loginSchema = z.object({email: z.email().max(254), password: z.string().min(1).max(128)}).strict();
export const registerSchema = loginSchema.extend({password: z.string().min(12).max(128)});
export const onboardingSchema = z
  .object({
    operationId: z.uuid(),
    fullName: name,
    schoolName: name,
    workspaceName: name,
    yearName: name,
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    passingScore: z.number().min(0).max(100),
    subjects: z.array(name).min(1).max(60),
    // Each class may list its own subjects (names from `subjects`); they are linked to the class on creation.
    classes: z
      .array(
        z
          .object({
            name,
            sections: z.array(z.string().trim().min(1).max(100)).min(1).max(15),
            subjects: z.array(name).max(30).optional(),
          })
          .strict()
      )
      .min(1)
      .max(30),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.endsOn < v.startsOn) ctx.addIssue({code: 'custom', path: ['endsOn'], message: 'invalid_date'});
    if (new Set(v.subjects).size !== v.subjects.length)
      ctx.addIssue({code: 'custom', path: ['subjects'], message: 'duplicate'});
    if (
      new Set(v.classes.map(c => c.name)).size !== v.classes.length ||
      v.classes.some(c => new Set(c.sections).size !== c.sections.length)
    )
      ctx.addIssue({code: 'custom', path: ['classes'], message: 'duplicate'});
    if (
      v.classes.some(
        c =>
          c.subjects &&
          (new Set(c.subjects).size !== c.subjects.length || c.subjects.some(s => !v.subjects.includes(s)))
      )
    )
      ctx.addIssue({code: 'custom', path: ['classes'], message: 'unknown_subject'});
  });
export type OnboardingInput = z.infer<typeof onboardingSchema>;
export function safeNext(value: string | null): '/dashboard' | '/reset-password' {
  return value === '/reset-password' ? '/reset-password' : '/dashboard';
}
export type WorkspaceRole = 'owner' | 'admin' | 'teacher';
export function canConfigureWorkspace(role: WorkspaceRole) {
  return role === 'owner' || role === 'admin';
}
