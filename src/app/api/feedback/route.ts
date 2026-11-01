import {NextResponse} from 'next/server';
import {z} from 'zod';
import {FeedbackError, feedbackCommand, listQuery} from '@/domain/feedback';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {feedbackFailure, noStore} from '@/server/feedback-http';
import {
  counts,
  feedbackMutate,
  inbox,
  listProposals,
  myTickets,
  pictureUrl,
  proposal,
  similarProposals,
  ticket,
} from '@/server/feedback';
import {readJson} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const page = z.coerce.number().int().min(1).max(1000).catch(1);
// GET ?view=proposals|proposal|similar|tickets|ticket|inbox|counts|picture
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const p = new URL(request.url).searchParams;
    const id = () => {
      const r = z.uuid().safeParse(p.get('id'));
      if (!r.success) throw new FeedbackError('INVALID_INPUT');
      return r.data;
    };
    switch (p.get('view')) {
      case 'proposals': {
        const q = listQuery.safeParse({
          scope: p.get('scope') ?? undefined,
          search: p.get('search') ?? undefined,
          category: p.get('category') ?? undefined,
          sort: p.get('sort') ?? undefined,
          page: p.get('page') ?? undefined,
        });
        if (!q.success) return apiError('INVALID_INPUT', 400);
        return NextResponse.json(await listProposals(u.id, q.data), noStore);
      }
      case 'proposal':
        return NextResponse.json(await proposal(u.id, id()), noStore);
      case 'similar': {
        const title = z
          .string()
          .trim()
          .max(120)
          .safeParse(p.get('title') ?? '');
        if (!title.success) return apiError('INVALID_INPUT', 400);
        return NextResponse.json(title.data.length < 3 ? [] : await similarProposals(u.id, title.data), noStore);
      }
      case 'tickets':
        return NextResponse.json(await myTickets(u.id, page.parse(p.get('page'))), noStore);
      case 'ticket':
        return NextResponse.json(await ticket(u.id, id()), noStore);
      case 'inbox':
        return NextResponse.json(await inbox(u.id, page.parse(p.get('page'))), noStore);
      case 'counts':
        return NextResponse.json(await counts(u.id), noStore);
      case 'picture':
        return NextResponse.json({url: await pictureUrl(u.id, id())}, noStore);
      default:
        return apiError('INVALID_INPUT', 400);
    }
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
    const cmd = feedbackCommand.safeParse(await readJson(request, 32 * 1024));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    // Reports have their own bucket so a busy voter is never stopped from reporting a problem.
    const bucket = cmd.data.action === 'report.create' ? `feedback-report:${u.id}` : `feedback:${u.id}`;
    if (!(await rateLimit(request, bucket))) return apiError('RATE_LIMITED', 429);
    return NextResponse.json((await feedbackMutate(u.id, cmd.data)) ?? {ok: true}, noStore);
  } catch (e) {
    return feedbackFailure(e);
  }
}
