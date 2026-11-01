import {NextResponse} from 'next/server';
import {z} from 'zod';
import {academicCommandSchema, AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getAcademic, mutateAcademic} from '@/server/academic';
import {InvalidBody, readJson} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const statuses: Record<string, number> = {
  ATTENDANCE_YEAR_DATES: 409,
  ENTITY_IN_USE: 409,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  YEAR_CLOSED: 409,
  ARCHIVE_CURRENT_YEAR: 409,
  INVALID_TRANSITION: 409,
  ENTITY_ARCHIVED: 409,
  INVALID_SUBJECT: 400,
  DUPLICATE_NAME: 409,
  SUBJECT_IN_USE: 409,
  INVALID_INPUT: 400,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  ENTITLEMENT_LIMIT: 403,
};
function failure(error: unknown) {
  if (error instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = error instanceof AcademicError ? error.code : error instanceof Error ? error.message : '';
  if (statuses[code]) return apiError(code, statuses[code]);
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505')
    return apiError('DUPLICATE_NAME', 409);
  return apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    const state = await getAcademic(user.id, id.data);
    return NextResponse.json({state}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `academic:${user.id}`))) return apiError('RATE_LIMITED', 429);
    const input = academicCommandSchema.safeParse(await readJson(request, 16000));
    if (!input.success) return apiError('INVALID_INPUT', 400);
    const state = await mutateAcademic(user.id, input.data);
    return NextResponse.json({state}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) {
    return failure(error);
  }
}
