import { verifyHmacSignature } from '../security.ts';
import { ApsPaymentAdapter } from './aps.ts';
import { PayTabsPaymentAdapter } from './paytabs.ts';
import { toCurrencyMinorUnits } from './refundLogic.ts';
import type {
  CreatePaymentSessionInput,
  CreatePaymentSessionResult,
  ExecuteRefundInput,
  ExecuteRefundResult,
  ParsedWebhookEvent,
  PaymentProviderAdapter,
  PaymentProviderCode,
  PaymentProviderStatus,
  VerifyPaymentStatusInput,
  VerifyPaymentStatusResult,
  VerifyRefundStatusInput,
  VerifyRefundStatusResult,
} from './types.ts';

export type {
  CreatePaymentSessionInput,
  CreatePaymentSessionResult,
  ExecuteRefundInput,
  ExecuteRefundResult,
  ParsedWebhookEvent,
  PaymentMethodCapability,
  PaymentProviderAdapter,
  PaymentProviderCode,
  PaymentProviderStatus,
  ReconciliationState,
  RefundStatus,
  VerifyPaymentStatusInput,
  VerifyPaymentStatusResult,
  VerifyRefundStatusInput,
  VerifyRefundStatusResult,
} from './types.ts';

const apsAdapter = new ApsPaymentAdapter();
const paytabsAdapter = new PayTabsPaymentAdapter();

const REGISTERED_ADAPTERS: Partial<Record<PaymentProviderCode, PaymentProviderAdapter>> = {
  aps: apsAdapter,
  paytabs: paytabsAdapter,
};

export function getPaymentAdapter(provider: PaymentProviderCode): PaymentProviderAdapter | null {
  return REGISTERED_ADAPTERS[provider] ?? null;
}

