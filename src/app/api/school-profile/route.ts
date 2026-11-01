import {NextResponse} from 'next/server';
import {AcademicError} from '@/domain/academic';
import {schoolProfileCommandSchema} from '@/domain/school-authority';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {setSchoolProfile} from '@/server/school-profile';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
  VERSION_CONFLICT: 409,
  SUBSCRIPTION_READ_ONLY: 403,
};
// POST {workspaceId, operationId, authority, directorate, baseVersion} — the school's authority (جهة المدرسة).
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `school-profile:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = schoolProfileCommandSchema.safeParse(await readJson(request, 4096));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await setSchoolProfile(u.id, cmd.data), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    const code = e instanceof AcademicError ? e.code : '';
    return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
