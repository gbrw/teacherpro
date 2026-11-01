import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {AiUnavailable} from '@/server/files';
import {askMasar, questionsLeft, runReadyPlan} from '@/server/ask';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const body = z
  .object({workspaceId: z.uuid(), question: z.string().trim().min(2).max(300).optional(), plan: z.unknown().optional()})
  .strict()
  .refine(b => (b.question === undefined) !== (b.plan === undefined));
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  AI_LIMIT: 429,
  AI_NOT_IN_PLAN: 403,
  AI_NOT_CONFIGURED: 503,
  AI_REFUSED: 422,
  UNDERSTAND: 422,
};
// «اسأل مسار»: a typed question is planned by the AI and run here over the school's own data; a ready-made question
// sends its plan directly. Either way the answer is computed by the system.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `ask:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const input = body.safeParse(await readJson(request, 8192));
    if (!input.success) return apiError('INVALID_INPUT', 400);
    const {workspaceId, question, plan} = input.data;
    const answer = question ? await askMasar(u.id, workspaceId, question) : await runReadyPlan(u.id, workspaceId, plan);
    return NextResponse.json(answer, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    if (e instanceof AcademicError && codes[e.code]) return apiError(e.code, codes[e.code]);
    if (e instanceof AiUnavailable) return apiError(e.message, 503);
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}

// How many typed questions are left today, and whether the AI provider is set up (opening the assistant).
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await questionsLeft(u.id, id.data), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    if (e instanceof AcademicError && e.code === 'FORBIDDEN') return apiError('FORBIDDEN', 403);
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}
