export type PaymentProviderCode =
  | 'cod'
  | 'aps'
  | 'paytabs'
  | 'tap'
  | 'moyasar'
  | 'hyperpay'
  | 'checkout';

export type PaymentMethodCapability =
  | 'visa'
  | 'mastercard'
  | 'mada'
  | 'meeza'
  | 'apple_pay'
  | 'google_pay'
  | 'valu'
  | 'knet';

export type RefundStatus =
  | 'refund_requested'
  | 'refund_under_review'
  | 'refund_approved'
  | 'refund_processing'
  | 'refund_succeeded'
  | 'refund_failed'
  | 'refund_rejected';

export type ReconciliationState = 'unverified' | 'matched' | 'mismatch' | 'under_review';

export interface PaymentProviderStatus {
  code: PaymentProviderCode;
  priority: number;
  nameEn: string;
  nameAr: string;
  merchantCountry: string;
  supportedCountries: string[];
  supportedCurrencies: string[];
  enabledMethods: PaymentMethodCapability[];
  configured: boolean;
  environment: 'sandbox' | 'live' | 'unconfigured';
  requiredEnvVars: string[];
  supportsRefunds: boolean;
  supportsPartialRefunds: boolean;
  hostedCheckoutOnly: boolean;
  noteAr: string;
  noteEn: string;
}

export interface CreatePaymentSessionInput {
  orderNumber: string;
  amountCurrency: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  countryCode: string;
  returnUrl: string;
  webhookUrl: string;
  idempotencyKey: string;
  orderAccessToken: string;
  appBaseUrl: string;
}

export interface HostedRedirectFormSpec {
  actionUrl: string;
  fields: Record<string, string>;
}

export interface CreatePaymentSessionResult {
  provider: PaymentProviderCode;
  configured: boolean;
  sessionId: string;
  transactionReference: string;
  checkoutUrl: string | null;
  hostedForm?: HostedRedirectFormSpec | null;
  status: 'pending' | 'cod_pending_confirmation' | 'not_configured' | 'gateway_error';
  messageEn: string;
  messageAr: string;
}

export interface VerifyPaymentStatusInput {
  orderNumber: string;
  providerSessionId: string;
  transactionReference: string;
  expectedAmountCurrency: number;
  currency: string;
}

export interface VerifyPaymentStatusResult {
  reachable: boolean;
  status: 'paid' | 'pending' | 'failed' | 'refunded' | 'partially_refunded' | 'unknown';
  providerStatus: string;
  transactionReference: string;
  amountCurrency?: number;
  currency?: string;
  paymentMethodDetail?: string;
  gatewayFeeCurrency?: number;
  failureReason?: string;
}

export interface ExecuteRefundInput {
  refundNumber: string;
  orderNumber: string;
  originalTransactionRef: string;
  providerSessionId: string;
  amountCurrency: number;
  currency: string;
  reason: string;
  idempotencyKey: string;
}

export interface ExecuteRefundResult {
  reachable: boolean;
  outcome: 'succeeded' | 'processing' | 'failed' | 'rejected';
  externalRefundRef: string;
  providerStatus: string;
  gatewayFeeCurrency?: number;
  failureReason?: string;
}

export interface VerifyRefundStatusInput {
  refundNumber: string;
  orderNumber: string;
  externalRefundRef: string;
  originalTransactionRef: string;
  currency: string;
}

export interface VerifyRefundStatusResult {
  reachable: boolean;
  status: 'refund_succeeded' | 'refund_processing' | 'refund_failed' | 'refund_rejected' | 'unknown';
  providerStatus: string;
  externalRefundRef: string;
  amountCurrency?: number;
  gatewayFeeCurrency?: number;
  failureReason?: string;
}

export interface ParsedWebhookEvent {
  externalEventId: string;
  eventType:
    | 'payment.succeeded'
    | 'payment.failed'
    | 'payment.refunded'
    | 'refund.succeeded'
    | 'refund.failed'
    | 'refund.rejected';
  orderNumber: string;
  transactionReference?: string;
  externalRefundRef?: string;
  refundNumber?: string;
  amountCurrency?: number;
  currency?: string;
  gatewayFeeCurrency?: number;
  paymentMethodDetail?: string;
  providerStatus?: string;
  failureReason?: string;
}

export interface PaymentProviderAdapter {
  code: PaymentProviderCode;
  priority: number;
  getStatus(): PaymentProviderStatus;
  createCheckoutSession(input: CreatePaymentSessionInput): Promise<CreatePaymentSessionResult>;
  verifyPaymentStatus(input: VerifyPaymentStatusInput): Promise<VerifyPaymentStatusResult>;
  executeRefund(input: ExecuteRefundInput): Promise<ExecuteRefundResult>;
  verifyRefundStatus(input: VerifyRefundStatusInput): Promise<VerifyRefundStatusResult>;
  verifyWebhook(params: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: string;
    body: Record<string, unknown>;
  }): { verified: boolean; reason?: string };
  parseWebhook(body: Record<string, unknown>): ParsedWebhookEvent | null;
}
