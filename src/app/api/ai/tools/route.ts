import {NextResponse} from 'next/server';
import {z} from 'zod';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {aiFailure} from '@/server/ai-http';
import {analyseGrades, generateQuestions, prepareLesson} from '@/server/ai-tools';
import {readJson} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const text = (max: number) => z.string().trim().max(max);
const schema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('generate'),
      workspaceId: z.uuid(),
      topic: text(300).min(3),
      stage: text(60),
      subject: text(60),
      count: z.int().min(1).max(20),
      types: z
        .array(z.enum(['mcq', 'tf', 'short', 'essay']))
        .min(1)
        .max(4),
      difficulty: z.enum(['سهل', 'متوسط', 'صعب']),
    })
    .strict(),
  z
    .object({
      action: z.literal('lesson'),
      workspaceId: z.uuid(),
      topic: text(300).min(3),
      stage: text(60),
      subject: text(60),
      minutes: z.int().min(10).max(120),
      kind: z.enum(['plan', 'summary']),
    })
    .strict(),
  z.object({action: z.literal('analysis'), workspaceId: z.uuid(), bookId: z.uuid()}).strict(),
]);
// The PRO text tools: questions written by AI, lesson preparation, suggestions from a grade book's figures.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `ai-tools:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = schema.safeParse(await readJson(request, 8192));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    const c = cmd.data;
    const result =
      c.action === 'generate'
        ? await generateQuestions(u.id, c.workspaceId, c)
        : c.action === 'lesson'
          ? await prepareLesson(u.id, c.workspaceId, c)
          : await analyseGrades(u.id, c.workspaceId, c.bookId);
    return NextResponse.json(result, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return aiFailure(e);
  }
}