export function getPaymentProvidersStatus(): PaymentProviderStatus[] {
  const merchantCountry = process.env['MERCHANT_COUNTRY']?.trim().toUpperCase() || 'EG';
  const legacyVisible = process.env['SHOW_LEGACY_GCC_GATEWAYS']?.trim().toLowerCase() === 'true';

  const list: PaymentProviderStatus[] = [
    apsAdapter.getStatus(),
    paytabsAdapter.getStatus(),
    {
      code: 'cod',
      priority: 10,
      nameEn: 'Cash on Delivery (COD)',
      nameAr: 'الدفع عند الاستلام',
      merchantCountry,
      supportedCountries: ['EG', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM'],
      supportedCurrencies: ['EGP', 'SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR'],
      enabledMethods: [],
      configured: true,
      environment: 'live',
      requiredEnvVars: [],
      supportsRefunds: false,
      supportsPartialRefunds: false,
      hostedCheckoutOnly: false,
      noteAr: 'متاح للدول المفعّل بها الدفع عند الاستلام، وتؤكد التحصيلات يدوياً من لوحة الإدارة.',
      noteEn: 'Available where COD is enabled; collection confirmed by store operations.',
    },
  ];

  // Keep GCC legacy adapters inspectable when explicitly enabled or configured in env
  const legacyList: PaymentProviderStatus[] = [
    {
      code: 'tap',
      priority: 30,
      nameEn: 'Tap Payments (GCC Optional Adapter)',
      nameAr: 'تاب للمدفوعات (محول اختياري)',
      merchantCountry,
      supportedCountries: ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'],
      supportedCurrencies: ['SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR'],
      enabledMethods: [],
      configured: Boolean(process.env['TAP_SECRET_KEY']?.trim()),
      environment: process.env['TAP_SECRET_KEY']?.trim() ? 'live' : 'unconfigured',
      requiredEnvVars: ['TAP_SECRET_KEY', 'TAP_WEBHOOK_SECRET'],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: 'محول اختياري للخليج عند توفر حساب تاجر لدى Tap.',
      noteEn: 'Optional GCC adapter when Tap merchant keys are provided.',
    },
    {
      code: 'moyasar',
      priority: 31,
      nameEn: 'Moyasar (KSA Optional Adapter)',
      nameAr: 'ميسّر (محول اختياري)',
      merchantCountry,
      supportedCountries: ['SA'],
      supportedCurrencies: ['SAR'],
      enabledMethods: [],
      configured: Boolean(process.env['MOYASAR_SECRET_KEY']?.trim()),
      environment: process.env['MOYASAR_SECRET_KEY']?.trim() ? 'live' : 'unconfigured',
      requiredEnvVars: ['MOYASAR_SECRET_KEY', 'MOYASAR_WEBHOOK_SECRET'],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: 'محول اختياري للسعودية عند توفر حساب تاجر لدى Moyasar.',
      noteEn: 'Optional KSA adapter when Moyasar keys are provided.',
    },
    {
      code: 'hyperpay',
      priority: 32,
      nameEn: 'HyperPay (Optional Adapter)',
      nameAr: 'هايبر باي (محول اختياري)',
      merchantCountry,
      supportedCountries: ['SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'EG'],
      supportedCurrencies: ['SAR', 'AED', 'EGP'],
      enabledMethods: [],
      configured: Boolean(process.env['HYPERPAY_ACCESS_TOKEN']?.trim() && process.env['HYPERPAY_ENTITY_ID']?.trim()),
      environment: process.env['HYPERPAY_ACCESS_TOKEN']?.trim() ? 'live' : 'unconfigured',
      requiredEnvVars: ['HYPERPAY_ACCESS_TOKEN', 'HYPERPAY_ENTITY_ID'],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: 'محول اختياري عند توفر مفاتيح HyperPay.',
      noteEn: 'Optional adapter when HyperPay keys are provided.',
    },
    {
      code: 'checkout',
      priority: 33,
      nameEn: 'Checkout.com (Optional Adapter)',
      nameAr: 'تشيك أوت دوت كوم (محول اختياري)',
      merchantCountry,
      supportedCountries: ['SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'EG'],
      supportedCurrencies: ['SAR', 'AED', 'EGP'],
      enabledMethods: [],
      configured: Boolean(process.env['CHECKOUT_SECRET_KEY']?.trim()),
      environment: process.env['CHECKOUT_SECRET_KEY']?.trim() ? 'live' : 'unconfigured',
      requiredEnvVars: ['CHECKOUT_SECRET_KEY', 'CHECKOUT_WEBHOOK_SECRET'],
      supportsRefunds: true,
      supportsPartialRefunds: true,
      hostedCheckoutOnly: true,
      noteAr: 'محول اختياري عند توفر مفاتيح Checkout.com.',
      noteEn: 'Optional adapter when Checkout.com keys are provided.',
    },
  ];

  for (const item of legacyList) {
    if (item.configured || legacyVisible) {
      list.push(item);
    }
  }

  return list.sort((a, b) => a.priority - b.priority);
}

export async function createPaymentSession(
  provider: PaymentProviderCode,
  input: CreatePaymentSessionInput,
): Promise<CreatePaymentSessionResult> {
  if (provider === 'cod') {
    return {
      provider: 'cod',
      configured: true,
      sessionId: `cod_${input.orderNumber}`,
      transactionReference: `cod_${input.orderNumber}`,
      checkoutUrl: null,
      status: 'cod_pending_confirmation',
      messageEn: 'Order placed with Cash on Delivery. Pending merchant confirmation.',
      messageAr: 'تم استلام الطلب بنظام الدفع عند الاستلام، بانتظار تأكيد التاجر.',
    };
  }

  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    return adapter.createCheckoutSession(input);
  }

  const providerInfo = getPaymentProvidersStatus().find((p) => p.code === provider);
  if (!providerInfo || !providerInfo.configured) {
    return {
      provider,
      configured: false,
      sessionId: '',
      transactionReference: '',
      checkoutUrl: null,
      status: 'not_configured',
      messageEn: `Online payment via ${providerInfo?.nameEn ?? provider} is pending merchant account activation. Your order is saved as pending payment.`,
      messageAr: `الدفع الإلكتروني عبر ${providerInfo?.nameAr ?? provider} بانتظار اعتماد حساب التاجر. تم حفظ طلبك بحالة "بانتظار الدفع".`,
    };
  }

  try {
    if (provider === 'tap') {
      const secret = process.env['TAP_SECRET_KEY']!.trim();
      const res = await fetch('https://api.tap.company/v2/charges', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify({
          amount: input.amountCurrency,
          currency: input.currency,
          reference: { order: input.orderNumber },
          customer: { first_name: input.customerName, email: input.customerEmail },
          source: { id: 'src_all' },
          redirect: {
            url: `${input.returnUrl}?order=${encodeURIComponent(input.orderNumber)}&provider=tap&token=${encodeURIComponent(
              input.orderAccessToken,
            )}`,
          },
          post: { url: input.webhookUrl },
        }),
        signal: AbortSignal.timeout(7000),
      });
      const json = (await res.json()) as { id?: string; transaction?: { url?: string } };
      if (res.ok && json.id) {
        return {
          provider,
          configured: true,
          sessionId: json.id,
          transactionReference: json.id,
          checkoutUrl: json.transaction?.url ?? null,
          status: 'pending',
          messageEn: 'Tap payment session initialized. Redirecting to checkout.',
          messageAr: 'تم إنشاء جلسة الدفع عبر تاب. جاري التوجيه لإتمام السداد.',
        };
      }
    } else if (provider === 'moyasar') {
      const secret = process.env['MOYASAR_SECRET_KEY']!.trim();
      const authHeader = `Basic ${Buffer.from(`${secret}:`).toString('base64')}`;
      const res = await fetch('https://api.moyasar.com/v1/invoices', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: toCurrencyMinorUnits(input.amountCurrency, input.currency),
          currency: input.currency,
          description: `Order ${input.orderNumber}`,
          callback_url: `${input.returnUrl}?order=${encodeURIComponent(input.orderNumber)}&provider=moyasar&token=${encodeURIComponent(
            input.orderAccessToken,
          )}`,
          metadata: { orderNumber: input.orderNumber },
        }),
        signal: AbortSignal.timeout(7000),
      });
      const json = (await res.json()) as { id?: string; url?: string };
      if (res.ok && json.id) {
        return {
          provider,
          configured: true,
          sessionId: json.id,
          transactionReference: json.id,
          checkoutUrl: json.url ?? null,
          status: 'pending',
          messageEn: 'Moyasar payment invoice initialized.',
          messageAr: 'تم إنشاء فاتورة الدفع عبر ميسّر.',
        };
      }
    } else if (provider === 'checkout') {
      const secret = process.env['CHECKOUT_SECRET_KEY']!.trim();
      const res = await fetch('https://api.checkout.com/payment-links', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: toCurrencyMinorUnits(input.amountCurrency, input.currency),
          currency: input.currency,
          reference: input.orderNumber,
          return_url: `${input.returnUrl}?order=${encodeURIComponent(input.orderNumber)}&provider=checkout&token=${encodeURIComponent(
            input.orderAccessToken,
          )}`,
          customer: { email: input.customerEmail, name: input.customerName },
        }),
        signal: AbortSignal.timeout(7000),
      });
      const json = (await res.json()) as { id?: string; _links?: { redirect?: { href?: string } } };
      if (res.ok && json.id) {
        return {
          provider,
          configured: true,
          sessionId: json.id,
          transactionReference: json.id,
          checkoutUrl: json._links?.redirect?.href ?? null,
          status: 'pending',
          messageEn: 'Checkout.com payment session initialized.',
          messageAr: 'تم إنشاء رابط الدفع عبر Checkout.com.',
        };
      }
    } else if (provider === 'hyperpay') {
      const token = process.env['HYPERPAY_ACCESS_TOKEN']!.trim();
      const entityId = process.env['HYPERPAY_ENTITY_ID']!.trim();
      const baseUrl = process.env['HYPERPAY_BASE_URL']?.trim() || 'https://eu-prod.oppwa.com';
      const decimals = input.currency === 'KWD' || input.currency === 'BHD' || input.currency === 'OMR' ? 3 : 2;
      const body = new URLSearchParams({
        entityId,
        amount: input.amountCurrency.toFixed(decimals),
        currency: input.currency,
        paymentType: 'DB',
        merchantTransactionId: input.orderNumber,
      });
      const res = await fetch(`${baseUrl}/v1/checkouts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(7000),
      });
      const json = (await res.json()) as { id?: string };
      if (res.ok && json.id) {
        return {
          provider,
          configured: true,
          sessionId: json.id,
          transactionReference: json.id,
          checkoutUrl: null,
          status: 'pending',
          messageEn: 'HyperPay checkout session initialized.',
          messageAr: 'تم إنشاء جلسة الدفع عبر هايبر باي.',
        };
      }
    }
  } catch (err) {
    console.error(`Payment gateway (${provider}) initialization failed:`, err instanceof Error ? err.message : 'error');
  }

  return {
    provider,
    configured: true,
    sessionId: '',
    transactionReference: '',
    checkoutUrl: null,
    status: 'gateway_error',
    messageEn: `Payment provider (${provider}) session could not be initialized. You can safely retry from order details.`,
    messageAr: `تعذر إنشاء رابط الدفع لدى (${provider}) مؤقتاً. يمكنك إعادة المحاولة بأمان دون تكرار الخصم.`,
  };
}

export async function verifyPaymentWithProvider(
  provider: PaymentProviderCode,
  input: VerifyPaymentStatusInput,
): Promise<VerifyPaymentStatusResult> {
  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    return adapter.verifyPaymentStatus(input);
  }
  return {
    reachable: false,
    status: 'unknown',
    providerStatus: 'ADAPTER_NOT_IMPLEMENTED',
    transactionReference: input.transactionReference,
  };
}

export async function executeProviderRefund(
  provider: PaymentProviderCode,
  input: ExecuteRefundInput,
): Promise<ExecuteRefundResult> {
  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    return adapter.executeRefund(input);
  }
  return {
    reachable: false,
    outcome: 'failed',
    externalRefundRef: '',
    providerStatus: 'ADAPTER_NOT_IMPLEMENTED',
    failureReason: `Refund API adapter is not implemented for provider "${provider}".`,
  };
}

export async function verifyRefundWithProvider(
  provider: PaymentProviderCode,
  input: VerifyRefundStatusInput,
): Promise<VerifyRefundStatusResult> {
  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    return adapter.verifyRefundStatus(input);
  }
  return {
    reachable: false,
    status: 'unknown',
    providerStatus: 'ADAPTER_NOT_IMPLEMENTED',
    externalRefundRef: input.externalRefundRef,
  };
}

export function verifyProviderWebhookSignature(
  provider: PaymentProviderCode,
  rawBody: string,
  signatureHeader: string,
  headers?: Record<string, string | string[] | undefined>,
  body?: Record<string, unknown>,
): { verified: boolean; reason?: string } {
  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    return adapter.verifyWebhook({
      headers: headers ?? { signature: signatureHeader, 'x-webhook-signature': signatureHeader },
      rawBody,
      body: body ?? {},
    });
  }

  const secretMap: Partial<Record<PaymentProviderCode, string | undefined>> = {
    tap: process.env['TAP_WEBHOOK_SECRET'],
    moyasar: process.env['MOYASAR_WEBHOOK_SECRET'],
    checkout: process.env['CHECKOUT_WEBHOOK_SECRET'],
    hyperpay: process.env['HYPERPAY_ACCESS_TOKEN'],
  };
  const secret = secretMap[provider]?.trim();
  if (!secret) {
    return { verified: false, reason: 'Webhook secret not configured on server' };
  }
  const ok = verifyHmacSignature(rawBody, signatureHeader, secret);
  return ok ? { verified: true } : { verified: false, reason: 'Invalid webhook HMAC signature' };
}

export function parseProviderWebhookPayload(
  provider: PaymentProviderCode,
  body: Record<string, unknown>,
): ParsedWebhookEvent | null {
  const adapter = getPaymentAdapter(provider);
  if (adapter) {
    const parsed = adapter.parseWebhook(body);
    if (parsed) return parsed;
  }

  // Fallback unified normalized webhook shape
  const orderNumber = String(body['orderNumber'] ?? '').trim();
  const eventId = String(body['eventId'] ?? '').trim();
  const eventType = String(body['eventType'] ?? '').trim();
  if (!orderNumber || !eventId) return null;
  if (
    ![
      'payment.succeeded',
      'payment.failed',
      'payment.refunded',
      'refund.succeeded',
      'refund.failed',
      'refund.rejected',
    ].includes(eventType)
  ) {
    return null;
  }
  return {
    externalEventId: eventId,
    eventType: eventType as ParsedWebhookEvent['eventType'],
    orderNumber,
    transactionReference: typeof body['transactionReference'] === 'string' ? body['transactionReference'] : undefined,
    externalRefundRef: typeof body['externalRefundRef'] === 'string' ? body['externalRefundRef'] : undefined,
    refundNumber: typeof body['refundNumber'] === 'string' ? body['refundNumber'] : undefined,
    amountCurrency: typeof body['amountCurrency'] === 'number' ? body['amountCurrency'] : undefined,
    currency: typeof body['currency'] === 'string' ? body['currency'] : undefined,
    gatewayFeeCurrency: typeof body['gatewayFeeCurrency'] === 'number' ? body['gatewayFeeCurrency'] : undefined,
    paymentMethodDetail: typeof body['paymentMethodDetail'] === 'string' ? body['paymentMethodDetail'] : undefined,
    providerStatus: typeof body['providerStatus'] === 'string' ? body['providerStatus'] : undefined,
    failureReason: typeof body['failureReason'] === 'string' ? body['failureReason'] : undefined,
  };
}
