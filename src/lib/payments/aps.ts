import crypto from 'node:crypto';
import { safeCompareString } from '../security.ts';
import { toCurrencyMinorUnits } from './refundLogic.ts';
import type {
  CreatePaymentSessionInput,
  CreatePaymentSessionResult,
  ExecuteRefundInput,
  ExecuteRefundResult,
  ParsedWebhookEvent,
  PaymentMethodCapability,
  PaymentProviderAdapter,
  PaymentProviderStatus,
  VerifyPaymentStatusInput,
  VerifyPaymentStatusResult,
  VerifyRefundStatusInput,
  VerifyRefundStatusResult,
} from './types.ts';

function getApsConfig() {
  const merchantIdentifier = process.env['APS_MERCHANT_IDENTIFIER']?.trim() || '';
  const accessCode = process.env['APS_ACCESS_CODE']?.trim() || '';
  const shaRequestPhrase = process.env['APS_SHA_REQUEST_PHRASE']?.trim() || '';
  const shaResponsePhrase = process.env['APS_SHA_RESPONSE_PHRASE']?.trim() || shaRequestPhrase;
  const shaAlgorithm = (process.env['APS_SHA_TYPE']?.trim().toLowerCase() === 'sha512' ? 'sha512' : 'sha256') as
    | 'sha256'
    | 'sha512';
  const envMode: 'live' | 'sandbox' = process.env['APS_ENV']?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  const hasRealCredentials = Boolean(merchantIdentifier && accessCode && shaRequestPhrase);

  const enabledMethodsRaw = process.env['APS_ENABLED_METHODS']?.trim() || '';
  const validMethods: PaymentMethodCapability[] = [
    'visa',
    'mastercard',
    'mada',
    'meeza',
    'apple_pay',
    'google_pay',
    'valu',
  ];
  const enabledMethods = enabledMethodsRaw
    ? enabledMethodsRaw
        .split(',')
        .map((m) => m.trim().toLowerCase() as PaymentMethodCapability)
        .filter((m) => validMethods.includes(m))
    : [];

  return {
    merchantIdentifier,
    accessCode,
    shaRequestPhrase,
    shaResponsePhrase,
    shaAlgorithm,
    envMode,
    hasRealCredentials,
    enabledMethods,
    checkoutEndpoint:
      envMode === 'live'
        ? 'https://checkout.payfort.com/FortAPI/paymentPage'
        : 'https://sbcheckout.payfort.com/FortAPI/paymentPage',
    apiEndpoint:
      envMode === 'live'
        ? 'https://paymentservices.payfort.com/FortAPI/paymentApi'
        : 'https://sbpaymentservices.payfort.com/FortAPI/paymentApi',
  };
}

/**
 * Official Amazon Payment Services (PayFort) SHA Signature calculation:
 * 1. Exclude `signature`.
 * 2. Sort parameter names in ascending ASCII order.
 * 3. Concatenate `key=value` without separators.
 * 4. Wrap with SHA phrase at start and end, then hash with SHA-256 or SHA-512.
 */
export function computeApsSignature(
  params: Record<string, string | number | undefined | null>,
  shaPhrase: string,
  algorithm: 'sha256' | 'sha512' = 'sha256',
): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'signature' && params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const joined = keys.map((k) => `${k}=${String(params[k])}`).join('');
  return crypto.createHash(algorithm).update(`${shaPhrase}${joined}${shaPhrase}`, 'utf8').digest('hex');
}

export function verifyApsSignature(
  params: Record<string, unknown>,
  shaResponsePhrase: string,
  algorithm: 'sha256' | 'sha512' = 'sha256',
): boolean {
  const provided = typeof params['signature'] === 'string' ? params['signature'].trim() : '';
  if (!provided || !shaResponsePhrase) return false;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === 'signature' || v === undefined || v === null || typeof v === 'object') continue;
    flat[k] = String(v);
  }
  const expected = computeApsSignature(flat, shaResponsePhrase, algorithm);
  return safeCompareString(provided.toLowerCase(), expected.toLowerCase());
}

