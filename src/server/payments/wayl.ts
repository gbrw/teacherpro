import 'server-only';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {readBytes} from '@/lib/http-body';
import {PaymentError, type PaymentProvider, type CheckoutInput, type ProviderPayment} from './provider';

const link = z.object({
  referenceId: z.uuid(),
  id: z.string().min(1).max(200),
  total: z.union([z.string().regex(/^\d+$/), z.int().nonnegative()]),
  currency: z.literal('IQD'),
  status: z.enum(['Created', 'Pending', 'Processing', 'Complete', 'Delivered', 'Cancelled', 'Rejected', 'Returned']),
  url: z.url(),
  completedAt: z.iso.datetime({offset: true}).nullable(),
});
export function verifyWaylSignature(raw: Uint8Array, signature: string | null, secret: string) {
  if (!signature || !/^[a-fA-F0-9]{64}$/.test(signature) || secret.length < 32) return false;
  return timingSafeEqual(Buffer.from(signature, 'hex'), createHmac('sha256', secret).update(raw).digest());
}
export class WaylProvider implements PaymentProvider {
  readonly environment = 'test' as const;
  constructor(
    private readonly token: string,
    private readonly webhookSecret: string,
    private readonly appUrl: string,
    private readonly transport: typeof fetch = fetch
  ) {
    const url = new URL(appUrl);
    if (token.length < 20 || webhookSecret.length < 32 || url.protocol !== 'https:' || url.username || url.password)
      throw new PaymentError('PAYMENTS_NOT_CONFIGURED');
  }
  private async request(path: string, body?: object) {
    let r: Response;
    try {
      r = await this.transport(`https://api.thewayl.com/api/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {'X-WAYL-AUTHENTICATION': this.token, ...(body ? {'Content-Type': 'application/json'} : {})},
        ...(body ? {body: JSON.stringify(body)} : {}),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new PaymentError('PROVIDER_UNAVAILABLE');
    }
    if (r.status === 404 && !body) return null;
    if (!r.ok)
      throw new PaymentError(r.status === 429 || r.status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED');
    try {
      const bytes = await readBytes(r.body, 65536);
      return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)).data;
    } catch {
      throw new PaymentError('INVALID_PROVIDER_RESPONSE');
    }
  }
  private payment(raw: unknown, referenceId: string): ProviderPayment {
    const parsed = link.safeParse(raw);
    if (!parsed.success) throw new PaymentError('INVALID_PROVIDER_RESPONSE');
    const v = parsed.data,
      amount = Number(v.total),
      url = new URL(v.url);
    if (
      v.referenceId !== referenceId ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      url.protocol !== 'https:' ||
      url.hostname !== 'checkout.thewayl.com' ||
      url.port ||
      url.username ||
      url.password
    )
      throw new PaymentError('INVALID_PROVIDER_RESPONSE');
    if (['Complete', 'Delivered'].includes(v.status) && !v.completedAt)
      throw new PaymentError('INVALID_PROVIDER_RESPONSE');
    return {
      referenceId,
      providerId: v.id,
      amountIqd: amount,
      currency: 'IQD',
      url: v.url,
      status: ['Complete', 'Delivered'].includes(v.status)
        ? 'paid'
        : ['Cancelled', 'Rejected', 'Returned'].includes(v.status)
          ? 'failed'
          : 'pending',
      completedAt: v.completedAt,
    };
  }
  async createCheckout(input: CheckoutInput) {
    // The caller claims a durable checkout once. A timeout is reconciled by GET;
    // POST is never automatically retried because the API promises no retry key.
    const raw = await this.request('links', {
      env: 'test',
      referenceId: input.referenceId,
      total: input.amountIqd,
      currency: 'IQD',
      customParameter: 'teacherpro:test',
      lineItem: [{label: input.label, amount: input.amountIqd, type: 'increase'}],
      webhookUrl: new URL('/api/payments/wayl/webhook', this.appUrl).href,
      webhookSecret: this.webhookSecret,
      redirectionUrl: new URL('/subscription', this.appUrl).href,
    });
    const result = this.payment(raw, input.referenceId);
    if (result.amountIqd !== input.amountIqd) throw new PaymentError('PAYMENT_MISMATCH');
    return result;
  }
  async verifyPayment(referenceId: string) {
    if (!z.uuid().safeParse(referenceId).success) throw new PaymentError('INVALID_INPUT');
    const raw = await this.request(`links/${encodeURIComponent(referenceId)}`);
    return raw === null ? null : this.payment(raw, referenceId);
  }
  handleWebhook(raw: Uint8Array, signature: string | null) {
    if (!verifyWaylSignature(raw, signature, this.webhookSecret)) throw new PaymentError('INVALID_SIGNATURE');
    try {
      const result = z.object({referenceId: z.uuid()}).parse(JSON.parse(Buffer.from(raw).toString('utf8')));
      return result;
    } catch {
      throw new PaymentError('INVALID_INPUT');
    }
  }
  async cancelSubscription(): Promise<never> {
    throw new PaymentError('RECURRING_PAYMENTS_UNSUPPORTED');
  }
  renewSubscription(input: CheckoutInput) {
    return this.createCheckout(input);
  }
}
export function waylReady() {
  if (process.env.PAYMENTS_MODE !== 'test') return false;
  try {
    new WaylProvider(
      process.env.WAYL_TEST_TOKEN ?? '',
      process.env.WAYL_TEST_WEBHOOK_SECRET ?? '',
      process.env.APP_URL ?? ''
    );
    return true;
  } catch {
    return false;
  }
}
export function waylProvider() {
  if (!waylReady()) throw new PaymentError('PAYMENTS_NOT_CONFIGURED');
  return new WaylProvider(process.env.WAYL_TEST_TOKEN!, process.env.WAYL_TEST_WEBHOOK_SECRET!, process.env.APP_URL!);
}
