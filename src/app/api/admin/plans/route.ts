import {NextResponse} from 'next/server';
import {AcademicError} from '@/domain/academic';
import {tierSaveSchema} from '@/domain/plan-catalog';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {planCatalog, savePlanTier} from '@/server/plan-catalog';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = {headers: {'Cache-Control': 'no-store'}};
const codes: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  VERSION_CONFLICT: 409,
};
const failure = (e: unknown) => {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
};
// The plans editor of the admin panel: GET lists every plan as one card, POST saves one plan.
export async function GET() {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    return NextResponse.json(await planCatalog(u.id), noStore);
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
    if (!(await rateLimit(request, `admin-plans:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = tierSaveSchema.safeParse(await readJson(request, 8192));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await savePlanTier(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
