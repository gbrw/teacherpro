import 'server-only';
import {transaction} from './db';
import type {RolloverCommand, RolloverResult} from '@/domain/rollover';
export const rolloverYear = (actor: string, cmd: RolloverCommand) =>
  transaction(
    actor,
    async c =>
      (await c.query<{r: RolloverResult}>('SELECT private.year_rollover($1::jsonb) r', [JSON.stringify(cmd)])).rows[0].r
  );
