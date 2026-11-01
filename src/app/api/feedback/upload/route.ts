import {NextResponse} from 'next/server';
import {maxPictureSize} from '@/domain/feedback';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {feedbackFailure, noStore} from '@/server/feedback-http';
import {uploadPicture} from '@/server/feedback';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// One picture per request (PNG, JPEG or WebP up to 3 MB), checked by its bytes before it is stored privately.
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (Number(request.headers.get('content-length') ?? 0) > maxPictureSize + 64 * 1024)
      return apiError('INVALID_INPUT', 400);
    if (!(await rateLimit(request, `feedback-upload:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const file = (await request.formData()).get('file');
    if (!(file instanceof File)) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await uploadPicture(u.id, file), noStore);
  } catch (e) {
    return feedbackFailure(e);
  }
}
