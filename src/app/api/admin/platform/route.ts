import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {aiUsage, platformLimits, setPlatformLimit} from '@/server/platform-admin';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = {headers: {'Cache-Control': 'no-store'}};
const codes: Record<string, number> = {UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400};
const failure = (e: unknown) => {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
};
const setSchema = z
  .object({
    operationId: z.uuid(),
    key: z.enum([
      'max_active_sections',
      'ai_text_monthly',
      'ai_vision_monthly',
      'ai_cost_text_iqd',
      'ai_cost_vision_iqd',
    ]),
    value: z.int().min(0).max(100000),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();
// GET ?view=limits | ?view=usage&month=YYYY-MM
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const p = new URL(request.url).searchParams;
    if (p.get('view') === 'limits') return NextResponse.json(await platformLimits(u.id), noStore);
    if (p.get('view') === 'usage') {
      const month = z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .safeParse(p.get('month'));
      if (!month.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(await aiUsage(u.id, month.data), noStore);
    }
    return apiError('INVALID_INPUT', 400);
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
    if (!(await rateLimit(request, `admin-platform:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = setSchema.safeParse(await readJson(request, 2048));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await setPlatformLimit(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
