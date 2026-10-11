import {NextResponse} from 'next/server';
import {z} from 'zod';
import {settingsCommandSchema} from '@/domain/settings';
import {getSettings, mutateSettings} from '@/server/settings';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function failure(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  const statuses: Record<string, number> = {
    NOT_FOUND: 404,
    FORBIDDEN: 403,
    UNAUTHENTICATED: 401,
    INVALID_INPUT: 400,
    VERSION_CONFLICT: 409,
    OPERATION_CONFLICT: 409,
    SUBSCRIPTION_READ_ONLY: 403,
  };
  return apiError(
    error instanceof InvalidBody ? 'INVALID_INPUT' : statuses[code] ? code : 'SERVICE_UNAVAILABLE',
    error instanceof InvalidBody ? 400 : (statuses[code] ?? 503)
  );
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await getSettings(user.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `settings:${user.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = settingsCommandSchema.safeParse(await readJson(request, 4096));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {state: await mutateSettings(user.id, cmd.data)},
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    return failure(e);
  }
}
