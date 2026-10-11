export type CheckoutInput = {referenceId: string; amountIqd: number; label: string};
export type ProviderPayment = {
  referenceId: string;
  providerId: string;
  amountIqd: number;
  currency: 'IQD';
  status: 'pending' | 'paid' | 'failed';
  url: string;
  completedAt: string | null;
};
export interface PaymentProvider {
  readonly environment: 'test';
  createCheckout(input: CheckoutInput): Promise<ProviderPayment>;
  verifyPayment(referenceId: string): Promise<ProviderPayment | null>;
  handleWebhook(raw: Uint8Array, signature: string | null): {referenceId: string};
  cancelSubscription(): Promise<never>;
  renewSubscription(input: CheckoutInput): Promise<ProviderPayment>;
}
export class PaymentError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
