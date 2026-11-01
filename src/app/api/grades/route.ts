import {requireWorkspaceFeature} from '@/server/billing';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {gradeCommandSchema} from '@/domain/grades';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getGrades, mutateGrades} from '@/server/grades';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  YEAR_CLOSED: 409,
  INVALID_CELL: 400,
  INVALID_POLICY: 400,
  DUPLICATE_CELL: 400,
  DUPLICATE_BOOK: 409,
  DUPLICATE_NAME: 409,
  SCORE_RANGE: 400,
  MAX_BELOW_EXISTING: 409,
  POLICY_COLUMN: 409,
  COLUMN_LIMIT: 403,
  INVALID_SUBJECT: 400,
  ENTITY_ARCHIVED: 409,
  INVALID_TRANSITION: 409,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  FEATURE_NOT_ENABLED: 403,
  INVALID_INPUT: 400,
};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
  if (codes[code]) return apiError(code, codes[code]);
  if (typeof e === 'object' && e !== null && 'code' in e) {
    if (e.code === '23505') return apiError('DUPLICATE_NAME', 409);
    if (['23514', '23502', '22P02'].includes(String(e.code))) return apiError('INVALID_INPUT', 400);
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
    return NextResponse.json({state: await getGrades(u.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (request.headers.get('X-TeacherPro-Actor') && request.headers.get('X-TeacherPro-Actor') !== u.id)
      return apiError('ACCOUNT_CHANGED', 401);
    if (!(await rateLimit(request, `grades:${u.id}`, true))) return apiError('RATE_LIMITED', 429);
    const cmd = gradeCommandSchema.safeParse(await readJson(request, 1048576));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    if (request.headers.get('X-TeacherPro-Actor'))
      await requireWorkspaceFeature(u.id, cmd.data.workspaceId, 'offline_mode');
    return NextResponse.json({state: await mutateGrades(u.id, cmd.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
