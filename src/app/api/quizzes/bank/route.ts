import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {bankCommandSchema, bankQuerySchema, quizErrorStatus} from '@/domain/quiz';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {bankList, bankMutate} from '@/server/quiz';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = {headers: {'Cache-Control': 'no-store'}};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return quizErrorStatus[code] ? apiError(code, quizErrorStatus[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
// GET ?workspace=&subjectId=&stage=&unit=&difficulty=&search= — the school's question bank.
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const {workspace, ...rest} = Object.fromEntries(new URL(request.url).searchParams);
    const ws = z.uuid().safeParse(workspace);
    const q = bankQuerySchema.safeParse(rest);
    if (!ws.success || !q.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await bankList(u.id, ws.data, q.data), noStore);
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
    if (!(await rateLimit(request, `bank:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = bankCommandSchema.safeParse(await readJson(request, 512 * 1024));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await bankMutate(u.id, cmd.data), noStore);
  } catch (e) {
    return failure(e);
  }
}
