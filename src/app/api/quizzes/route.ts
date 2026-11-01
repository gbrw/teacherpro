import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {quizCommandSchema, quizErrorStatus} from '@/domain/quiz';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {getQuizzes, mutateQuiz, quizResults} from '@/server/quiz';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = {headers: {'Cache-Control': 'no-store'}};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return quizErrorStatus[code] ? apiError(code, quizErrorStatus[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
// GET ?workspace=[&results=<quizId>] — the teacher's quizzes, or one quiz's results.
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const p = new URL(request.url).searchParams;
    const ws = z.uuid().safeParse(p.get('workspace'));
    if (!ws.success) return apiError('INVALID_INPUT', 400);
    if (p.has('results')) {
      const q = z.uuid().safeParse(p.get('results'));
      if (!q.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(await quizResults(u.id, ws.data, q.data), noStore);
    }
    return NextResponse.json(await getQuizzes(u.id, ws.data), noStore);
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
    if (!(await rateLimit(request, `quizzes:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = quizCommandSchema.safeParse(await readJson(request, 256 * 1024));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await mutateQuiz(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
