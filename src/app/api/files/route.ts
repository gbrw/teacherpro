import {NextResponse} from 'next/server';
import {z} from 'zod';
import {fileCommandSchema} from '@/domain/files';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {deleteFile, listFiles, openFile, registerFile, uploadUrl} from '@/server/files';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  FILES_QUOTA: 409,
  SUBSCRIPTION_READ_ONLY: 403,
};
function failure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof AcademicError ? e.code : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const params = new URL(request.url).searchParams;
    const id = z.uuid().safeParse(params.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    if (params.has('open')) {
      const file = z.uuid().safeParse(params.get('open'));
      if (!file.success) return apiError('INVALID_INPUT', 400);
      return NextResponse.json(
        {url: await openFile(u.id, id.data, file.data)},
        {headers: {'Cache-Control': 'no-store'}}
      );
    }
    return NextResponse.json(await listFiles(u.id, id.data), {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `files:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = fileCommandSchema.safeParse(await readJson(request, 4096));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    if (cmd.data.action === 'upload-url')
      return NextResponse.json(await uploadUrl(cmd.data.workspaceId), {headers: {'Cache-Control': 'no-store'}});
    if (cmd.data.action === 'delete') {
      await deleteFile(u.id, cmd.data.workspaceId, cmd.data.fileId);
      return NextResponse.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
    }
    const {action: _action, ...file} = cmd.data;
    void _action;
    return NextResponse.json(await registerFile(u.id, file), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
