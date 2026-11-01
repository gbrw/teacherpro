import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {planCommandSchema} from '@/domain/plan-book';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {mutatePlanBook, planBook} from '@/server/plan-book';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = {headers: {'Cache-Control': 'no-store'}};
const codes: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  INVALID_PLACEMENT: 400,
  INVALID_SUBJECT: 400,
  VERSION_CONFLICT: 409,
  SUBSCRIPTION_READ_ONLY: 403,
};
const failure = (e: unknown) => {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
};
// GET ?workspace=&from=&to= — the plans between two days (at most 62 days).
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const p = new URL(request.url).searchParams;
    const q = z
      .object({workspace: z.uuid(), from: z.iso.date(), to: z.iso.date()})
      .safeParse({workspace: p.get('workspace'), from: p.get('from'), to: p.get('to')});
    if (!q.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await planBook(u.id, q.data.workspace, q.data.from, q.data.to), noStore);
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `plan-book:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = planCommandSchema.safeParse(await readJson(request, 32 * 1024));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await mutatePlanBook(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
