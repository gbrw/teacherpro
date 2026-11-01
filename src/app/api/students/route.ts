import {NextResponse} from 'next/server';
import {z} from 'zod';
import {studentCommandSchema} from '@/domain/students';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getStudents, mutateStudents} from '@/server/students';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  ATTENDANCE_DEPENDENCY: 409,
  GRADE_DEPENDENCY: 409,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  YEAR_CLOSED: 409,
  INVALID_PLACEMENT: 400,
  DUPLICATE_CODE: 409,
  DUPLICATE_ENROLLMENT: 409,
  ENTITY_ARCHIVED: 409,
  INVALID_TRANSITION: 409,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  ENTITLEMENT_LIMIT: 403,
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
    ['23505', '23514', '23502', '22P02'].includes(String(e.code))
  )
    return apiError(e.code === '23505' ? 'DUPLICATE_CODE' : 'INVALID_INPUT', 400);
  return apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await getStudents(u.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `students:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = studentCommandSchema.safeParse(await readJson(request, 1048576));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await mutateStudents(u.id, cmd.data), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
