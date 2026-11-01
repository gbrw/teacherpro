import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {defaultSchoolProfile, type SchoolProfile, type SchoolProfileCommand} from '@/domain/school-authority';
const known = ['UNAUTHENTICATED', 'FORBIDDEN', 'INVALID_INPUT', 'VERSION_CONFLICT', 'SUBSCRIPTION_READ_ONLY'];
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
};
export const getSchoolProfile = (actor: string, workspaceId: string) =>
  transaction(
    actor,
    async c => (await c.query<{r: SchoolProfile}>('SELECT private.school_profile($1) r', [workspaceId])).rows[0].r
  ).catch(fail);
// Pages print the ministry header when the profile cannot be read (e.g. before the migration is applied).
export const schoolProfileOrDefault = (actor: string, workspaceId: string) =>
  getSchoolProfile(actor, workspaceId).catch(() => defaultSchoolProfile);
export const setSchoolProfile = (actor: string, cmd: SchoolProfileCommand) =>
  transaction(
    actor,
    async c =>
      (await c.query<{r: {version: number}}>('SELECT private.school_profile_set($1::jsonb) r', [JSON.stringify(cmd)]))
        .rows[0].r
  ).catch(fail);
