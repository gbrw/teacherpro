import {NextResponse} from 'next/server';
import {rolloverCommandSchema} from '@/domain/rollover';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {requireOperationalFlag} from '@/server/admin';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {rolloverYear} from '@/server/rollover';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  OPERATION_CONFLICT: 409,
  INVALID_TRANSITION: 409,
  DUPLICATE_NAME: 409,
  ENTITLEMENT_LIMIT: 403,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  FEATURE_DISABLED: 403,
  INVALID_INPUT: 400,
};
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `rollover:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = rolloverCommandSchema.safeParse(await readJson(request, 4194304));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    await requireOperationalFlag(u.id, 'allow_promotion');
    return NextResponse.json({result: await rolloverYear(u.id, cmd.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
    return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
