import {NextResponse} from 'next/server';
import {z} from 'zod';
import {billingCommandSchema} from '@/domain/billing';
import {AcademicError} from '@/domain/academic';
import {PaymentError} from '@/server/payments/provider';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
import {getBilling, mutateBilling} from '@/server/billing';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
function failure(e: unknown) {
  const code = e instanceof AcademicError || e instanceof PaymentError ? e.code : e instanceof Error ? e.message : '';
  const codes: Record<string, number> = {
    INVALID_INPUT: 400,
    FORBIDDEN: 403,
    FEATURE_DISABLED: 403,
    NOT_FOUND: 404,
    VERSION_CONFLICT: 409,
    OPERATION_CONFLICT: 409,
    CHECKOUT_PENDING: 409,
    PLAN_UNAVAILABLE: 409,
    CHECKOUT_UNRESOLVED: 409,
    PAYMENT_MISMATCH: 409,
    PAYMENTS_NOT_CONFIGURED: 503,
    PROVIDER_UNAVAILABLE: 503,
    PROVIDER_REJECTED: 502,
    INVALID_PROVIDER_RESPONSE: 502,
  };
  return apiError(
    e instanceof InvalidBody ? 'INVALID_INPUT' : codes[code] ? code : 'SERVICE_UNAVAILABLE',
    e instanceof InvalidBody ? 400 : (codes[code] ?? 503)
  );
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await getBilling(u.id, id.data)}, {headers: {'Cache-Control': 'no-store'}});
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
    if (!(await rateLimit(request, `billing:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const cmd = billingCommandSchema.safeParse(await readJson(request, 8192));
    if (!cmd.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json({state: await mutateBilling(u.id, cmd.data)}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return failure(e);
  }
}
