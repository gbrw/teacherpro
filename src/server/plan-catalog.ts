import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import type {CatalogTier, TierSave} from '@/domain/plan-catalog';
// The plans editor of the admin panel (migration 0056). The database checks plans.read / plans.write.
const known = ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INVALID_INPUT', 'VERSION_CONFLICT'];
const one = <T>(actor: string, sql: string, params: unknown[] = []) =>
  transaction(actor, async c => (await c.query<{r: T}>(sql, params)).rows[0].r).catch(e => {
    const code = e instanceof Error ? e.message : '';
    throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
  });
export const planCatalog = (actor: string) => one<CatalogTier[]>(actor, 'SELECT private.plan_catalog() r');
export const savePlanTier = (actor: string, cmd: TierSave) =>
  one<CatalogTier>(actor, 'SELECT private.plan_tier_save($1::jsonb) r', [JSON.stringify(cmd)]);
