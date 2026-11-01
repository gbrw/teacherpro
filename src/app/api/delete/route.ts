import {NextResponse} from 'next/server';
import {deleteCommandSchema} from '@/domain/delete';
import {academicDelete} from '@/server/delete';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const statuses: Record<string, number> = {
  INVALID_INPUT: 400,
  CONFIRM_NAME: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  SUBSCRIPTION_READ_ONLY: 403,
  FEATURE_NOT_IN_PLAN: 403,
  SECTION_LIMIT: 403,
  NOT_FOUND: 404,
  DELETE_CURRENT_YEAR: 409,
  DELETE_ONLY_YEAR: 409,
};
// POST {preview: true} returns the counts that would be deleted; {preview: false, confirmName} deletes.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `delete:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const parsed = deleteCommandSchema.safeParse(await readJson(request, 4096));
    if (!parsed.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {result: await academicDelete(u.id, parsed.data)},
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    const code = e instanceof InvalidBody ? 'INVALID_INPUT' : e instanceof Error ? e.message : '';
    return apiError(statuses[code] ? code : 'SERVICE_UNAVAILABLE', statuses[code] ?? 503);
  }
}
