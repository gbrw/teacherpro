import 'server-only';
import type {PoolClient} from 'pg';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import {
  buildPromotionRecords,
  requirePromotionPermission,
  type PromotionCommand,
  type PromotionSnapshot,
} from '@/domain/promotion';
async function snapshot(c: PoolClient, id: string) {
  const {rows} = await c.query<{state: PromotionSnapshot | null}>('SELECT private.promotion_snapshot($1) state', [id]);
  if (!rows[0]?.state) throw new AcademicError('NOT_FOUND');
  return rows[0].state;
}
export const getPromotion = (actor: string, id: string) => transaction(actor, c => snapshot(c, id));
export const mutatePromotion = (actor: string, cmd: PromotionCommand) =>
  transaction(actor, async c => {
    const receipts = await c.query(
      'SELECT operation_id FROM promotion_operation_receipts WHERE workspace_id=$1 AND actor_id=$2 AND operation_id=$3',
      [cmd.workspaceId, actor, cmd.operationId]
    );
    let hash: string | null = null;
    let rows: unknown = null;
    if (!receipts.rows.length) {
      if (cmd.action === 'promotion.preview')
        hash = (
          await c.query<{hash: string}>('SELECT private.promotion_source_hash($1,$2,$3) hash', [
            cmd.workspaceId,
            cmd.sourceYearId,
            cmd.targetYearId,
          ])
        ).rows[0].hash;
      const s = await snapshot(c, cmd.workspaceId);
      requirePromotionPermission(s, cmd.workspaceId, cmd.workspaceVersion);
      if (cmd.action === 'promotion.preview') rows = buildPromotionRecords(s, cmd);
    }
    const result = (
      await c.query<{result: {batchId: string; count: number; workspaceVersion: number}}>(
        'SELECT private.promotion_mutate($1::jsonb,$2::jsonb,$3::text) result',
        [JSON.stringify(cmd), rows === null ? null : JSON.stringify(rows), hash]
      )
    ).rows[0].result;
    return {state: await snapshot(c, cmd.workspaceId), result};
  });
