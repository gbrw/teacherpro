import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {
  actionPermission,
  requireAdminPermission,
  type AdminIdentity,
  type AdminCommand,
  type AdminSnapshot,
  type OperationalFlag,
  type AdminTab,
} from '@/domain/admin';
const codes = [
  'FORBIDDEN',
  'NOT_FOUND',
  'VERSION_CONFLICT',
  'OPERATION_CONFLICT',
  'INVALID_INPUT',
  'INVALID_TRANSITION',
  'PROTECTED_ADMIN',
  'NO_CHANGE',
  'NOT_TRIAL',
  'TRIAL_EXTENSION_LIMIT',
  'DUPLICATE_CODE',
  'INVALID_CONFIGURATION',
  'PLAN_UNAVAILABLE',
];
function failure(e: unknown): never {
  if (e instanceof AcademicError) throw e;
  throw new AcademicError(e instanceof Error && codes.includes(e.message) ? e.message : 'SERVICE_UNAVAILABLE');
}
export async function getAdminIdentity(actorId: string) {
  try {
    return await transaction(
      actorId,
      async c =>
        (await c.query<{identity: AdminIdentity | null}>('SELECT private.admin_identity() identity')).rows[0].identity
    );
  } catch (e) {
    return failure(e);
  }
}
export async function getAdminSnapshot(actorId: string, tab: AdminTab, page = 1, q = '') {
  try {
    return await transaction(
      actorId,
      async c =>
        (await c.query<{state: AdminSnapshot}>('SELECT private.admin_snapshot($1,$2,$3) state', [tab, page, q])).rows[0]
          .state
    );
  } catch (e) {
    return failure(e);
  }
}
export async function mutateAdmin(actorId: string, command: AdminCommand) {
  const identity = await getAdminIdentity(actorId);
  if (!identity) throw new AcademicError('FORBIDDEN');
  requireAdminPermission(identity.permissions, actionPermission[command.action]);
  try {
    return await transaction(
      actorId,
      async c =>
        (
          await c.query<{result: {targetId: string}}>('SELECT private.admin_mutate($1::jsonb) result', [
            JSON.stringify(command),
          ])
        ).rows[0].result
    );
  } catch (e) {
    return failure(e);
  }
}
export async function flagEnabled(actorId: string, key: OperationalFlag) {
  return transaction(
    actorId,
    async c => (await c.query<{enabled: boolean}>('SELECT private.flag_enabled($1) enabled', [key])).rows[0].enabled
  );
}
export async function requireOperationalFlag(actorId: string, key: OperationalFlag) {
  if (!(await flagEnabled(actorId, key))) throw new AcademicError('FEATURE_DISABLED');
}
