import {NextResponse} from 'next/server';
import {z} from 'zod';
import {calendarCommandSchema} from '@/domain/calendar';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getCalendar, mutateCalendar} from '@/server/calendar';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  INVALID_PLACEMENT: 400,
  INVALID_SUBJECT: 400,
  VERSION_CONFLICT: 409,
  ENTITLEMENT_LIMIT: 403,
  SUBSCRIPTION_READ_ONLY: 403,
};
const noStore = {headers: {'Cache-Control': 'no-store'}};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await getCalendar(u.id, id.data), noStore);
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
    if (!(await rateLimit(request, `calendar:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = calendarCommandSchema.safeParse(await readJson(request, 8192));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await mutateCalendar(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
