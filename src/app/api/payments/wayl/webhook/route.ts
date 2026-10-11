import {readiness} from '@/server/config';
import {apiError} from '@/server/http';
import {receiveWaylWebhook} from '@/server/billing';
import {PaymentError} from '@/server/payments/provider';
import {readBytes, InvalidBody} from '@/lib/http-body';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return apiError('INVALID_INPUT', 400);
  try {
    const raw = await readBytes(request.body, 65536);
    await receiveWaylWebhook(raw, request.headers.get('x-wayl-signature-256'));
    return Response.json({received: true}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    return e instanceof InvalidBody
      ? apiError('INVALID_INPUT', 400)
      : e instanceof PaymentError && e.code === 'INVALID_SIGNATURE'
        ? apiError('INVALID_SIGNATURE', 401)
        : e instanceof PaymentError && e.code === 'INVALID_INPUT'
          ? apiError('INVALID_INPUT', 400)
          : apiError('PAYMENT_VERIFICATION_UNAVAILABLE', 503);
  }
}
