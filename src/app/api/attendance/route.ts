import {requireWorkspaceFeature} from '@/server/billing';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {attendanceCommandSchema} from '@/domain/attendance';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getAttendance, mutateAttendance} from '@/server/attendance';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  YEAR_CLOSED: 409,
  INVALID_RECORD: 400,
  DUPLICATE_RECORD: 400,
  DUPLICATE_SESSION: 409,
  DATE_OUTSIDE_YEAR: 400,
  EMPTY_ROSTER: 409,
  NO_NEW_STUDENTS: 409,
  INVALID_PLACEMENT: 400,
  INVALID_SUBJECT: 400,
  ENTITY_ARCHIVED: 409,
  INVALID_TRANSITION: 409,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_ENABLED: 403,
  INVALID_INPUT: 400,
};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
  if (codes[code]) return apiError(code, codes[code]);
  if (typeof e === 'object' && e !== null && 'code' in e) {
    if (e.code === '23505') return apiError('DUPLICATE_SESSION', 409);
    if (['23514', '23502', '22P02', '22007', '22008', '23503'].includes(String(e.code)))
      return apiError('INVALID_INPUT', 400);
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
    return NextResponse.json({state: await getAttendance(u.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `attendance:${u.id}`, true))) return apiError('RATE_LIMITED', 429);
    const cmd = attendanceCommandSchema.safeParse(await readJson(request, 1048576));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    if (request.headers.get('X-TeacherPro-Actor'))
      await requireWorkspaceFeature(u.id, cmd.data.workspaceId, 'offline_mode');
    return NextResponse.json({state: await mutateAttendance(u.id, cmd.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
