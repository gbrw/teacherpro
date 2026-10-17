import {z} from 'zod';
// «ملفاتي»: what a teacher may upload, and what the AI helper can do with one file.
export const fileBucket = 'teacher-files';
export const fileTypes = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'image/jpeg': 'صورة',
  'image/png': 'صورة',
  'image/webp': 'صورة',
} as const;
export type FileMime = keyof typeof fileTypes;
export const maxFileSize = 10 * 1024 * 1024;
export const aiKinds = ['summary', 'solve', 'ask'] as const;
export type AiKind = (typeof aiKinds)[number];
export type TeacherFile = {id: string; name: string; mime: FileMime; size: number; createdAt: string};
const uuid = z.uuid();
export const fileCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('register'),
      workspaceId: uuid,
      path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/),
      name: z.string().trim().min(1).max(200),
      mime: z.enum(Object.keys(fileTypes) as [FileMime, ...FileMime[]]),
      size: z.int().min(1).max(maxFileSize),
    })
    .strict(),
  z.object({action: z.literal('delete'), workspaceId: uuid, fileId: uuid}).strict(),
  z.object({action: z.literal('upload-url'), workspaceId: uuid}).strict(),
]);
export const aiRequestSchema = z
  .object({
    workspaceId: uuid,
    fileId: uuid,
    kind: z.enum(aiKinds),
    question: z.string().trim().max(1000).default(''),
  })
  .strict()
  .refine(r => r.kind !== 'ask' || r.question.length >= 3);
