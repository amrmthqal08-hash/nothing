import { verifyHmacSignature } from '../security.ts';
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

function getPayTabsConfig() {
  const profileId = process.env['PAYTABS_PROFILE_ID']?.trim() || '';
  const serverKey = process.env['PAYTABS_SERVER_KEY']?.trim() || '';
  const region = (process.env['PAYTABS_REGION']?.trim().toLowerCase() || 'egypt') as 'egypt' | 'sa' | 'global';
  const envMode: 'live' | 'sandbox' = process.env['PAYTABS_ENV']?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  const hasRealCredentials = Boolean(profileId && serverKey);

  const domainMap: Record<string, string> = {
    egypt: 'https://secure-egypt.paytabs.com',
    sa: 'https://secure.paytabs.sa',
    global: 'https://secure.paytabs.com',
  };
  const baseUrl = process.env['PAYTABS_BASE_URL']?.trim() || domainMap[region] || domainMap.egypt;

  const enabledMethodsRaw = process.env['PAYTABS_ENABLED_METHODS']?.trim() || '';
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
    profileId,
    serverKey,
    region,
    baseUrl,
    envMode,
    hasRealCredentials,
    enabledMethods,
  };
}

export function verifyPayTabsWebhookSignature(rawBody: string, signatureHeader: string, serverKey: string): boolean {
  return verifyHmacSignature(rawBody, signatureHeader, serverKey);
}

export class PayTabsPaymentAdapter implements PaymentProviderAdapter {
  code = 'paytabs' as const;
  priority = 2;

  getStatus(): PaymentProviderStatus {
    const cfg = getPayTabsConfig();
    return {
      code: 'paytabs',
      priority: 2,
      nameEn: 'PayTabs Egypt & GCC',
      nameAr: 'باي تابس مصر والخليج (PayTabs Egypt)',
      merchantCountry: process.env['MERCHANT_COUNTRY']?.trim().toUpperCase() || 'EG',
      supportedCountries: ['EG', 'SA', 'AE', 'OM', 'QA', 'KW', 'BH'],
      supportedCurrencies: ['EGP', 'SAR', 'AED'],
      enabledMethods: cfg.enabledMethods,
      configured: cfg.hasRealCredentials,
      environment: cfg.hasRealCredentials ? cfg.envMode : 'unconfigured',
      requiredEnvVars: ['PAYTABS_PROFILE_ID', 'PAYTABS_SERVER_KEY'],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: cfg.hasRealCredentials
        ? 'بوابة دفع إلكترونية معتمدة عبر PayTabs Egypt.'
        : 'بوابة دفع إلكترونية معتمدة — بانتظار ربط بيانات حساب التاجر.',
      noteEn: cfg.hasRealCredentials
        ? 'Approved Hosted Checkout via PayTabs Egypt.'
        : 'Approved Hosted Checkout — awaiting merchant account credentials.',
    };
  }

