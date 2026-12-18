import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { authFetch } from '../../lib/firebase';
import { formatCurrency, formatExactCurrency, type GccCountryCode, type GccCurrencyCode } from '../../lib/currency';
import { t } from '../../lib/i18n';
import {
  METHOD_CAPABILITY_LABELS,
  PAYMENT_STATUS_META,
  readOrderAccessToken,
  storeOrderAccessToken,
} from '../../lib/paymentDisplay';
import type { PaymentProviderCode } from '../../lib/payments/types';
import { DeliveryMapPicker } from './DeliveryMapPicker';
import { EmptyState, LoadingBlock, LuxuryButton } from '../ui/LuxuryUi';

interface ServerPricingQuote {
  subtotalSar: number;
  discountSar: number;
  shippingSar: number;
  codFeeSar: number;
  taxSar: number;
  totalSar: number;
  totalCurrency: number;
  appliedCouponCode: string | null;
}

interface SavedAddressOption {
  id: number;
  label: string;
  recipientName: string;
  phone: string;
  countryCode: GccCountryCode;
  city: string;
  street: string;
  postalCode?: string;
  isDefault: boolean;
}

interface OrderConfirmation {
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  orderAccessToken?: string;
  currency: string;
  totalSar: number;
  totalCurrency: number;
  paymentSession: {
    configured: boolean;
    checkoutUrl?: string | null;
    providerSessionId?: string;
    sessionId?: string;
    transactionReference?: string;
    messageAr: string;
    messageEn: string;
  };
}

interface VerifiedPaymentStatusResponse {
  order: {
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    paymentProvider: string;
    totalSar: number;
    totalCurrency: number;
    currency: string;
    createdAt: string;
  };
  payment: {
    provider: string;
    status: string;
    transactionReference: string;
    reconciliationStatus: string;
    paymentMethodDetail?: string;
    failureReason?: string;
    confirmedAt?: string | null;
  } | null;
}

interface CheckoutViewProps {
  mode?: 'checkout' | 'confirm';
  confirmOrderNumber?: string;
  confirmProvider?: string;
  confirmToken?: string;
}

function isSafeCheckoutRedirect(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return null;
}

