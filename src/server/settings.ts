import 'server-only';
import {transaction} from './db';
import type {SettingsCommand, SettingsSnapshot} from '@/domain/settings';
import {AcademicError} from '@/domain/academic';
export const getSettings = (actor: string, id: string) =>
  transaction(actor, async c => {
    const state = (await c.query<{state: SettingsSnapshot}>('SELECT private.settings_snapshot($1) state', [id])).rows[0]
      .state;
    if (!state) throw new AcademicError('NOT_FOUND');
    return state;
  });
export const mutateSettings = (actor: string, cmd: SettingsCommand) =>
  transaction(actor, async c => {
    await c.query('SELECT private.settings_mutate($1::jsonb)', [JSON.stringify(cmd)]);
    const state = (
      await c.query<{state: SettingsSnapshot}>('SELECT private.settings_snapshot($1) state', [cmd.workspaceId])
    ).rows[0].state;
    if (!state) throw new AcademicError('NOT_FOUND');
    return state;
  });