  async createCheckoutSession(input: CreatePaymentSessionInput): Promise<CreatePaymentSessionResult> {
    const cfg = getPayTabsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        provider: 'paytabs',
        configured: false,
        sessionId: '',
        transactionReference: '',
        checkoutUrl: null,
        status: 'not_configured',
        messageEn: 'Your order is registered. Online payment via PayTabs Egypt will be completed once merchant credentials are linked.',
        messageAr: 'تم تسجيل طلبك بنجاح. تتفعل صفحة الدفع المباشر فور ربط بيانات حساب التاجر لدى بوابة الدفع المعتمدة.',
      };
    }

    try {
      const returnUrl = `${input.returnUrl}?order=${encodeURIComponent(input.orderNumber)}&provider=paytabs&token=${encodeURIComponent(
        input.orderAccessToken,
      )}`;
      const res = await fetch(`${cfg.baseUrl}/payment/request`, {
        method: 'POST',
        headers: {
          Authorization: cfg.serverKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          profile_id: Number(cfg.profileId) || cfg.profileId,
          tran_type: 'sale',
          tran_class: 'ecom',
          cart_id: input.orderNumber,
          cart_currency: input.currency.toUpperCase(),
          cart_amount: input.amountCurrency,
          cart_description: `Maison Al-Areeq Order ${input.orderNumber}`,
          paypage_lang: 'ar',
          callback: input.webhookUrl,
          return: returnUrl,
          customer_details: {
            name: input.customerName,
            email: input.customerEmail,
            phone: input.customerPhone,
            country: input.countryCode,
          },
          hide_shipping: true,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json()) as { tran_ref?: string; redirect_url?: string; message?: string };
      if (res.ok && json.redirect_url && json.tran_ref) {
        return {
          provider: 'paytabs',
          configured: true,
          sessionId: json.tran_ref,
          transactionReference: json.tran_ref,
          checkoutUrl: json.redirect_url,
          status: 'pending',
          messageEn: 'PayTabs Hosted Payment Page initialized. Redirecting securely.',
          messageAr: 'تم إنشاء صفحة الدفع المستضافة عبر PayTabs. جاري التحويل الآمن...',
        };
      }

      return {
        provider: 'paytabs',
        configured: true,
        sessionId: '',
        transactionReference: '',
        checkoutUrl: null,
        status: 'gateway_error',
        messageEn: json.message || 'Unable to initialize PayTabs checkout session.',
        messageAr: 'تعذر تهيئة جلسة الدفع عبر PayTabs حالياً. يمكنك إعادة المحاولة.',
      };
    } catch {
      return {
        provider: 'paytabs',
        configured: true,
        sessionId: '',
        transactionReference: '',
        checkoutUrl: null,
        status: 'gateway_error',
        messageEn: 'Temporary connection error while contacting PayTabs.',
        messageAr: 'تعذر الاتصال ببوابة PayTabs مؤقتاً. يرجى إعادة المحاولة.',
      };
    }
  }

  async verifyPaymentStatus(input: VerifyPaymentStatusInput): Promise<VerifyPaymentStatusResult> {
    const cfg = getPayTabsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: 'NOT_CONFIGURED',
        transactionReference: input.transactionReference || input.providerSessionId,
      };
    }

    const tranRef = input.transactionReference || input.providerSessionId;
    if (!tranRef) {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: 'MISSING_TRAN_REF',
        transactionReference: '',
      };
    }

    try {
      const res = await fetch(`${cfg.baseUrl}/payment/query`, {
        method: 'POST',
        headers: {
          Authorization: cfg.serverKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          profile_id: Number(cfg.profileId) || cfg.profileId,
          tran_ref: tranRef,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json()) as {
        tran_ref?: string;
        cart_amount?: string | number;
        cart_currency?: string;
        payment_result?: { response_status?: string; response_message?: string };
        payment_info?: { payment_method?: string; card_scheme?: string };
      };

      const respStatus = json.payment_result?.response_status || '';
      let normalized: VerifyPaymentStatusResult['status'] = 'pending';
      if (respStatus === 'A') normalized = 'paid';
      else if (['D', 'E', 'V', 'C'].includes(respStatus)) normalized = 'failed';

      return {
        reachable: res.ok,
        status: normalized,
        providerStatus: `${respStatus}:${json.payment_result?.response_message ?? ''}`,
        transactionReference: json.tran_ref || tranRef,
        amountCurrency: json.cart_amount !== undefined ? Number(json.cart_amount) : undefined,
        currency: json.cart_currency || input.currency,
        paymentMethodDetail: (json.payment_info?.card_scheme || json.payment_info?.payment_method || '').toLowerCase() || undefined,
        failureReason: normalized === 'failed' ? json.payment_result?.response_message : undefined,
      };
    } catch {
      return {
        reachable: false,
        status: 'unknown',
        providerStatus: 'CONNECTION_ERROR',
        transactionReference: tranRef,
      };
    }
  }

  async executeRefund(input: ExecuteRefundInput): Promise<ExecuteRefundResult> {
    const cfg = getPayTabsConfig();
    if (!cfg.hasRealCredentials) {
      return {
        reachable: false,
        outcome: 'failed',
        externalRefundRef: '',
        providerStatus: 'NOT_CONFIGURED',
        failureReason: 'PayTabs merchant credentials are not configured.',
      };
    }

    const origRef = input.originalTransactionRef || input.providerSessionId;
    if (!origRef) {
      return {
        reachable: false,
        outcome: 'rejected',
        externalRefundRef: '',
        providerStatus: 'MISSING_TRAN_REF',
        failureReason: 'Original PayTabs transaction reference is missing.',
      };
    }

    try {
      const res = await fetch(`${cfg.baseUrl}/payment/request`, {
        method: 'POST',
        headers: {
          Authorization: cfg.serverKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          profile_id: Number(cfg.profileId) || cfg.profileId,
          tran_type: 'refund',
          tran_class: 'ecom',
          cart_id: input.orderNumber,
          cart_currency: input.currency.toUpperCase(),
          cart_amount: input.amountCurrency,
          cart_description: `Refund ${input.refundNumber}: ${input.reason}`.slice(0, 128),
          tran_ref: origRef,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = (await res.json()) as {
        tran_ref?: string;
        payment_result?: { response_status?: string; response_message?: string };
      };
      const status = json.payment_result?.response_status || '';
      const msg = json.payment_result?.response_message || '';

      if (status === 'A') {
        return {
          reachable: true,
          outcome: 'succeeded',
          externalRefundRef: json.tran_ref || input.refundNumber,
          providerStatus: `${status}:${msg}`,
        };
      }
      if (status === 'P' || status === 'H') {
        return {
          reachable: true,
          outcome: 'processing',
          externalRefundRef: json.tran_ref || '',
          providerStatus: `${status}:${msg}`,
        };
      }
      return {
        reachable: true,
        outcome: 'rejected',
        externalRefundRef: json.tran_ref || '',
        providerStatus: `${status}:${msg}`,
        failureReason: msg || 'PayTabs declined refund request.',
      };
    } catch {
      return {
        reachable: false,
        outcome: 'processing',
        externalRefundRef: '',
        providerStatus: 'CONNECTION_TIMEOUT',
        failureReason: 'Connection error while contacting PayTabs; refund marked processing.',
      };
    }
  }

  async verifyRefundStatus(input: VerifyRefundStatusInput): Promise<VerifyRefundStatusResult> {
    const check = await this.verifyPaymentStatus({
      orderNumber: input.orderNumber,
      providerSessionId: input.externalRefundRef,
      transactionReference: input.externalRefundRef,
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
    if (check.status === 'paid') {
      // On PayTabs query of a refund tran_ref, response_status 'A' maps to approved refund!
      return {
        reachable: true,
        status: 'refund_succeeded',
        providerStatus: check.providerStatus,
        externalRefundRef: check.transactionReference,
        amountCurrency: check.amountCurrency,
      };
    }
    if (check.status === 'failed') {
      return {
        reachable: true,
        status: 'refund_failed',
        providerStatus: check.providerStatus,
        externalRefundRef: check.transactionReference,
        failureReason: check.failureReason,
      };
    }
    return {
      reachable: true,
      status: 'refund_processing',
      providerStatus: check.providerStatus,
      externalRefundRef: check.transactionReference,
    };
  }

  verifyWebhook(params: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: string;
    body: Record<string, unknown>;
  }): { verified: boolean; reason?: string } {
    const cfg = getPayTabsConfig();
    if (!cfg.serverKey) {
      return { verified: false, reason: 'PayTabs server key is not configured on server' };
    }
    const sigRaw = params.headers['signature'] ?? params.headers['x-webhook-signature'];
    const sigHeader = Array.isArray(sigRaw) ? sigRaw[0] || '' : sigRaw || '';
    if (verifyPayTabsWebhookSignature(params.rawBody, sigHeader, cfg.serverKey)) {
      return { verified: true };
    }
    return { verified: false, reason: 'Invalid PayTabs HMAC-SHA256 signature' };
  }

  parseWebhook(body: Record<string, unknown>): ParsedWebhookEvent | null {
    const orderNumber = String(body['cart_id'] ?? body['orderNumber'] ?? '').trim();
    if (!orderNumber) return null;

    const tranType = String(body['tran_type'] ?? '').toLowerCase();
    const tranRef = String(body['tran_ref'] ?? '').trim();
    const paymentResult = (body['payment_result'] ?? {}) as Record<string, unknown>;
    const paymentInfo = (body['payment_info'] ?? {}) as Record<string, unknown>;
    const respStatus = String(paymentResult['response_status'] ?? '');
    const respMsg = String(paymentResult['response_message'] ?? '');

    const amountCurrency = body['cart_amount'] !== undefined ? Number(body['cart_amount']) : undefined;
    const currency = typeof body['cart_currency'] === 'string' ? body['cart_currency'].toUpperCase() : undefined;

    let eventType: ParsedWebhookEvent['eventType'] = 'payment.failed';
    if (tranType === 'refund') {
      if (respStatus === 'A') eventType = 'refund.succeeded';
      else if (respStatus === 'D' || respStatus === 'E') eventType = 'refund.rejected';
      else eventType = 'refund.failed';
    } else if (respStatus === 'A') {
      eventType = 'payment.succeeded';
    }

    const externalEventId =
      String(body['eventId'] ?? '') || `pt_${tranRef || orderNumber}_${tranType || 'sale'}_${respStatus || 'X'}`;

    return {
      externalEventId,
      eventType,
      orderNumber,
      transactionReference: tranType === 'refund' ? undefined : tranRef || undefined,
      externalRefundRef: tranType === 'refund' ? tranRef || undefined : undefined,
      amountCurrency: Number.isFinite(amountCurrency) ? amountCurrency : undefined,
      currency,
      paymentMethodDetail: String(paymentInfo['card_scheme'] ?? paymentInfo['payment_method'] ?? '').toLowerCase() || undefined,
      providerStatus: `${respStatus}:${respMsg}`.slice(0, 120),
      failureReason: eventType.includes('failed') || eventType.includes('rejected') ? respMsg : undefined,
    };
  }
}
