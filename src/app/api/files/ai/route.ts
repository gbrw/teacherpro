import {NextResponse} from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import {aiRequestSchema} from '@/domain/files';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {askAboutFile} from '@/server/files';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Reading a document and answering takes a while.
export const maxDuration = 60;
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  AI_LIMIT: 429,
  AI_NOT_CONFIGURED: 503,
  AI_REFUSED: 422,
  EMPTY_FILE: 422,
};
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `ai:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const body = aiRequestSchema.safeParse(await readJson(request, 8192));
    if (!body.success) return apiError('INVALID_INPUT', 400);
    const {workspaceId, fileId, kind, question} = body.data;
    return NextResponse.json(await askAboutFile(u.id, workspaceId, fileId, kind, question), {
      headers: {'Cache-Control': 'no-store'},
    });
  } catch (e) {
    if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    if (e instanceof AcademicError && codes[e.code]) return apiError(e.code, codes[e.code]);
    if (e instanceof Anthropic.RateLimitError) return apiError('AI_BUSY', 503);
    if (e instanceof Anthropic.APIError) return apiError('AI_UNAVAILABLE', 503);
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}
