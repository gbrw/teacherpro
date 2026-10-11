import {NextResponse} from 'next/server';
import {z} from 'zod';
import {membersCommandSchema} from '@/domain/members';
import {AcademicError} from '@/domain/academic';
import {getMembers, mutateMembers} from '@/server/members';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const statuses: Record<string, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INVALID_INPUT: 400,
  NAME_REQUIRED: 400,
  ALREADY_MEMBER: 409,
  INVITATION_INVALID: 410,
  INVITATION_LIMIT: 409,
  SUBSCRIPTION_READ_ONLY: 403,
};
function failure(error: unknown) {
  if (error instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = error instanceof AcademicError ? error.code : error instanceof Error ? error.message : '';
  return statuses[code] ? apiError(code, statuses[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await getMembers(user.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `members:${user.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = membersCommandSchema.safeParse(await readJson(request, 4096));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await mutateMembers(user.id, cmd.data), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
