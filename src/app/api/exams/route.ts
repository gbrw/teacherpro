import {NextResponse} from 'next/server';
import {z} from 'zod';
import {examCommandSchema} from '@/domain/exams';
import {getExam, listExams, saveExam} from '@/server/exams';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const statuses: Record<string, number> = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  FEATURE_NOT_ENABLED: 403,
  SUBSCRIPTION_READ_ONLY: 403,
  ENTITLEMENT_LIMIT: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
};
function failure(e: unknown) {
  const code =
    e instanceof InvalidBody ? 'INVALID_INPUT' : e instanceof Error ? ((e as {code?: string}).code ?? e.message) : '';
  return apiError(statuses[code] ? code : 'SERVICE_UNAVAILABLE', statuses[code] ?? 503);
}
// GET ?workspace=… lists the workspace's exams; adding &id=… returns one exam with its document.
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const params = new URL(request.url).searchParams;
    const workspace = z.uuid().safeParse(params.get('workspace'));
    const id = params.get('id') === null ? null : z.uuid().safeParse(params.get('id'));
    if (!workspace.success || (id && !id.success)) return apiError('INVALID_INPUT', 400);
    const body = id
      ? {exam: await getExam(u.id, workspace.data, id.data!)}
      : {exams: await listExams(u.id, workspace.data)};
    return NextResponse.json(body, {headers: {'Cache-Control': 'no-store'}});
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
    // Autosave writes often, so exams share the larger bucket used for grade entry (120 a minute).
    if (!(await rateLimit(request, `exams:${u.id}`, true))) return apiError('RATE_LIMITED', 429);
    const parsed = examCommandSchema.safeParse(await readJson(request, 3000000));
    if (!parsed.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({result: await saveExam(u.id, parsed.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
