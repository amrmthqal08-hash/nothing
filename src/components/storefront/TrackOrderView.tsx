import React, { useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { formatCurrency, formatExactCurrency, type GccCurrencyCode } from '../../lib/currency';
import { t } from '../../lib/i18n';
import {
  PAYMENT_STATUS_META,
  REFUND_STATUS_META,
  storeOrderAccessToken,
} from '../../lib/paymentDisplay';
import type { OrderPaymentSummaryDTO, OrderRefundSummaryDTO } from '../../types/store';
import { LuxuryButton } from '../ui/LuxuryUi';

interface TrackedOrderResult {
  order: {
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    paymentProvider?: string;
    countryCode: string;
    city: string;
    deliveryLat?: string | null;
    deliveryLng?: string | null;
    totalSar: string;
    totalCurrency?: string;
    currency: string;
    createdAt: string;
  };
  orderAccessToken?: string;
  items: Array<{
    id: number;
    productNameAr: string;
    productNameEn: string;
    volumeMl: number;
    quantity: number;
    lineTotalSar: string;
  }>;
  shipment: {
    carrierName: string;
    trackingNumber: string;
    status: string;
    estimatedDays: string;
  } | null;
  events: Array<{
    id: number;
    status: string;
    location: string;
    descriptionAr: string;
    descriptionEn: string;
    occurredAt: string;
  }>;
  payment: OrderPaymentSummaryDTO | null;
  refunds: OrderRefundSummaryDTO[];
}

export function TrackOrderView() {
  const { locale, currency, pushToast } = useStore();
  const [orderNumber, setOrderNumber] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrackedOrderResult | null>(null);

  // Customer refund request state
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundType, setRefundType] = useState<'full' | 'partial'>('full');
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [retryingPay, setRetryingPay] = useState(false);

  async function fetchOrderDetails(targetOrderNumber: string, targetEmail: string) {
    const res = await fetch('/api/orders/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderNumber: targetOrderNumber.trim(), email: targetEmail.trim() }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Order not found');
    const typed = json as TrackedOrderResult;
    if (typed.orderAccessToken) {
      storeOrderAccessToken(typed.order.orderNumber, typed.orderAccessToken);
    }
    setResult(typed);
    if (typed.payment) {
      setRefundAmountInput(String(typed.payment.availableAfterPending));
    }
    return typed;
  }

  async function handleTrack(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    setShowRefundForm(false);
    try {
      await fetchOrderDetails(orderNumber, email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to track order');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmitRefundRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!result?.payment) return;
    setSubmittingRefund(true);
    try {
      const targetAmount =
        refundType === 'full'
          ? result.payment.availableAfterPending
          : Number(refundAmountInput);

      const res = await fetch(
        `/api/orders/${encodeURIComponent(result.order.orderNumber)}/refund-request`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderAccessToken: result.orderAccessToken,
            email: email.trim(),
            requestedAmountCurrency: targetAmount,
            reason: refundReason.trim(),
            idempotencyKey: `cust_${result.order.orderNumber}_${Date.now()}`,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to submit refund request.');
      setShowRefundForm(false);
      setRefundReason('');
      await fetchOrderDetails(result.order.orderNumber, email);
      pushToast(
        locale === 'ar'
          ? 'تم إرسال طلب الاسترداد بنجاح وهو قيد المراجعة المالية.'
          : 'Refund request submitted and queued for review.',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refund request failed', 'error');
    } finally {
      setSubmittingRefund(false);
    }
  }

  async function handleRetryOnlinePayment() {
    if (!result) return;
    setRetryingPay(true);
    try {
      const res = await fetch(
        `/api/payments/retry/${encodeURIComponent(result.order.orderNumber)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderAccessToken: result.orderAccessToken }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to retry payment');
      const checkoutUrl = json.paymentSession?.checkoutUrl;
      if (checkoutUrl && (/^https?:\/\//i.test(checkoutUrl) || checkoutUrl.startsWith('/'))) {
        window.location.assign(checkoutUrl);
      } else {
        pushToast(
          locale === 'ar' ? json.paymentSession?.messageAr : json.paymentSession?.messageEn,
          'info',
        );
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Retry failed', 'error');
    } finally {
      setRetryingPay(false);
    }
  }

  const ordCurrency = ((result?.order.currency as GccCurrencyCode) || currency) as GccCurrencyCode;
  const payMeta = result
    ? PAYMENT_STATUS_META[result.order.paymentStatus] ?? PAYMENT_STATUS_META.pending
    : null;

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-8 py-12 space-y-8">
      <header className="space-y-2 border-b border-[#24211D] pb-5">
        <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
          {locale === 'ar' ? 'تتبع الطلب، المدفوعات والاسترداد' : 'Track Order, Payment & Refunds'}
        </h1>
        <p className="text-sm text-[#A39A8A]">
          {locale === 'ar'
            ? 'أدخل رقم الطلب والبريد الإلكتروني المستخدم عند الشراء لمتابعة الشحنة أو تقديم طلب استرداد مالي.'
            : 'Enter your order number and checkout email address to track delivery or manage refund requests.'}
        </p>
      </header>

      <form onSubmit={handleTrack} className="bg-[#121214] border border-[#24211D] p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <input
          required
          type="text"
          value={orderNumber}
          onChange={(e) => setOrderNumber(e.target.value)}
          placeholder="ORD-XXXXXX-XXXX"
          className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB] font-mono-tabular"
        />
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="email@example.com"
          className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
        />
        <LuxuryButton type="submit" disabled={loading}>
          {loading ? (locale === 'ar' ? 'جاري البحث...' : 'Searching...') : locale === 'ar' ? 'تتبع' : 'Track'}
        </LuxuryButton>
      </form>

      {error && (
        <div className="border border-[#8D413D] bg-[#211314] p-4 text-sm text-[#F4D5D2]">
          {error}
        </div>
      )}

      {result && (
        <section className="bg-[#121214] border border-[#24211D] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#24211D] pb-4">
            <div>
              <div className="font-mono-tabular text-lg text-[#C9A96E]">{result.order.orderNumber}</div>
              <div className="text-xs text-[#A39A8A]">
                {result.order.city}, {result.order.countryCode} ·{' '}
                {formatExactCurrency(
                  Number(result.order.totalCurrency ?? result.order.totalSar),
                  ordCurrency,
                  locale,
                )}
              </div>
              {result.order.deliveryLat && result.order.deliveryLng && (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${result.order.deliveryLat},${result.order.deliveryLng}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block mt-1 text-[11px] text-[#C9A96E] underline"
                >
                  {locale === 'ar' ? 'عرض موقع التسليم على خرائط جوجل' : 'View delivery pin on Google Maps'}
                </a>
              )}
            </div>
            <div className="text-end text-xs space-y-1.5">
              <div className="text-[#F5F2EB]">
                {locale === 'ar' ? 'حالة الطلب' : 'Order'}: {result.order.orderStatus}
              </div>
              {payMeta && (
                <div>
                  <span className={`inline-block px-2.5 py-0.5 border text-[11px] ${payMeta.badgeClass}`}>
                    {locale === 'ar' ? payMeta.ar : payMeta.en}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {result.items.map((item) => (
              <div key={item.id} className="flex justify-between text-sm">
                <span className="text-[#D0C8B8]">
                  {locale === 'ar' ? item.productNameAr : item.productNameEn} ({item.volumeMl} ml) × {item.quantity}
                </span>
                <span className="tabular-nums text-[#F5F2EB]">
                  {formatCurrency(Number(item.lineTotalSar), ordCurrency, locale)}
                </span>
              </div>
            ))}
          </div>

          {/* Payment & Refund Details */}
          {result.payment && (
            <div className="border-t border-[#24211D] pt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg text-[#F5F2EB]">
                  {locale === 'ar' ? 'تفاصيل الدفع والاسترداد المالي' : 'Payment & Refund Details'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {(result.order.paymentStatus === 'pending' || result.order.paymentStatus === 'failed') &&
                    result.order.paymentMethod === 'online' && (
                      <LuxuryButton onClick={handleRetryOnlinePayment} disabled={retryingPay}>
                        {locale === 'ar' ? 'إتمام أو إعادة الدفع' : 'Complete / Retry Payment'}
                      </LuxuryButton>
                    )}
                  {result.payment.canRequestRefund && !showRefundForm && (
                    <LuxuryButton variant="secondary" onClick={() => setShowRefundForm(true)}>
                      {locale === 'ar' ? 'طلب استرداد مالي' : 'Request Refund'}
                    </LuxuryButton>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#0B0B0C] border border-[#24211D] p-3 tabular-nums">
                <div>
                  <div className="text-[#8D8477]">{locale === 'ar' ? 'البوابة' : 'Provider'}</div>
                  <div className="text-[#F5F2EB] uppercase font-mono-tabular">{result.payment.provider}</div>
                </div>
                <div>
                  <div className="text-[#8D8477]">{locale === 'ar' ? 'المدفوع' : 'Paid'}</div>
                  <div className="text-[#F5F2EB]">
                    {formatExactCurrency(result.payment.amountCurrency, ordCurrency, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[#8D8477]">{locale === 'ar' ? 'المسترد' : 'Refunded'}</div>
                  <div className="text-[#9EC48F]">
                    {formatExactCurrency(result.payment.refundedAmountCurrency, ordCurrency, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[#8D8477]">{locale === 'ar' ? 'المتبقي للاسترداد' : 'Refundable'}</div>
                  <div className="text-[#C9A96E]">
                    {formatExactCurrency(result.payment.availableAfterPending, ordCurrency, locale)}
                  </div>
                </div>
              </div>

              {showRefundForm && (
                <form
                  onSubmit={handleSubmitRefundRequest}
                  className="bg-[#0B0B0C] border border-[#C9A96E]/40 p-4 space-y-4 text-xs"
                >
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-2 text-[#F5F2EB] cursor-pointer">
                      <input
                        type="radio"
                        name="refundTypeTrack"
                        checked={refundType === 'full'}
                        onChange={() => {
                          setRefundType('full');
                          setRefundAmountInput(String(result.payment!.availableAfterPending));
                        }}
                        className="accent-[#C9A96E]"
                      />
                      <span>
                        {locale === 'ar' ? 'استرداد كامل المتبقي' : 'Full Remaining Refund'} (
                        {formatExactCurrency(result.payment.availableAfterPending, ordCurrency, locale)})
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-[#F5F2EB] cursor-pointer">
                      <input
                        type="radio"
                        name="refundTypeTrack"
                        checked={refundType === 'partial'}
                        onChange={() => setRefundType('partial')}
                        className="accent-[#C9A96E]"
                      />
                      <span>{locale === 'ar' ? 'استرداد جزئي' : 'Partial Refund'}</span>
                    </label>
                  </div>

                  {refundType === 'partial' && (
                    <label className="block space-y-1 text-[#A39A8A]">
                      <span>
                        {locale === 'ar'
                          ? `المبلغ المطلوب (${result.payment.currency} — الحد الأقصى ${result.payment.availableAfterPending})`
                          : `Requested Amount (${result.payment.currency}, max ${result.payment.availableAfterPending})`}
                      </span>
                      <input
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        max={result.payment.availableAfterPending}
                        value={refundAmountInput}
                        onChange={(e) => setRefundAmountInput(e.target.value)}
                        className="w-full sm:w-56 bg-[#121214] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB] font-mono-tabular"
                      />
                    </label>
                  )}

                  <label className="block space-y-1 text-[#A39A8A]">
                    <span>{locale === 'ar' ? 'سبب طلب الاسترداد *' : 'Refund Reason *'}</span>
                    <textarea
                      required
                      minLength={5}
                      maxLength={500}
                      rows={2}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder={
                        locale === 'ar'
                          ? 'يرجى توضيح سبب طلب الاسترداد...'
                          : 'Please describe the reason for your refund request...'
                      }
                      className="w-full bg-[#121214] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <LuxuryButton type="submit" disabled={submittingRefund}>
                      {submittingRefund
                        ? t(locale, 'loading')
                        : locale === 'ar'
                        ? 'إرسال طلب الاسترداد'
                        : 'Submit Refund Request'}
                    </LuxuryButton>
                    <LuxuryButton type="button" variant="ghost" onClick={() => setShowRefundForm(false)}>
                      {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                    </LuxuryButton>
                  </div>
                </form>
              )}

              {result.refunds.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#E5DEC9]">
                    {locale === 'ar' ? 'سجل طلبات الاسترداد' : 'Refund Requests Ledger'}
                  </div>
                  {result.refunds.map((ref) => {
                    const rMeta = REFUND_STATUS_META[ref.status] ?? REFUND_STATUS_META.refund_requested;
                    return (
                      <div key={ref.refundNumber} className="bg-[#0B0B0C] border border-[#24211D] p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono-tabular text-[#C9A96E]">
                            {ref.refundNumber} ({ref.refundType === 'full' ? (locale === 'ar' ? 'كامل' : 'Full') : (locale === 'ar' ? 'جزئي' : 'Partial')})
                          </span>
                          <span className={`px-2 py-0.5 border text-[11px] ${rMeta.badgeClass}`}>
                            {locale === 'ar' ? rMeta.ar : rMeta.en}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[#B6AEA0] tabular-nums">
                          <div>
                            <span className="text-[#8D8477]">{locale === 'ar' ? 'المبلغ المطلوب:' : 'Requested:'} </span>
                            <span>{formatExactCurrency(ref.requestedAmountCurrency, (ref.currency as GccCurrencyCode) || ordCurrency, locale)}</span>
                          </div>
                          <div>
                            <span className="text-[#8D8477]">{locale === 'ar' ? 'المبلغ المعتمد:' : 'Approved:'} </span>
                            <span>
                              {ref.approvedAmountCurrency !== null
                                ? formatExactCurrency(ref.approvedAmountCurrency, (ref.currency as GccCurrencyCode) || ordCurrency, locale)
                                : locale === 'ar'
                                ? 'قيد المراجعة'
                                : 'Pending'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#8D8477]">{locale === 'ar' ? 'التاريخ:' : 'Date:'} </span>
                            <span>{new Date(ref.createdAt).toLocaleString()}</span>
                          </div>
                        </div>

                        {ref.externalRefundRef && (
                          <div className="text-[#A39A8A] font-mono-tabular">
                            {locale === 'ar' ? 'مرجع الاسترداد الخارجي:' : 'Gateway Refund Ref:'} {ref.externalRefundRef}
                          </div>
                        )}

                        <p className="text-[11px] text-[#8D8477]">
                          {locale === 'ar'
                            ? 'ملاحظة: يعتمد توقيت وصول الأموال لحسابك على البنك المُصدر لبطاقتك ومزود الدفع.'
                            : 'Note: Actual fund arrival timing depends on your card-issuing bank and payment provider.'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {result.shipment && (
            <div className="border-t border-[#24211D] pt-4 space-y-3">
              <div className="flex flex-wrap justify-between text-xs text-[#A39A8A]">
                <span>{result.shipment.carrierName}</span>
                <span className="font-mono-tabular">
                  {result.shipment.trackingNumber
                    ? `${locale === 'ar' ? 'رقم التتبع:' : 'Tracking:'} ${result.shipment.trackingNumber}`
                    : locale === 'ar'
                    ? 'رقم التتبع يُصدر عند التسليم للناقل'
                    : 'Tracking number assigned upon carrier dispatch'}
                </span>
              </div>
              <div className="space-y-2">
                {result.events.map((evt) => (
                  <div key={evt.id} className="text-xs border-s border-[#C9A96E]/40 ps-3 py-1">
                    <div className="text-[#F5F2EB]">
                      {locale === 'ar' ? evt.descriptionAr : evt.descriptionEn}
                    </div>
                    <div className="text-[#7D7568] mt-0.5">
                      {evt.location} · {new Date(evt.occurredAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
