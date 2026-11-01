import {z} from 'zod';
// «دفتر الخطة» (migration 0052): a lesson plan for a day and a section, usually for one period of the timetable.
export type LessonPlan = {
  id: string;
  day: string;
  sectionId: string;
  subjectId: string | null;
  period: number | null;
  title: string;
  objectives: string;
  aids: string;
  method: string;
  intro: string;
  presentation: string;
  assessment: string;
  homework: string;
  notes: string;
  version: number;
};
// In the order of the Iraqi daily plan: objectives, aids, method, the lesson steps (introduction, presentation,
// assessment), homework, notes.
export const planFields = [
  'objectives',
  'aids',
  'method',
  'intro',
  'presentation',
  'assessment',
  'homework',
  'notes',
] as const;
export type PlanField = (typeof planFields)[number];
const text = (max: number) => z.string().trim().max(max);
export const planCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      workspaceId: z.uuid(),
      operationId: z.uuid(),
      action: z.literal('plan.save'),
      id: z.uuid().optional(),
      baseVersion: z.int().min(1).optional(),
      day: z.iso.date(),
      sectionId: z.uuid(),
      subjectId: z.uuid().nullable().optional(),
      period: z.int().min(1).max(12).nullable().optional(),
      title: text(200).min(1),
      objectives: text(3000),
      aids: text(1000),
      method: text(3000),
      intro: text(3000).default(''),
      presentation: text(3000).default(''),
      assessment: text(2000),
      homework: text(1000),
      notes: text(1000),
    })
    .strict(),
  z.object({workspaceId: z.uuid(), operationId: z.uuid(), action: z.literal('plan.delete'), id: z.uuid()}).strict(),
]);
export type PlanCommand = z.infer<typeof planCommandSchema>;
// The Sunday that starts the week of a day (UTC dates, so nothing shifts).
export function weekStart(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
