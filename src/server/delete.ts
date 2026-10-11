import 'server-only';
import {transaction} from './db';
import type {DeleteCommand, DeleteCounts} from '@/domain/delete';
// private.academic_delete checks the role (owner or admin), the subscription, the retyped name, and deletes in order.
export const academicDelete = (actor: string, cmd: DeleteCommand) =>
  transaction(actor, async c => {
    const {rows} = await c.query<{r: {name?: string; counts: DeleteCounts; deleted?: boolean}}>(
      'SELECT private.academic_delete($1::jsonb) r',
      [JSON.stringify(cmd)]
    );
    return rows[0].r;
  });
