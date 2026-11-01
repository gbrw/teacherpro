import {NextResponse} from 'next/server';
import {z} from 'zod';
import {adminFeedbackCommand} from '@/domain/feedback';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {feedbackFailure, noStore} from '@/server/feedback-http';
import {adminFeedbackMutate, adminProposals, adminTickets, ticket} from '@/server/feedback';
import {readJson} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const text = z.string().trim().max(80).optional();
const proposalsQuery = z
  .object({
    status: z
      .enum(['all', 'pending', 'needs_revision', 'approved', 'rejected', 'hidden'])
      .transform(s => (s === 'all' ? '' : s))
      .optional(),
    search: text,
    category: text,
    sort: z.enum(['newest', 'votes']).optional(),
    page: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .strict();
const ticketsQuery = z
  .object({
    status: text,
    priority: text,
    category: text,
    search: text,
    unread: z
      .enum(['true', 'false'])
      .transform(v => v === 'true')
      .optional(),
    sort: z.enum(['updated', 'priority']).optional(),
    page: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .strict();
// GET ?view=proposals|tickets plus filters. The database checks feedback.moderate / support.tickets on every call.
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const {view, ...rest} = Object.fromEntries(new URL(request.url).searchParams);
    if (view === 'proposals') {
      const q = proposalsQuery.safeParse(rest);
      if (!q.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(await adminProposals(u.id, q.data), noStore);
    }
    if (view === 'tickets') {
      const q = ticketsQuery.safeParse(rest);
      if (!q.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(await adminTickets(u.id, q.data), noStore);
    }
    if (view === 'ticket') {
      const id = z.uuid().safeParse(rest.id);
      if (!id.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(await ticket(u.id, id.data), noStore);
    }
    return apiError('INVALID_INPUT', 400);
  } catch (e) {
    return feedbackFailure(e);
  }
}
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `admin-feedback:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = adminFeedbackCommand.safeParse(await readJson(request, 16 * 1024));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json((await adminFeedbackMutate(u.id, cmd.data)) ?? {ok: true}, noStore);
  } catch (e) {
    return feedbackFailure(e);
  }
}
