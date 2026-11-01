import {requireOperationalFlag} from '@/server/admin';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {promotionCommandSchema} from '@/domain/promotion';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getPromotion, mutatePromotion} from '@/server/promotion';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  YEAR_CLOSED: 409,
  INVALID_YEARS: 400,
  INVALID_REFERENCE: 400,
  INVALID_PLACEMENT: 400,
  EMPTY_ROSTER: 409,
  PROMOTION_LIMIT: 403,
  ROSTER_CHANGED: 409,
  DESTINATION_ENROLLMENT_EXISTS: 409,
  OVERRIDE_REASON: 400,
  NO_PROMOTIONS: 400,
  PREVIEW_STALE: 409,
  BATCH_ALREADY_EXECUTED: 409,
  CONFIRMATION_REQUIRED: 400,
  FEATURE_DISABLED: 403,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  INVALID_INPUT: 400,
};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
  if (codes[code]) return apiError(code, codes[code]);
  if (typeof e === 'object' && e !== null && 'code' in e) {
    if (e.code === '23505') return apiError('DESTINATION_ENROLLMENT_EXISTS', 409);
    if (['23514', '23502', '23503', '22P02'].includes(String(e.code))) return apiError('INVALID_INPUT', 400);
  }
  return apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await getPromotion(u.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `promotion:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = promotionCommandSchema.safeParse(await readJson(request, 1048576));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    await requireOperationalFlag(u.id, 'allow_promotion');
    return NextResponse.json(await mutatePromotion(u.id, cmd.data), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
