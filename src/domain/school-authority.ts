import {z} from 'zod';
// The school's authority (migration 0053): Ministry of Education schools, or the Islamic schools of the Sunni or Shia
// religious endowment. It sets the official header printed on reports, the timetable and the plan book.
export const authorities = ['ministry', 'sunni', 'shia'] as const;
export type Authority = (typeof authorities)[number];
export type SchoolProfile = {authority: Authority; directorate: string; version: number};
export const defaultSchoolProfile: SchoolProfile = {authority: 'ministry', directorate: '', version: 0};
export const authorityNames: Record<Authority, string> = {
  ministry: 'وزارة التربية',
  sunni: 'ديوان الوقف السني',
  shia: 'ديوان الوقف الشيعي',
};
// The line under the authority when the teacher leaves it empty.
export const defaultDirectorate: Record<Authority, string> = {
  ministry: 'المديرية العامة للتربية',
  sunni: 'دائرة التعليم الديني والدراسات الإسلامية',
  shia: 'دائرة التعليم الديني والدراسات الإسلامية',
};
// «جمهورية العراق / وزارة التربية / المديرية العامة للتربية في …».
export const authorityLines = (p: Pick<SchoolProfile, 'authority' | 'directorate'>) => [
  'جمهورية العراق',
  authorityNames[p.authority],
  p.directorate.trim() || defaultDirectorate[p.authority],
];
export const authorityBlock = (p: Pick<SchoolProfile, 'authority' | 'directorate'>) => authorityLines(p).join('\n');
// The ministry block written into the default official layouts (and saved templates) before 0053.
export const ministryBlock = 'جمهورية العراق\nوزارة التربية\nالمديرية العامة للتربية';
export const schoolProfileCommandSchema = z
  .object({
    workspaceId: z.uuid(),
    operationId: z.uuid(),
    authority: z.enum(authorities),
    directorate: z.string().trim().max(150),
    baseVersion: z.int().min(0),
  })
  .strict();
export type SchoolProfileCommand = z.infer<typeof schoolProfileCommandSchema>;
