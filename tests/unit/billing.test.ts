vi.mock('server-only', () => ({}));
import {it, expect, vi} from 'vitest';
import {createHmac} from 'node:crypto';
import {
  featureKeys,
  billingCommandSchema,
  requireFeature,
  requireReportFeatures,
  planConfigSchema,
} from '@/domain/billing';
import {createDemoBilling} from '@/demo/billing-fixtures';
import {WaylProvider, verifyWaylSignature} from '@/server/payments/wayl';
const secret = 'secret'.repeat(8),
  token = 'token'.repeat(8),
  referenceId = crypto.randomUUID(),
  raw = Buffer.from(`{ "referenceId": "${referenceId}" }`);
const record = {
  referenceId,
  id: 'provider-1',
  total: '10000',
  currency: 'IQD',
  status: 'Complete',
  url: 'https://checkout.thewayl.com/pay/ABCD',
  completedAt: '2026-10-09T10:00:00Z',
};
it('expiry, malformed dates, disabled features and delinquent states deny paid tools', () => {
  const e = createDemoBilling().subscription.entitlements;
  expect(() => requireFeature(e, 'offline_mode')).not.toThrow();
  for (const status of ['past_due', 'canceled', 'expired'] as const)
    expect(() => requireFeature({...e, status}, 'export_pdf')).toThrow('SUBSCRIPTION_READ_ONLY');
  for (const endsAt of ['bad', '2000-01-01T00:00:00Z'])
    expect(() => requireFeature({...e, endsAt}, 'offline_mode')).toThrow('SUBSCRIPTION_READ_ONLY');
  expect(() => requireFeature({...e, features: {...e.features, offline_mode: false}}, 'offline_mode')).toThrow(
    'FEATURE_NOT_ENABLED'
  );
});
it('report formats and advanced report kinds require their own entitlements', () => {
  const e = createDemoBilling().subscription.entitlements;
  expect(() => requireReportFeatures(e, 'print', 'grades')).not.toThrow();
  expect(() => requireReportFeatures({...e, features: {...e.features, export_excel: false}}, 'csv', 'grades')).toThrow(
    'FEATURE_NOT_ENABLED'
  );
  expect(() =>
    requireReportFeatures({...e, features: {...e.features, advanced_reports: false}}, 'print', 'monthly')
  ).toThrow('FEATURE_NOT_ENABLED');
  expect(() =>
    requireReportFeatures({...e, features: {...e.features, advanced_analytics: false}}, 'xlsx', 'passFail')
  ).toThrow('FEATURE_NOT_ENABLED');
});
it('checkout commands never accept client amounts, statuses or actor identities', () => {
  const cmd = {
    action: 'checkout.create',
    workspaceId: crypto.randomUUID(),
    workspaceVersion: 1,
    operationId: crypto.randomUUID(),
    planId: crypto.randomUUID(),
  };
  expect(billingCommandSchema.safeParse(cmd).success).toBe(true);
  for (const patch of [{amountIqd: 1}, {status: 'paid'}, {actorId: crypto.randomUUID()}])
    expect(billingCommandSchema.safeParse({...cmd, ...patch}).success).toBe(false);
});
it('commercial plan configuration is explicit and strict', () => {
  const p = createDemoBilling().plans[0];
  const input = {
    code: 'basic',
    name: 'أساسية',
    priceIqd: 10000,
    periodMonths: 1,
    published: true,
    features: p.features,
    limits: p.limits,
  };
  expect(planConfigSchema.safeParse(input).success).toBe(true);
  expect(planConfigSchema.safeParse({...input, priceIqd: 0}).success).toBe(false);
  expect(planConfigSchema.safeParse({...input, features: {export_pdf: true}}).success).toBe(false);
  expect(featureKeys).toHaveLength(10);
});
it('Wayl signatures require exact raw bytes, strict hex and constant-length HMAC', () => {
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  expect(verifyWaylSignature(raw, signature, secret)).toBe(true);
  expect(verifyWaylSignature(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))), signature, secret)).toBe(false);
  for (const s of [null, '', signature + '00', signature.slice(2), 'g'.repeat(64)])
    expect(verifyWaylSignature(raw, s, secret)).toBe(false);
  const p = new WaylProvider(token, secret, 'https://staging.example.com');
  expect(p.handleWebhook(raw, signature)).toEqual({referenceId});
  expect(() => p.handleWebhook(raw, '0'.repeat(64))).toThrow('INVALID_SIGNATURE');
});
it('Wayl checkout sends only sandbox IQD and keeps server secrets in server requests', async () => {
  let payload: Record<string, unknown> = {};
  const transport = async (url: RequestInfo | URL, init?: RequestInit) => {
    expect(String(url)).toBe('https://api.thewayl.com/api/v1/links');
    payload = JSON.parse(init!.body as string);
    return Response.json({data: {...record, status: 'Created', completedAt: null}}, {status: 201});
  };
  const p = new WaylProvider(token, secret, 'https://staging.example.com', transport);
  const r = await p.createCheckout({referenceId, amountIqd: 10000, label: 'Plan'});
  expect(payload.env).toBe('test');
  expect(payload.total).toBe(10000);
  expect(payload.currency).toBe('IQD');
  expect(r.status).toBe('pending');
  expect(JSON.stringify(r)).not.toContain(secret);
  expect(JSON.stringify(r)).not.toContain(token);
});
it('timeouts never retry POST or create a second payment link', async () => {
  let calls = 0;
  const p = new WaylProvider(token, secret, 'https://staging.example.com', async () => {
    calls++;
    throw new Error('timeout');
  });
  await expect(p.createCheckout({referenceId, amountIqd: 10000, label: 'Plan'})).rejects.toThrow(
    'PROVIDER_UNAVAILABLE'
  );
  expect(calls).toBe(1);
});
it('provider retrieval rejects wrong identity, amount, currency and unsafe redirects', async () => {
  for (const patch of [
    {referenceId: crypto.randomUUID()},
    {total: '1.1'},
    {currency: 'USD'},
    {completedAt: null},
    {url: 'https://evil.example/pay'},
    {url: 'https://checkout.thewayl.com:8443/pay'},
    {url: 'https://user@checkout.thewayl.com/pay'},
  ]) {
    const p = new WaylProvider(token, secret, 'https://staging.example.com', async () =>
      Response.json({data: {...record, ...patch}})
    );
    await expect(p.verifyPayment(referenceId)).rejects.toThrow('INVALID_PROVIDER_RESPONSE');
  }
  const p = new WaylProvider(token, secret, 'https://staging.example.com', async () =>
    Response.json({data: {...record, total: '9999'}})
  );
  await expect(p.createCheckout({referenceId, amountIqd: 10000, label: 'Plan'})).rejects.toThrow('PAYMENT_MISMATCH');
});
it('confirmed retrieval is separated from redirects and recurring billing is unsupported', async () => {
  const p = new WaylProvider(token, secret, 'https://staging.example.com', async () => Response.json({data: record}));
  expect((await p.verifyPayment(referenceId))?.status).toBe('paid');
  await expect(p.cancelSubscription()).rejects.toThrow('RECURRING_PAYMENTS_UNSUPPORTED');
  const missing = new WaylProvider(
    token,
    secret,
    'https://staging.example.com',
    async () => new Response(null, {status: 404})
  );
  expect(await missing.verifyPayment(referenceId)).toBeNull();
  expect(() => new WaylProvider(token, secret, 'http://localhost:3000')).toThrow('PAYMENTS_NOT_CONFIGURED');
});
