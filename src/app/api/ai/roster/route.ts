import {NextResponse} from 'next/server';
import {z} from 'zod';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {aiFailure} from '@/server/ai-http';
import {readRoster} from '@/server/ai-tools';
import {sniffPicture} from '@/domain/feedback';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const maxBytes = 8 * 1024 * 1024;
// POST multipart {workspaceId, file}: names read from a photographed class list (PRO). The photo is only held in memory
// for the request; it is never stored or logged.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (Number(request.headers.get('content-length') ?? 0) > maxBytes + 64 * 1024)
      return apiError('INVALID_INPUT', 400);
    if (!(await rateLimit(request, `ai-roster:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const form = await request.formData();
    const ws = z.uuid().safeParse(form.get('workspaceId'));
    const file = form.get('file');
    if (!ws.success || !(file instanceof File) || file.size < 1 || file.size > maxBytes)
      return apiError('INVALID_INPUT', 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffPicture(bytes.subarray(0, 16));
    if (!mime) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await readRoster(u.id, ws.data, bytes, mime), {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return aiFailure(e);
  }
}