export function CheckoutView({
  mode = 'checkout',
  confirmOrderNumber,
  confirmToken,
}: CheckoutViewProps) {
  const {
    locale,
    currency,
    bootstrap,
    cart,
    clearCart,
    firebaseUser,
    account,
    navigate,
    pushToast,
    reloadStore,
  } = useStore();

  const zones = bootstrap?.shippingZones ?? [];

  const [customerName, setCustomerName] = useState(account?.profile.fullName || '');
  const [guestEmail, setGuestEmail] = useState(account?.profile.email || firebaseUser?.email || '');
  const [customerPhone, setCustomerPhone] = useState(account?.profile.phone || '');
  const [countryCode, setCountryCode] = useState<GccCountryCode>('EG');
  const [city, setCity] = useState('القاهرة / Cairo');
  const [shippingAddress, setShippingAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [pinnedLat, setPinnedLat] = useState<number | null>(null);
  const [pinnedLng, setPinnedLng] = useState<number | null>(null);
  const shippingMethod = 'standard' as const;
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'online'>('online');
  const [paymentProvider, setPaymentProvider] = useState<PaymentProviderCode>('aps');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddressOption[]>([]);

  const [quote, setQuote] = useState<ServerPricingQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);

  // Confirm route verification state
  const [verifyLoading, setVerifyLoading] = useState(mode === 'confirm');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifiedData, setVerifiedData] = useState<VerifiedPaymentStatusResponse | null>(null);
  const [retryingPayment, setRetryingPayment] = useState(false);

  const idempotencyKeyRef = useRef<string>('');

  const selectedZone = zones.find((z) => z.countryCode === countryCode) || zones[0];
  const onlineProviders = (bootstrap?.paymentProviders ?? []).filter(
    (p) => p.code !== 'cod' && (p.supportedCountries.length === 0 || p.supportedCountries.includes(countryCode)),
  );

  // Reset checkout idempotency key whenever cart contents or pricing inputs change
  useEffect(() => {
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    idempotencyKeyRef.current = `chk_${randomPart}`;
  }, [cart, countryCode, shippingMethod, paymentMethod, paymentProvider, appliedCoupon, currency]);

  // Ensure initial country picks a seeded zone cleanly
  useEffect(() => {
    if (zones.length > 0 && !zones.some((z) => z.countryCode === countryCode)) {
      setCountryCode(zones[0].countryCode);
    }
  }, [zones, countryCode]);

  useEffect(() => {
    if (account?.profile.fullName && !customerName) setCustomerName(account.profile.fullName);
    if ((account?.profile.email || firebaseUser?.email) && !guestEmail) {
      setGuestEmail(account?.profile.email || firebaseUser?.email || '');
    }
    if (account?.profile.phone && !customerPhone) {
      setCustomerPhone(account.profile.phone);
    }
  }, [account, firebaseUser, customerName, guestEmail, customerPhone]);

  useEffect(() => {
    if (!firebaseUser) {
      setSavedAddresses([]);
      return;
    }
    let cancelled = false;
    authFetch('/api/account/addresses')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { addresses?: SavedAddressOption[] } | null) => {
        if (!cancelled && data?.addresses) {
          setSavedAddresses(data.addresses);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (selectedZone && selectedZone.cities.length > 0 && !selectedZone.cities.includes(city)) {
      setCity(selectedZone.cities[0]);
    }
  }, [selectedZone, city]);

  useEffect(() => {
    if (selectedZone && !selectedZone.codAvailable && paymentMethod === 'cod') {
      setPaymentMethod('online');
    }
  }, [selectedZone, paymentMethod]);

  useEffect(() => {
    if (onlineProviders.length > 0 && !onlineProviders.some((p) => p.code === paymentProvider)) {
      setPaymentProvider(onlineProviders[0].code);
    }
  }, [onlineProviders, paymentProvider]);

  // Authoritative server verification when returning from Hosted Checkout (/checkout/confirm)
  const verifyOrderStatus = async (orderNum: string, token?: string) => {
    setVerifyLoading(true);
    setVerifyError(null);
    try {
      const effectiveToken = token || readOrderAccessToken(orderNum);
      if (effectiveToken) {
        storeOrderAccessToken(orderNum, effectiveToken);
      }
      const qs = new URLSearchParams();
      if (effectiveToken) qs.set('token', effectiveToken);
      const url = `/api/payments/status/${encodeURIComponent(orderNum)}${qs.toString() ? `?${qs.toString()}` : ''}`;
      const res = firebaseUser ? await authFetch(url) : await fetch(url);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to verify payment status.');
      }
      setVerifiedData(json as VerifiedPaymentStatusResponse);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to verify payment status.');
    } finally {
      setVerifyLoading(false);
    }
  };

  useEffect(() => {
    if (mode !== 'confirm') return;
    if (!confirmOrderNumber) {
      setVerifyLoading(false);
      setVerifyError(
        locale === 'ar'
          ? 'رقم الطلب غير موجود في رابط العودة. يمكنك التحقق من طلبك عبر صفحة تتبع الطلب.'
          : 'Order number is missing from return URL. Please check via Track Order.',
      );
      return;
    }
    void verifyOrderStatus(confirmOrderNumber, confirmToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, confirmOrderNumber, confirmToken]);

  async function handleRetryPayment() {
    if (!confirmOrderNumber) return;
    setRetryingPayment(true);
    try {
      const effectiveToken = confirmToken || readOrderAccessToken(confirmOrderNumber);
      const url = `/api/payments/retry/${encodeURIComponent(confirmOrderNumber)}`;
      const opts: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderAccessToken: effectiveToken }),
      };
      const res = firebaseUser ? await authFetch(url, opts) : await fetch(url, opts);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Retry failed');
      if (json.orderAccessToken) storeOrderAccessToken(confirmOrderNumber, json.orderAccessToken);
      const redirectUrl = isSafeCheckoutRedirect(json.paymentSession?.checkoutUrl);
      if (redirectUrl) {
        window.location.assign(redirectUrl);
      } else {
        pushToast(
          locale === 'ar' ? json.paymentSession?.messageAr : json.paymentSession?.messageEn,
          'info',
        );
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to retry payment', 'error');
    } finally {
      setRetryingPayment(false);
    }
  }

  // Fetch authoritative server-side pricing quote whenever cart, country, shipping, payment, currency, or coupon changes
  useEffect(() => {
    if (mode !== 'checkout' || cart.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setQuoteError(null);
    fetch('/api/cart/price', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        countryCode,
        shippingMethod,
        paymentMethod,
        currency,
        couponCode: appliedCoupon,
      }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Pricing failed');
        return j;
      })
      .then((data: { pricing: ServerPricingQuote }) => {
        if (!cancelled) setQuote(data.pricing);
      })
      .catch((err) => {
        if (!cancelled) {
          setQuoteError(err instanceof Error ? err.message : 'Unable to calculate totals');
          if (appliedCoupon) setAppliedCoupon(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mode, cart, countryCode, shippingMethod, paymentMethod, currency, appliedCoupon]);

  if (mode === 'confirm') {
    if (verifyLoading) {
      return (
        <main className="max-w-2xl mx-auto px-4 py-16">
          <LoadingBlock
            label={
              locale === 'ar'
                ? 'جاري التحقق الفعلي من حالة الدفع لدى مزود الخدمة...'
                : 'Verifying authoritative payment status with gateway...'
            }
          />
        </main>
      );
    }

    if (verifyError || !verifiedData) {
      return (
        <main className="max-w-2xl mx-auto px-4 py-16">
          <div className="bg-[#121214] border border-[#8D413D] p-8 space-y-5 text-center">
            <ShieldAlert className="w-10 h-10 text-[#D4847A] mx-auto" />
            <h1 className="font-display text-2xl text-[#F5F2EB]">
              {locale === 'ar' ? 'تعذر التحقق التلقائي من الطلب' : 'Payment Verification Pending'}
            </h1>
            <p className="text-sm text-[#B6AEA0]">{verifyError}</p>
            <div className="flex flex-wrap justify-center gap-3">
              {confirmOrderNumber && (
                <LuxuryButton onClick={() => void verifyOrderStatus(confirmOrderNumber, confirmToken)}>
                  {locale === 'ar' ? 'إعادة التحقق' : 'Re-verify'}
                </LuxuryButton>
              )}
              <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'track' })}>
                {t(locale, 'navTrack')}
              </LuxuryButton>
            </div>
          </div>
        </main>
      );
    }

    const { order, payment } = verifiedData;
    const isPaid = order.paymentStatus === 'paid';
    const isFailed = order.paymentStatus === 'failed';
    const isUnderReview =
      payment?.reconciliationStatus === 'mismatch' || payment?.reconciliationStatus === 'under_review';
    const statusMeta = PAYMENT_STATUS_META[order.paymentStatus] ?? PAYMENT_STATUS_META.pending;

    return (
      <main className="max-w-2xl mx-auto px-4 py-16">
        <div className="bg-[#121214] border border-[#C9A96E]/40 p-8 sm:p-10 space-y-6 text-center">
          {isPaid ? (
            <CheckCircle2 className="w-11 h-11 text-[#9EC48F] mx-auto" />
          ) : isFailed || isUnderReview ? (
            <ShieldAlert className="w-11 h-11 text-[#D4847A] mx-auto" />
          ) : (
            <Clock className="w-11 h-11 text-[#C9A96E] mx-auto" />
          )}

          <div className="space-y-2">
            <h1 className="font-display text-3xl text-[#F5F2EB]">
              {isPaid
                ? locale === 'ar' ? 'تم تأكيد الدفع بنجاح' : 'Payment Confirmed'
                : isFailed
                ? locale === 'ar' ? 'لم تكتمل عملية الدفع' : 'Payment Not Completed'
                : locale === 'ar' ? 'بانتظار تأكيد بوابة الدفع' : 'Awaiting Gateway Confirmation'}
            </h1>
            <p className="font-mono-tabular text-sm text-[#C9A96E]">{order.orderNumber}</p>
            <div className="pt-1">
              <span className={`inline-block px-3 py-1 text-xs border ${statusMeta.badgeClass}`}>
                {locale === 'ar' ? statusMeta.ar : statusMeta.en}
              </span>
            </div>
          </div>

          <p className="text-sm text-[#B6AEA0] leading-relaxed">
            {isPaid
              ? locale === 'ar'
                ? 'تم التحقق من نجاح المعاملة عبر الخادم ومطابقة المبلغ والعملة. يجري تجهيز طلبك الآن.'
                : 'Your transaction has been server-verified and reconciled. Your order is now confirmed for fulfillment.'
              : isUnderReview
              ? locale === 'ar'
                ? 'المعاملة قيد المراجعة والتدقيق المالي لضمان تطابق المبلغ مع مزود الدفع.'
                : 'Transaction is flagged for financial reconciliation review before confirmation.'
              : isFailed
              ? locale === 'ar'
                ? 'تم رفض عملية الدفع أو إلغاؤها لدى البوابة. يمكنك إعادة المحاولة بأمان دون إنشاء طلب مكرر.'
                : 'The payment attempt was declined or cancelled at the gateway. You can safely retry.'
              : locale === 'ar'
              ? 'لا تُعد العودة من صفحة الدفع تأكيداً نهائياً حتى يصل إشعار Webhook أو التحقق المباشر من مزود الدفع.'
              : 'Returning from checkout is not final proof of payment; we confirm once the signed webhook or provider verification succeeds.'}
          </p>

          {payment?.failureReason && (
            <p className="text-xs text-[#D4847A] bg-[#211314] border border-[#8D413D] p-3">
              {payment.failureReason}
            </p>
          )}

          <div className="border-t border-b border-[#24211D] py-4 space-y-2 text-xs tabular-nums text-start">
            <div className="flex justify-between">
              <span className="text-[#A39A8A]">{t(locale, 'total')}</span>
              <span className="font-semibold text-[#F5F2EB]">
                {formatExactCurrency(order.totalCurrency, (order.currency as GccCurrencyCode) || currency, locale)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A39A8A]">{locale === 'ar' ? 'بوابة الدفع' : 'Gateway'}</span>
              <span className="text-[#F5F2EB] uppercase font-mono-tabular">{order.paymentProvider}</span>
            </div>
            {payment?.transactionReference && (
              <div className="flex justify-between">
                <span className="text-[#A39A8A]">{locale === 'ar' ? 'مرجع المعاملة' : 'Transaction Ref'}</span>
                <span className="text-[#C9A96E] font-mono-tabular">{payment.transactionReference}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-3">
            {!isPaid && order.paymentMethod === 'online' && (
              <LuxuryButton onClick={handleRetryPayment} disabled={retryingPayment}>
                {retryingPayment
                  ? t(locale, 'loading')
                  : locale === 'ar'
                  ? 'إعادة محاولة الدفع الآمن'
                  : 'Retry Secure Payment'}
              </LuxuryButton>
            )}
            <LuxuryButton
              variant="secondary"
              onClick={() => void verifyOrderStatus(order.orderNumber, confirmToken)}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? 'تحديث التحقق' : 'Verify Status'}</span>
            </LuxuryButton>
            <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'track' })}>
              {t(locale, 'navTrack')}
            </LuxuryButton>
            <LuxuryButton variant="ghost" onClick={() => navigate({ name: 'catalog' })}>
              {t(locale, 'browseScents')}
            </LuxuryButton>
          </div>
        </div>
      </main>
    );
  }

  if (confirmation) {
    const safeCheckoutUrl = isSafeCheckoutRedirect(confirmation.paymentSession.checkoutUrl);
    return (
      <main className="max-w-2xl mx-auto px-4 py-16">
        <div className="bg-[#121214] border border-[#C9A96E]/40 p-8 sm:p-10 space-y-6 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#C9A96E] mx-auto" />
          <div className="space-y-2">
            <h1 className="font-display text-3xl text-[#F5F2EB]">
              {safeCheckoutUrl
                ? locale === 'ar'
                  ? 'تم إنشاء الطلب — جاري التحويل لبوابة الدفع'
                  : 'Order Created — Redirecting to Hosted Checkout'
                : locale === 'ar'
                ? 'تم استلام طلبك بنجاح'
                : 'Order Confirmed'}
            </h1>
            <p className="font-mono-tabular text-sm text-[#C9A96E]">{confirmation.orderNumber}</p>
          </div>
          <p className="text-sm text-[#B6AEA0] leading-relaxed">
            {locale === 'ar' ? confirmation.paymentSession.messageAr : confirmation.paymentSession.messageEn}
          </p>
          <div className="border-t border-b border-[#24211D] py-4 flex justify-between text-sm tabular-nums">
            <span className="text-[#A39A8A]">{t(locale, 'total')}</span>
            <span className="font-semibold text-[#F5F2EB]">
              {formatExactCurrency(
                confirmation.totalCurrency,
                (confirmation.currency as GccCurrencyCode) || currency,
                locale,
              )}
            </span>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            {safeCheckoutUrl && (
              <a
                href={safeCheckoutUrl}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-xs tracking-wider font-medium bg-[#C9A96E] text-[#0B0B0C] hover:bg-[#D8BA80] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {locale === 'ar' ? 'الانتقال لصفحة الدفع المستضافة' : 'Proceed to Hosted Checkout'}
                </span>
              </a>
            )}
            <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'track' })}>
              {t(locale, 'navTrack')}
            </LuxuryButton>
            <LuxuryButton variant="ghost" onClick={() => navigate({ name: 'catalog' })}>
              {t(locale, 'browseScents')}
            </LuxuryButton>
          </div>
        </div>
      </main>
    );
  }

  if (cart.length === 0) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-16">
        <EmptyState
          title={t(locale, 'emptyBag')}
          description={
            locale === 'ar'
              ? 'أضف عطراً واحداً على الأقل لإتمام الطلب.'
              : 'Add at least one fragrance to your bag before checking out.'
          }
          actionLabel={t(locale, 'browseScents')}
          onAction={() => navigate({ name: 'catalog' })}
        />
      </main>
    );
  }

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        customerName: customerName.trim(),
        guestEmail: guestEmail.trim(),
        customerPhone: customerPhone.trim(),
        countryCode,
        city,
        shippingAddress: shippingAddress.trim(),
        postalCode: postalCode.trim(),
        deliveryLat: pinnedLat,
        deliveryLng: pinnedLng,
        currency,
        shippingMethod,
        paymentMethod,
        paymentProvider: paymentMethod === 'cod' ? 'cod' : paymentProvider,
        couponCode: appliedCoupon,
        notes: notes.trim(),
        idempotencyKey: idempotencyKeyRef.current,
        items: cart.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      };

      const res = firebaseUser
        ? await authFetch('/api/checkout', { method: 'POST', body: JSON.stringify(payload) })
        : await fetch('/api/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Checkout failed');

      const orderConf = json as OrderConfirmation;
      storeOrderAccessToken(orderConf.orderNumber, orderConf.orderAccessToken);
      setConfirmation(orderConf);
      clearCart();
      void reloadStore(true);
      pushToast(locale === 'ar' ? 'تم تسجيل الطلب بنجاح' : 'Order placed successfully', 'success');

      const safeUrl = isSafeCheckoutRedirect(orderConf.paymentSession?.checkoutUrl);
      if (safeUrl) {
        window.setTimeout(() => {
          window.location.assign(safeUrl);
        }, 350);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Checkout error', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedOnlineInfo = onlineProviders.find((p) => p.code === paymentProvider);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-12">
      <div className="border-b border-[#24211D] pb-5 mb-10 flex items-center justify-between">
        <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
          {t(locale, 'proceedCheckout')}
        </h1>
        <span className="inline-flex items-center gap-1.5 text-xs text-[#A39A8A]">
          <Lock className="w-3.5 h-3.5 text-[#C9A96E]" aria-hidden="true" />
          <span>
            {locale === 'ar' ? 'احتساب الخادم + صفحة دفع مستضافة' : 'Server-Verified + Hosted Checkout'}
          </span>
        </span>
      </div>

      <form onSubmit={handleCheckoutSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left: Customer & Regional Shipping Details */}
        <div className="lg:col-span-7 space-y-8">
          <section className="bg-[#121214] border border-[#24211D] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'بيانات العميل والشحن (مصر والخليج)' : 'Client & Delivery Details (Egypt & GCC)'}
              </h2>
              {savedAddresses.length > 0 && (
                <select
                  aria-label={locale === 'ar' ? 'اختيار عنوان محفوظ' : 'Use saved address'}
                  defaultValue=""
                  onChange={(e) => {
                    const addr = savedAddresses.find((a) => String(a.id) === e.target.value);
                    if (!addr) return;
                    setCustomerName(addr.recipientName);
                    setCustomerPhone(addr.phone);
                    setCountryCode(addr.countryCode);
                    setCity(addr.city);
                    setShippingAddress(addr.street);
                    if (addr.postalCode) setPostalCode(addr.postalCode);
                  }}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-1.5 text-xs text-[#C9A96E]"
                >
                  <option value="">{locale === 'ar' ? 'تعبئة من عنوان محفوظ...' : 'Fill from saved address...'}</option>
                  {savedAddresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} — {a.city}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'الاسم الكامل' : 'Full Name'}</span>
                <input
                  required
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}</span>
                <input
                  required
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'رقم الجوال' : 'Phone Number'}</span>
                <input
                  required
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+20 10X XXX XXXX / +966 5X..."
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'الدولة' : 'Country'}</span>
                <select
                  value={countryCode}
                  onChange={(e) => {
                    setCountryCode(e.target.value as GccCountryCode);
                    setPinnedLat(null);
                    setPinnedLng(null);
                  }}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                >
                  {zones.map((z) => (
                    <option key={z.countryCode} value={z.countryCode}>
                      {locale === 'ar' ? z.countryNameAr : z.countryNameEn}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'المدينة' : 'City'}</span>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                >
                  {(selectedZone?.cities ?? []).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'الرمز البريدي (اختياري)' : 'Postal Code (optional)'}</span>
                <input
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs text-[#A39A8A]">
              <span>{locale === 'ar' ? 'العنوان التفصيلي' : 'Detailed Street Address'}</span>
              <input
                required
                type="text"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder={locale === 'ar' ? 'الحي، الشارع، رقم المبنى...' : 'District, street, building...'}
                className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
              />
            </label>

            <label className="block space-y-1.5 text-xs text-[#A39A8A]">
              <span>{locale === 'ar' ? 'ملاحظات التغليف أو التوصيل' : 'Gift or Delivery Notes'}</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
              />
            </label>

            <DeliveryMapPicker
              countryCode={countryCode}
              locale={locale}
              pinnedLat={pinnedLat}
              pinnedLng={pinnedLng}
              onChangeLocation={(lat, lng) => {
                setPinnedLat(lat);
                setPinnedLng(lng);
              }}
            />
          </section>

          {/* Payment Method: COD vs Prepaid Approved External Gateway */}
          <section className="bg-[#121214] border border-[#24211D] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'طريقة الدفع' : 'Payment Method'}
              </h2>
              <span className="text-[11px] text-[#A39A8A]">
                {locale === 'ar'
                  ? 'حساب التاجر معتمد في مصر · البيع لمصر ودول الخليج'
                  : 'Egypt Merchant Account · Serving Egypt & GCC'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setPaymentMethod('online')}
                className={`p-4 border text-start transition-colors ${
                  paymentMethod === 'online'
                    ? 'border-[#C9A96E] bg-[#C9A96E]/10'
                    : 'border-[#2C2822] bg-[#0B0B0C]'
                }`}
              >
                <div className="text-sm font-medium text-[#F5F2EB]">
                  {locale === 'ar' ? 'الدفع الإلكتروني المسبق' : 'Prepaid Online Payment'}
                </div>
                <div className="text-xs text-[#8D8477] mt-1">
                  {locale === 'ar'
                    ? 'تحويل مباشر لبوابة دفع معتمدة (Visa · Mastercard · Apple Pay · Google Pay)'
                    : 'Direct redirect to approved gateway (Visa · Mastercard · Apple Pay · Google Pay)'}
                </div>
              </button>

              <button
                type="button"
                disabled={selectedZone && !selectedZone.codAvailable}
                onClick={() => setPaymentMethod('cod')}
                className={`p-4 border text-start transition-colors ${
                  paymentMethod === 'cod'
                    ? 'border-[#C9A96E] bg-[#C9A96E]/10'
                    : 'border-[#2C2822] bg-[#0B0B0C]'
                }`}
              >
                <div className="text-sm font-medium text-[#F5F2EB]">{t(locale, 'codMethod')}</div>
                <div className="text-xs text-[#8D8477] mt-1">
                  {selectedZone?.codFeeSar
                    ? locale === 'ar'
                      ? `رسوم خدمة التحصيل: ${formatCurrency(selectedZone.codFeeSar, currency, locale)}`
                      : `COD handling fee: ${formatCurrency(selectedZone.codFeeSar, currency, locale)}`
                    : locale === 'ar'
                    ? 'ادفع نقداً أو بالبطاقة للمندوب عند الاستلام'
                    : 'Pay upon delivery'}
                </div>
              </button>
            </div>

            {paymentMethod === 'online' && (
              <div className="space-y-3 pt-2 border-t border-[#24211D]">
                <label className="block space-y-1.5 text-xs text-[#A39A8A]">
                  <span>{locale === 'ar' ? 'بوابة الدفع الإلكتروني المعتمدة' : 'Approved Payment Gateway'}</span>
                  <select
                    value={paymentProvider}
                    onChange={(e) => setPaymentProvider(e.target.value as PaymentProviderCode)}
                    className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
                  >
                    {onlineProviders.map((p) => (
                      <option key={p.code} value={p.code}>
                        {locale === 'ar' ? p.nameAr : p.nameEn}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedOnlineInfo && (
                  <div className="space-y-2 text-xs">
                    {selectedOnlineInfo.enabledMethods.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedOnlineInfo.enabledMethods.map((m) => (
                          <span
                            key={m}
                            className="px-2.5 py-1 border border-[#2C2822] bg-[#0B0B0C] text-[#E5DEC9]"
                          >
                            {locale === 'ar' ? METHOD_CAPABILITY_LABELS[m].ar : METHOD_CAPABILITY_LABELS[m].en}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[#8D8477]">
                        {locale === 'ar'
                          ? 'تتم معالجة بيانات الدفع بالكامل داخل صفحة المزود المعتمدة الآمنة (لا تُحفظ أي بيانات بطاقة داخل المتجر).'
                          : 'Payment credentials are handled exclusively on the provider Hosted Checkout page.'}
                      </p>
                    )}

                    {!selectedOnlineInfo.configured && (
                      <p className="text-[#D8B47C] bg-[#1D1812] border border-[#5B4728] p-3">
                        {locale === 'ar'
                          ? 'ملاحظة: بانتظار ربط مفاتيح حساب التاجر الرسمي لبوابة الدفع لإتمام التحويل الفوري — يمكنك تسجيل الطلب الآن أو اختيار الدفع عند الاستلام.'
                          : 'Online gateway redirect activates as soon as the merchant account keys are linked; you can submit your order now or choose Cash on Delivery.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right: Order Summary & Server Pricing */}
        <aside className="lg:col-span-5">
          <div className="bg-[#121214] border border-[#24211D] p-6 space-y-6 lg:sticky lg:top-28">
            <h2 className="font-display text-2xl text-[#F5F2EB]">
              {locale === 'ar' ? 'ملخص الطلب' : 'Order Summary'}
            </h2>

            <div className="space-y-3 max-h-64 overflow-y-auto border-b border-[#24211D] pb-4">
              {cart.map((item) => (
                <div key={item.variantId} className="flex justify-between text-xs gap-3">
                  <span className="text-[#D0C8B8]">
                    {locale === 'ar' ? item.nameAr : item.nameEn} ({item.volumeMl} ml) × {item.quantity}
                  </span>
                  <span className="text-[#F5F2EB] tabular-nums shrink-0">
                    {formatCurrency((item.salePriceSar ?? item.priceSar) * item.quantity, currency, locale)}
                  </span>
                </div>
              ))}
            </div>

            {/* Promo Coupon */}
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder={t(locale, 'couponPlaceholder')}
                  className="flex-1 bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB] uppercase font-mono-tabular"
                />
                <LuxuryButton
                  type="button"
                  variant="secondary"
                  onClick={() => setAppliedCoupon(couponInput.trim() || null)}
                >
                  {t(locale, 'applyCoupon')}
                </LuxuryButton>
              </div>
              {quoteError && <p className="text-xs text-[#D4847A]">{quoteError}</p>}
            </div>

            {quote && (
              <dl className="space-y-2.5 text-sm border-t border-[#24211D] pt-4 tabular-nums">
                <div className="flex justify-between text-[#A39A8A]">
                  <dt>{t(locale, 'subtotal')}</dt>
                  <dd className="text-[#F5F2EB]">{formatCurrency(quote.subtotalSar, currency, locale)}</dd>
                </div>
                {quote.discountSar > 0 && (
                  <div className="flex justify-between text-[#9EC48F]">
                    <dt>{t(locale, 'discount')} ({quote.appliedCouponCode})</dt>
                    <dd>-{formatCurrency(quote.discountSar, currency, locale)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-[#A39A8A]">
                  <dt>{t(locale, 'shipping')}</dt>
                  <dd className="text-[#F5F2EB]">{formatCurrency(Math.max(0, quote.shippingSar - quote.codFeeSar), currency, locale)}</dd>
                </div>
                {quote.codFeeSar > 0 && (
                  <div className="flex justify-between text-[#A39A8A]">
                    <dt>{locale === 'ar' ? 'رسوم الدفع عند الاستلام' : 'COD Handling Fee'}</dt>
                    <dd className="text-[#F5F2EB]">{formatCurrency(quote.codFeeSar, currency, locale)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-[#A39A8A]">
                  <dt>{t(locale, 'tax')} ({selectedZone?.vatRatePercent ?? 0}%)</dt>
                  <dd className="text-[#F5F2EB]">{formatCurrency(quote.taxSar, currency, locale)}</dd>
                </div>
                <div className="flex justify-between text-base font-semibold text-[#F5F2EB] border-t border-[#24211D] pt-3">
                  <dt>{t(locale, 'total')}</dt>
                  <dd className="text-[#C9A96E]">{formatExactCurrency(quote.totalCurrency, currency, locale)}</dd>
                </div>
              </dl>
            )}

            <LuxuryButton type="submit" className="w-full" disabled={submitting || !quote}>
              {submitting
                ? t(locale, 'loading')
                : paymentMethod === 'online'
                ? locale === 'ar'
                  ? 'المتابعة للدفع المستضاف'
                  : 'Continue to Hosted Checkout'
                : t(locale, 'placeOrder')}
            </LuxuryButton>
          </div>
        </aside>
      </form>
    </main>
  );
}
