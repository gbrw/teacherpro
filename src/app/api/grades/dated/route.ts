import {NextResponse} from 'next/server';
import {z} from 'zod';
import {datedSaveSchema} from '@/domain/dated';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {listDated, saveDated} from '@/server/grades';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  YEAR_CLOSED: 409,
  INVALID_CELL: 400,
  DUPLICATE_CELL: 400,
  SCORE_RANGE: 400,
  HOLIDAY: 400,
  DATE_OUTSIDE_YEAR: 400,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  INVALID_INPUT: 400,
};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
  if (codes[code]) return apiError(code, codes[code]);
  if (
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    ['23514', '23502', '22P02', '23503'].includes(String(e.code))
  )
    return apiError('INVALID_INPUT', 400);
  return apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const params = new URL(request.url).searchParams;
    const wid = z.uuid().safeParse(params.get('workspace')),
      book = z.uuid().safeParse(params.get('book'));
    if (!wid.success || !book.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {scores: await listDated(u.id, wid.data, book.data)},
      {headers: {'Cache-Control': 'no-store'}}
    );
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
    if (!(await rateLimit(request, `grades:${u.id}`, true))) return apiError('RATE_LIMITED', 429);
    const cmd = datedSaveSchema.safeParse(await readJson(request, 524288));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({scores: await saveDated(u.id, cmd.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
