import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
// Platform limits and the AI usage report (migration 0051). The database checks plans.read / plans.write / overview.read.
export type LimitKey =
  | 'max_active_sections'
  | 'ai_text_monthly'
  | 'ai_vision_monthly'
  | 'ai_cost_text_iqd'
  | 'ai_cost_vision_iqd';
export type PlatformLimits = Record<LimitKey, {value: number; updatedAt: string}>;
export type UsageReport = {
  month: string;
  costText: number;
  costVision: number;
  kinds: Record<string, number>;
  schools: {workspaceId: string; name: string; school: string; text: number; vision: number; cost: number}[];
};
const known = ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INVALID_INPUT'];
const one = <T>(actor: string, sql: string, params: unknown[] = []) =>
  transaction(actor, async c => (await c.query<{r: T}>(sql, params)).rows[0].r).catch(e => {
    const code = e instanceof Error ? e.message : '';
    throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
  });
export const platformLimits = (actor: string) => one<PlatformLimits>(actor, 'SELECT private.platform_limits_list() r');
export const setPlatformLimit = (
  actor: string,
  cmd: {operationId: string; key: LimitKey; value: number; reason: string}
) => one<{key: string; value: number}>(actor, 'SELECT private.platform_limit_set($1::jsonb) r', [JSON.stringify(cmd)]);
export const aiUsage = (actor: string, month: string) =>
  one<UsageReport>(actor, 'SELECT private.ai_usage_report($1) r', [month]);