export class ApsPaymentAdapter implements PaymentProviderAdapter {
  code = 'aps' as const;
  priority = 1;

  getStatus(): PaymentProviderStatus {
    const cfg = getApsConfig();
    return {
      code: 'aps',
      priority: 1,
      nameEn: 'Amazon Payment Services (PayFort)',
      nameAr: 'أمازون لخدمات الدفع (Amazon Payment Services)',
      merchantCountry: process.env['MERCHANT_COUNTRY']?.trim().toUpperCase() || 'EG',
      supportedCountries: ['EG', 'SA', 'AE', 'QA', 'OM', 'KW', 'BH'],
      supportedCurrencies: ['EGP', 'SAR', 'AED'],
      enabledMethods: cfg.enabledMethods,
      configured: cfg.hasRealCredentials,
      environment: cfg.hasRealCredentials ? cfg.envMode : 'unconfigured',
      requiredEnvVars: [
        'APS_MERCHANT_IDENTIFIER',
        'APS_ACCESS_CODE',
        'APS_SHA_REQUEST_PHRASE',
        'APS_SHA_RESPONSE_PHRASE',
      ],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: cfg.hasRealCredentials
        ? 'بوابة دفع إلكترونية معتمدة عبر Amazon Payment Services.'
        : 'بوابة دفع إلكترونية معتمدة — بانتظار ربط بيانات حساب التاجر.',
      noteEn: cfg.hasRealCredentials
        ? 'Approved Hosted Checkout via Amazon Payment Services.'
        : 'Approved Hosted Checkout — awaiting merchant account credentials.',
    };
  }

