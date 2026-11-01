import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {quizErrorStatus} from '@/domain/quiz';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {transferQuiz} from '@/server/quiz';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const schema = z.object({workspaceId: z.uuid(), quizId: z.uuid(), columnId: z.uuid(), overwrite: z.boolean()}).strict();
const codes: Record<string, number> = {...quizErrorStatus, SUBSCRIPTION_READ_ONLY: 403, SCORE_RANGE: 400};
// POST {workspaceId, quizId, columnId, overwrite}: the quiz's scores into one grade-book column.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `quiz-transfer:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const body = schema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError('INVALID_INPUT', 400);
    const {workspaceId, quizId, columnId, overwrite} = body.data;
    return NextResponse.json(await transferQuiz(u.id, workspaceId, quizId, columnId, overwrite), {
      headers: {'Cache-Control': 'no-store'},
    });
  } catch (e) {
    if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    const code = e instanceof AcademicError ? e.code : '';
    return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
