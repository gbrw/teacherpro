import {z} from 'zod';
import {decimal, type GradeColumn} from './grades';
// Follow-up grades by date: a daily grade (homework, activity, oral…) for a school day, and a monthly grade for a
// month, stored on the month's first day. Term and final-exam grades are not dated.
export type DatedScore = {columnId: string; enrollmentId: string; day: string; score: number};
export const datedKey = (enrollmentId: string, columnId: string, day: string) => `${enrollmentId}:${columnId}:${day}`;
const termKinds: GradeColumn['kind'][] = ['first_term', 'mid_year', 'second_term', 'final_exam', 'second_round'];
export const isDatedColumn = (c: GradeColumn) => !termKinds.includes(c.kind);
export const datedSaveSchema = z
  .object({
    workspaceId: z.uuid(),
    bookId: z.uuid(),
    cells: z
      .array(
        z.object({enrollmentId: z.uuid(), columnId: z.uuid(), day: z.iso.date(), score: decimal.nullable()}).strict()
      )
      .min(1)
      .max(2000),
  })
  .strict();
export type DatedSave = z.infer<typeof datedSaveSchema>;
// A dated save waiting on the device (no internet): sent to /api/grades/dated as a DatedSave when back online.
export const datedOfflineSchema = datedSaveSchema.extend({
  action: z.literal('dated.save'),
  operationId: z.uuid(),
  workspaceVersion: z.number().int().nonnegative(),
});
export type DatedOfflineCommand = z.infer<typeof datedOfflineSchema>;
// Applies a save to a local list (the demo, and the screen right after a save).
export function applyDated(list: DatedScore[], cells: DatedSave['cells']) {
  const next = new Map(list.map(r => [datedKey(r.enrollmentId, r.columnId, r.day), r]));
  for (const c of cells) {
    const key = datedKey(c.enrollmentId, c.columnId, c.day);
    if (c.score === null) next.delete(key);
    else next.set(key, {columnId: c.columnId, enrollmentId: c.enrollmentId, day: c.day, score: c.score});
  }
  return [...next.values()];
}
// Average of a student's dated grades in a column, as a share of the column maximum (for the "المعدل" column).
export function datedAverage(list: DatedScore[], enrollmentId: string, column: GradeColumn, days?: Set<string>) {
  const values = list
    .filter(r => r.enrollmentId === enrollmentId && r.columnId === column.id && (!days || days.has(r.day)))
    .map(r => r.score);
  return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null;
}