  async createCheckoutSession(input: CreatePaymentSessionInput): Promise<CreatePaymentSessionResult> {
    const cfg = getApsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        provider: 'aps',
        configured: false,
        sessionId: '',
        transactionReference: '',
        checkoutUrl: null,
        status: 'not_configured',
        messageEn: 'Your order is registered. Online payment via Amazon Payment Services will be completed once merchant credentials are linked.',
        messageAr: 'تم تسجيل طلبك بنجاح. تتفعل صفحة الدفع المباشر فور ربط بيانات حساب التاجر لدى بوابة الدفع المعتمدة.',
      };
    }

    const minorAmount = String(toCurrencyMinorUnits(input.amountCurrency, input.currency));
    const returnUrl = `${input.returnUrl}?order=${encodeURIComponent(input.orderNumber)}&provider=aps&token=${encodeURIComponent(input.orderAccessToken)}`;

    const formFields: Record<string, string> = {
      command: 'PURCHASE',
      access_code: cfg.accessCode,
      merchant_identifier: cfg.merchantIdentifier,
      merchant_reference: input.orderNumber,
      amount: minorAmount,
      currency: input.currency.toUpperCase(),
      language: 'ar',
      customer_email: input.customerEmail,
      customer_name: input.customerName.slice(0, 40),
      order_description: `Maison Al-Areeq Order ${input.orderNumber}`,
      return_url: returnUrl,
    };
    formFields['signature'] = computeApsSignature(formFields, cfg.shaRequestPhrase, cfg.shaAlgorithm);

    const launchUrl = `${input.appBaseUrl}/api/payments/aps/launch/${encodeURIComponent(
      input.orderNumber,
    )}?token=${encodeURIComponent(input.orderAccessToken)}`;

    return {
      provider: 'aps',
      configured: true,
      sessionId: `aps_${input.orderNumber}`,
      transactionReference: '',
      checkoutUrl: launchUrl,
      hostedForm: {
        actionUrl: cfg.checkoutEndpoint,
        fields: formFields,
      },
      status: 'pending',
      messageEn: 'APS Hosted Checkout session ready. Redirecting securely to Amazon Payment Services.',
      messageAr: 'تم إنشاء جلسة الدفع المستضافة لدى Amazon Payment Services. جاري التحويل الآمن...',
    };
  }

  async verifyPaymentStatus(input: VerifyPaymentStatusInput): Promise<VerifyPaymentStatusResult> {
    const cfg = getApsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: 'NOT_CONFIGURED',
        transactionReference: input.transactionReference,
      };
    }

    try {
      const payload: Record<string, string> = {
        query_command: 'CHECK_STATUS',
        access_code: cfg.accessCode,
        merchant_identifier: cfg.merchantIdentifier,
        merchant_reference: input.orderNumber,
        language: 'en',
        ...(input.transactionReference ? { fort_id: input.transactionReference } : {}),
      };
      payload['signature'] = computeApsSignature(payload, cfg.shaRequestPhrase, cfg.shaAlgorithm);

      const res = await fetch(cfg.apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json()) as Record<string, unknown>;
      const statusCode = String(data['transaction_status'] ?? data['status'] ?? '');
      const fortId = String(data['fort_id'] ?? input.transactionReference ?? '');

      // APS transaction_status: 14 = Purchase Success, 02 = Auth Success, 00/13 = Failed/Invalid, 06/18 = Refunded
      let normalized: VerifyPaymentStatusResult['status'] = 'pending';
      if (statusCode === '14' || statusCode === '02') {
        normalized = 'paid';
      } else if (statusCode === '06' || statusCode === '18') {
        normalized = 'refunded';
      } else if (['00', '01', '03', '07', '08', '10', '13', '19'].includes(statusCode)) {
        normalized = 'failed';
      }

      const rawAmount = Number(data['amount']);
      const decimals = input.currency === 'KWD' || input.currency === 'BHD' || input.currency === 'OMR' ? 3 : 2;
      const parsedAmount = Number.isFinite(rawAmount) ? rawAmount / Math.pow(10, decimals) : undefined;

      return {
        reachable: res.ok,
        status: normalized,
        providerStatus: `${statusCode}:${String(data['response_message'] ?? '')}`.slice(0, 120),
        transactionReference: fortId,
        amountCurrency: parsedAmount,
        currency: typeof data['currency'] === 'string' ? data['currency'] : input.currency,
        paymentMethodDetail: typeof data['payment_option'] === 'string' ? data['payment_option'].toLowerCase() : undefined,
        failureReason: normalized === 'failed' ? String(data['response_message'] ?? 'Payment declined') : undefined,
      };
    } catch {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: 'CONNECTION_ERROR',
        transactionReference: input.transactionReference,
      };
    }
  }

  async executeRefund(input: ExecuteRefundInput): Promise<ExecuteRefundResult> {
    const cfg = getApsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        reachable: false,
        outcome: 'failed',
        externalRefundRef: '',
        providerStatus: 'NOT_CONFIGURED',
        failureReason: 'APS merchant credentials are not configured.',
      };
    }

    try {
      const payload: Record<string, string> = {
        command: 'REFUND',
        access_code: cfg.accessCode,
        merchant_identifier: cfg.merchantIdentifier,
        merchant_reference: input.orderNumber,
        amount: String(toCurrencyMinorUnits(input.amountCurrency, input.currency)),
        currency: input.currency.toUpperCase(),
        language: 'en',
        ...(input.originalTransactionRef ? { fort_id: input.originalTransactionRef } : {}),
        order_description: `Refund ${input.refundNumber}`.slice(0, 150),
      };
      payload['signature'] = computeApsSignature(payload, cfg.shaRequestPhrase, cfg.shaAlgorithm);

      const res = await fetch(cfg.apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      const data = (await res.json()) as Record<string, unknown>;
      const statusCode = String(data['status'] ?? '');
      const fortId = String(data['fort_id'] ?? '');
      const msg = String(data['response_message'] ?? '');

      if (statusCode === '06' || statusCode === '18') {
        return {
          reachable: true,
          outcome: 'succeeded',
          externalRefundRef: fortId || input.refundNumber,
          providerStatus: `${statusCode}:${msg}`,
        };
      }
      if (statusCode === '19') {
        return {
          reachable: true,
          outcome: 'processing',
          externalRefundRef: fortId,
          providerStatus: `${statusCode}:${msg}`,
        };
      }
      return {
        reachable: true,
        outcome: 'rejected',
        externalRefundRef: fortId,
        providerStatus: `${statusCode}:${msg}`,
        failureReason: msg || 'Refund rejected by Amazon Payment Services',
      };
    } catch {
      return {
        reachable: false,
        outcome: 'processing',
        externalRefundRef: '',
        providerStatus: 'CONNECTION_TIMEOUT',
        failureReason: 'Connection error while contacting APS; refund marked processing for verification.',
      };
    }
  }

  async verifyRefundStatus(input: VerifyRefundStatusInput): Promise<VerifyRefundStatusResult> {
    const check = await this.verifyPaymentStatus({
      orderNumber: input.orderNumber,
      providerSessionId: '',
      transactionReference: input.externalRefundRef || input.originalTransactionRef,
      expectedAmountCurrency: 0,
      currency: input.currency,
    });
    if (!check.reachable) {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: check.providerStatus,
        externalRefundRef: input.externalRefundRef,
      };
    }
    if (check.status === 'refunded') {
      return {
        reachable: true,
        status: 'refund_succeeded',
        providerStatus: check.providerStatus,
        externalRefundRef: check.transactionReference || input.externalRefundRef,
        amountCurrency: check.amountCurrency,
      };
    }
    return {
      reachable: true,
      status: 'refund_processing',
      providerStatus: check.providerStatus,
      externalRefundRef: check.transactionReference || input.externalRefundRef,
    };
  }

  verifyWebhook(params: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: string;
    body: Record<string, unknown>;
  }): { verified: boolean; reason?: string } {
    const cfg = getApsConfig();
    if (!cfg.shaResponsePhrase) {
      return { verified: false, reason: 'APS SHA response phrase is not configured on server' };
    }
    if (verifyApsSignature(params.body, cfg.shaResponsePhrase, cfg.shaAlgorithm)) {
      return { verified: true };
    }
    return { verified: false, reason: 'Invalid APS webhook SHA signature' };
  }

  parseWebhook(body: Record<string, unknown>): ParsedWebhookEvent | null {
    const orderNumber = String(body['merchant_reference'] ?? body['orderNumber'] ?? '').trim();
    if (!orderNumber) return null;

    const command = String(body['command'] ?? '').toUpperCase();
    const status = String(body['status'] ?? body['transaction_status'] ?? '');
    const fortId = String(body['fort_id'] ?? '').trim();
    const currency = typeof body['currency'] === 'string' ? body['currency'].toUpperCase() : undefined;
    const rawAmount = Number(body['amount']);
    const decimals = currency === 'KWD' || currency === 'BHD' || currency === 'OMR' ? 3 : 2;
    const amountCurrency = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount / Math.pow(10, decimals) : undefined;

    let eventType: ParsedWebhookEvent['eventType'] = 'payment.failed';
    if (command === 'REFUND' || status === '06' || status === '18') {
      eventType = status === '06' || status === '18' ? 'refund.succeeded' : 'refund.failed';
    } else if (status === '14' || status === '02') {
      eventType = 'payment.succeeded';
    }

    const externalEventId =
      String(body['eventId'] ?? '') || `aps_${fortId || orderNumber}_${command || 'EVT'}_${status || '00'}`;

    return {
      externalEventId,
      eventType,
      orderNumber,
      transactionReference: command === 'REFUND' ? undefined : fortId || undefined,
      externalRefundRef: command === 'REFUND' ? fortId || undefined : undefined,
      amountCurrency,
      currency,
      paymentMethodDetail: typeof body['payment_option'] === 'string' ? body['payment_option'].toLowerCase() : undefined,
      providerStatus: `${status}:${String(body['response_message'] ?? '')}`.slice(0, 120),
      failureReason: eventType.includes('failed') ? String(body['response_message'] ?? 'Declined') : undefined,
    };
  }
}
