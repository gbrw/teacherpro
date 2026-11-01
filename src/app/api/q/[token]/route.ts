import {NextResponse} from 'next/server';
import {AcademicError} from '@/domain/academic';
import {quizErrorStatus, quizToken, studentCallSchema} from '@/domain/quiz';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {publicQuiz, studentCall} from '@/server/quiz';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Students have no account: nothing here reads a session. Never cached or indexed.
const headers = {headers: {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return quizErrorStatus[code] ? apiError(code, quizErrorStatus[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(_request: Request, {params}: {params: Promise<{token: string}>}) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  const token = quizToken.safeParse((await params).token);
  if (!token.success) return apiError('NOT_FOUND', 404);
  try {
    const q = await publicQuiz(token.data);
    return q ? NextResponse.json(q, headers) : apiError('NOT_FOUND', 404);
  } catch (e) {
    return failure(e);
  }
}
// {action: start | resume | save | submit}
export async function POST(request: Request, {params}: {params: Promise<{token: string}>}) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  const token = quizToken.safeParse((await params).token);
  if (!token.success) return apiError('NOT_FOUND', 404);
  try {
    const call = studentCallSchema.safeParse(await readJson(request, 128 * 1024));
    if (!call.success) return apiError('INVALID_INPUT', 400);
    // A whole class may share one school connection (10 calls a minute per bucket), so each student has a bucket of their
    // own: by typed name when starting, by attempt afterwards (autosave runs every 20 seconds). Starts are also capped per
    // quiz in the database.
    const who = call.data.action === 'start' ? call.data.name.toLowerCase() : call.data.attemptId;
    if (!(await rateLimit(request, `quiz:${token.data}:${call.data.action}:${who}`)))
      return apiError('RATE_LIMITED', 429);
    return NextResponse.json(await studentCall(token.data, call.data), headers);
  } catch (e) {
    return failure(e);
  }
}
