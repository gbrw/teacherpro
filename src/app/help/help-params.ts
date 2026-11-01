import {z} from 'zod';
import {helpTabs, type HelpTab} from '@/domain/feedback';
// The query of /help: an unknown tab or id is ignored rather than failing the page.
export function helpParams(q: {tab?: string; idea?: string; ticket?: string; from?: string}) {
  const id = (v?: string) => (z.uuid().safeParse(v).success ? v : undefined);
  const from = typeof q.from === 'string' && /^\/[A-Za-z0-9/_-]{0,299}$/.test(q.from) ? q.from : '';
  return {
    tab: (helpTabs as readonly string[]).includes(q.tab ?? '') ? (q.tab as HelpTab) : undefined,
    idea: id(q.idea),
    ticket: id(q.ticket),
    from,
  };
}
