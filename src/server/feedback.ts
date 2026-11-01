import 'server-only';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {transaction} from './db';
import {supabase} from './auth';
import {config} from './config';
import {
  FeedbackError,
  feedbackBucket,
  maxPictureSize,
  sniffPicture,
  type AdminFeedbackCommand,
  type FeedbackCommand,
  type FeedbackCounts,
  type ListQuery,
  type Notice,
  type Page,
  type Proposal,
  type Ticket,
  type TicketDetail,
  type UploadedPicture,
} from '@/domain/feedback';

// «المساعدة وتطوير مسار». Every rule (who sees what, statuses, votes, limits) is enforced by the private.feedback_* and
// private.bug_report_* functions of migration 0044; this module only calls them as the signed-in teacher and keeps
// picture bytes in the private Storage bucket, read and written with the teacher's own session.
const known = new Set([
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_INPUT',
  'INVALID_TRANSITION',
  'VERSION_CONFLICT',
  'VOTING_CLOSED',
  'FEEDBACK_LIMIT',
]);
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new FeedbackError(known.has(code) ? code : 'SERVICE_UNAVAILABLE');
};
async function one<T>(actor: string, sql: string, params: unknown[] = []): Promise<T> {
  return transaction(actor, async c => (await c.query<{r: T}>(sql, params)).rows[0].r).catch(fail);
}

// A picture is accepted only after its bytes are checked here; the signed token ties the stored path to that check.
const sign = (p: Omit<UploadedPicture, 'token'>) =>
  createHmac('sha256', config().RATE_LIMIT_SECRET).update(`feedback:${p.path}|${p.mime}|${p.size}`).digest('hex');
function verified(actor: string, pics: UploadedPicture[]) {
  return pics.map(({token, ...p}) => {
    const expected = Buffer.from(sign(p), 'hex');
    if (!p.path.startsWith(`${actor}/`) || !timingSafeEqual(expected, Buffer.from(token, 'hex')))
      throw new FeedbackError('INVALID_INPUT');
    return p;
  });
}
export async function uploadPicture(actor: string, file: File): Promise<UploadedPicture> {
  if (file.size < 1 || file.size > maxPictureSize) throw new FeedbackError('INVALID_INPUT');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffPicture(bytes.subarray(0, 16));
  if (!mime) throw new FeedbackError('INVALID_INPUT');
  const path = `${actor}/${crypto.randomUUID()}`;
  const {error} = await (await supabase()).storage
    .from(feedbackBucket)
    .upload(path, bytes, {contentType: mime, upsert: false, cacheControl: 'private, max-age=0'});
  if (error) throw new FeedbackError('SERVICE_UNAVAILABLE');
  const p = {path, mime, size: bytes.byteLength};
  return {...p, token: sign(p)};
}
// A ten-minute link, made only after the database says this teacher may see the picture.
export async function pictureUrl(actor: string, attachmentId: string) {
  const path = await one<string>(actor, 'SELECT private.feedback_attachment_path($1) r', [attachmentId]);
  const {data, error} = await (await supabase()).storage.from(feedbackBucket).createSignedUrl(path, 600);
  if (error || !data) throw new FeedbackError('NOT_FOUND');
  return data.signedUrl;
}

export const listProposals = (actor: string, q: ListQuery) =>
  one<Page<Proposal>>(actor, 'SELECT private.feedback_request_list($1::jsonb) r', [
    JSON.stringify({scope: q.scope, search: q.search, category: q.category, sort: q.sort, page: q.page}),
  ]);
export const proposal = (actor: string, id: string) =>
  one<Proposal>(actor, 'SELECT private.feedback_request_detail($1) r', [id]);
export const similarProposals = (actor: string, title: string) =>
  one<{id: string; number: number; title: string; votes: number}[]>(
    actor,
    'SELECT private.feedback_request_similar($1) r',
    [title]
  );
export const myTickets = (actor: string, page: number) =>
  one<Page<Ticket>>(actor, 'SELECT private.bug_report_list_own($1) r', [page]);
export const ticket = (actor: string, id: string) =>
  one<TicketDetail>(actor, 'SELECT private.bug_report_detail($1) r', [id]);
export const inbox = (actor: string, page: number) =>
  one<{items: Notice[]; page: number}>(actor, 'SELECT private.feedback_inbox($1) r', [page]);
export const counts = (actor: string) => one<FeedbackCounts>(actor, 'SELECT private.feedback_counts() r');

export async function feedbackMutate(actor: string, cmd: FeedbackCommand): Promise<unknown> {
  switch (cmd.action) {
    case 'request.create': {
      const {action: _a, attachments, ...rest} = cmd;
      void _a;
      return one(actor, 'SELECT private.feedback_request_save($1::jsonb) r', [
        JSON.stringify({...rest, attachments: verified(actor, attachments)}),
      ]);
    }
    case 'request.edit': {
      const {action: _a, ...rest} = cmd;
      void _a;
      return one(actor, 'SELECT private.feedback_request_save($1::jsonb) r', [JSON.stringify(rest)]);
    }
    case 'request.vote':
      return one(actor, 'SELECT private.feedback_vote($1,$2) r', [cmd.id, cmd.on]);
    case 'report.create': {
      // The ticket is saved first and returned; nothing outside the database is contacted on the way.
      const {action: _a, attachments, ...rest} = cmd;
      void _a;
      return one(actor, 'SELECT private.bug_report_create($1::jsonb) r', [
        JSON.stringify({...rest, attachments: verified(actor, attachments)}),
      ]);
    }
    case 'report.reply':
      return one(actor, 'SELECT private.bug_report_reply($1::jsonb) r', [
        JSON.stringify({id: cmd.id, body: cmd.body, attachments: verified(actor, cmd.attachments)}),
      ]);
    case 'report.reporter':
      return one(actor, 'SELECT private.bug_report_reporter_action($1,$2) r', [cmd.id, cmd.step]);
    case 'inbox.read':
      return one(actor, 'SELECT private.feedback_inbox_read($1::uuid[]) r', [cmd.ids]);
  }
}

// «مركز الملاحظات والبلاغات»: the database checks feedback.moderate / support.tickets on every call.
export const adminProposals = (actor: string, q: Record<string, unknown>) =>
  one<Page<Proposal> & {pending: number}>(actor, 'SELECT private.feedback_admin_requests($1::jsonb) r', [
    JSON.stringify(q),
  ]);
export const adminTickets = (actor: string, q: Record<string, unknown>) =>
  one<Page<Ticket> & {unread: number; staff: {id: string; name: string}[]}>(
    actor,
    'SELECT private.bug_report_admin_list($1::jsonb) r',
    [JSON.stringify(q)]
  );
export async function adminFeedbackMutate(actor: string, cmd: AdminFeedbackCommand): Promise<unknown> {
  if (cmd.action === 'moderate') {
    const {step, id, baseVersion, note, status, targetId} = cmd;
    return one(actor, 'SELECT private.feedback_moderate($1::jsonb) r', [
      JSON.stringify({
        id,
        baseVersion,
        action: step,
        note,
        ...(status ? {status} : {}),
        ...(targetId ? {targetId} : {}),
      }),
    ]);
  }
  if (cmd.action === 'ticket') {
    const {action: _a, ...rest} = cmd;
    void _a;
    return one(actor, 'SELECT private.bug_report_admin_update($1::jsonb) r', [JSON.stringify(rest)]);
  }
  return one(actor, 'SELECT private.bug_report_reply($1::jsonb) r', [
    JSON.stringify({id: cmd.id, body: cmd.body, internal: cmd.internal}),
  ]);
}
