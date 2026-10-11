import {z} from 'zod';
// Permanent deletion with everything linked to the item. The server first returns a preview of the counts; the
// deletion itself needs the item's exact name retyped.
export const deleteKinds = ['student', 'section', 'class', 'subject', 'year'] as const;
export type DeleteKind = (typeof deleteKinds)[number];
export const deleteCommandSchema = z
  .object({
    workspaceId: z.uuid(),
    kind: z.enum(deleteKinds),
    targetId: z.uuid(),
    preview: z.boolean(),
    confirmName: z.string().max(200).optional(),
  })
  .strict();
export type DeleteCommand = z.infer<typeof deleteCommandSchema>;
export type DeleteCounts = Partial<
  Record<
    'students' | 'enrollments' | 'grades' | 'attendance' | 'sessions' | 'books' | 'sections' | 'classes' | 'promotions',
    number
  >
>;
export const countNames: Record<keyof Required<DeleteCounts>, string> = {
  students: 'طالب',
  enrollments: 'تسجيل في صف وشعبة',
  grades: 'درجة',
  attendance: 'سجل حضور',
  sessions: 'جلسة حضور',
  books: 'سجل درجات',
  sections: 'شعبة',
  classes: 'صف',
  promotions: 'سجل ترحيل',
};
