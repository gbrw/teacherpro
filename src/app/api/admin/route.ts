import {NextResponse} from 'next/server';
import {adminCommandSchema, adminQuerySchema} from '@/domain/admin';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getAdminIdentity, getAdminSnapshot, mutateAdmin} from '@/server/admin';
import {readJson, InvalidBody} from '@/lib/http-body';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
function failure(e: unknown) {
  const code = e instanceof AcademicError ? e.code : '';
  const codes: Record<string, number> = {
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    VERSION_CONFLICT: 409,
    OPERATION_CONFLICT: 409,
    PROTECTED_ADMIN: 403,
    NO_CHANGE: 409,
    NOT_TRIAL: 409,
    TRIAL_EXTENSION_LIMIT: 409,
    DUPLICATE_CODE: 409,
    INVALID_INPUT: 400,
    INVALID_TRANSITION: 409,
    INVALID_CONFIGURATION: 400,
  };
  return apiError(
    e instanceof InvalidBody ? 'INVALID_INPUT' : codes[code] ? code : 'SERVICE_UNAVAILABLE',
    e instanceof InvalidBody ? 400 : (codes[code] ?? 503)
  );
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await getAdminIdentity(user.id))) return apiError('FORBIDDEN', 403);
    const query = adminQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {state: await getAdminSnapshot(user.id, query.data.tab, query.data.page, query.data.q, query.data.filter)},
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
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await getAdminIdentity(user.id))) return apiError('FORBIDDEN', 403);
    if (!(await rateLimit(request, `admin:${user.id}`))) return apiError('RATE_LIMITED', 429);
    const command = adminCommandSchema.safeParse(await readJson(request, 16384));
    if (!command.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {result: await mutateAdmin(user.id, command.data)},
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    return failure(e);
  }
}
