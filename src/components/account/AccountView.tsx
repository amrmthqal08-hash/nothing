import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { authFetch } from '../../lib/firebase';
import { formatCurrency, formatExactCurrency, type GccCountryCode, type GccCurrencyCode } from '../../lib/currency';
import { t } from '../../lib/i18n';
import { PAYMENT_STATUS_META, REFUND_STATUS_META, storeOrderAccessToken } from '../../lib/paymentDisplay';
import type { OrderPaymentSummaryDTO, OrderRefundSummaryDTO } from '../../types/store';
import { EmptyState, LoadingBlock, LuxuryButton, ProductCard } from '../ui/LuxuryUi';

interface AddressRow {
  id: number;
  label: string;
  recipientName: string;
  phone: string;
  countryCode: string;
  city: string;
  street: string;
  isDefault: boolean;
}

interface OrderRow {
  id: number;
  orderNumber: string;
  orderAccessToken?: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  paymentProvider?: string;
  totalSar: string;
  totalCurrency?: string;
  currency: string;
  city: string;
  countryCode: string;
  createdAt: string;
  items: Array<{ id: number; productNameAr: string; productNameEn: string; volumeMl: number; quantity: number }>;
  shipment: { carrierName: string; trackingNumber: string; status: string } | null;
  payment?: OrderPaymentSummaryDTO | null;
  refunds?: OrderRefundSummaryDTO[];
}

export function AccountView() {
  const {
    locale,
    currency,
    bootstrap,
    firebaseUser,
    account,
    refreshAccount,
    signInCustomer,
    signOutCustomer,
    navigate,
    addToCart,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'orders' | 'profile' | 'addresses' | 'wishlist' | 'loyalty'>('orders');
  const [loadingData, setLoadingData] = useState(false);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [addresses, setAddresses] = useState<AddressRow[]>([]);
  const [wishlistProducts, setWishlistProducts] = useState<any[]>([]);
  const [loyaltyData, setLoyaltyData] = useState<{ account: { pointsBalance: number; lifetimePoints: number; tier: string }; transactions: any[] } | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');

  // Refund request modal/inline drawer per order
  const [activeRefundOrder, setActiveRefundOrder] = useState<string | null>(null);
  const [refundType, setRefundType] = useState<'full' | 'partial'>('full');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  // New Address state
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrCountry, setAddrCountry] = useState<GccCountryCode>('EG');
  const [addrCity, setAddrCity] = useState('القاهرة / Cairo');
  const [addrStreet, setAddrStreet] = useState('');

  const loadCustomerPortal = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingData(true);
    try {
      const [ordRes, addrRes, wlRes, loyRes] = await Promise.all([
        authFetch('/api/account/orders'),
        authFetch('/api/account/addresses'),
        authFetch('/api/account/wishlist'),
        authFetch('/api/account/loyalty'),
      ]);
      if (ordRes.ok) {
        const ordJson = (await ordRes.json()).orders as OrderRow[];
        setOrders(ordJson);
        for (const o of ordJson) {
          if (o.orderAccessToken) storeOrderAccessToken(o.orderNumber, o.orderAccessToken);
        }
      }
      if (addrRes.ok) setAddresses((await addrRes.json()).addresses);
      if (wlRes.ok) setWishlistProducts((await wlRes.json()).products);
      if (loyRes.ok) setLoyaltyData(await loyRes.json());
    } finally {
      setLoadingData(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (account) {
      setFullName(account.profile.fullName);
      setPhone(account.profile.phone);
    }
  }, [account]);

  useEffect(() => {
    void loadCustomerPortal();
  }, [loadCustomerPortal]);

  const zones = bootstrap?.shippingZones ?? [];
  const selectedAddrZone = zones.find((z) => z.countryCode === addrCountry) || zones[0];

  useEffect(() => {
    if (selectedAddrZone && selectedAddrZone.cities.length > 0 && !selectedAddrZone.cities.includes(addrCity)) {
      setAddrCity(selectedAddrZone.cities[0]);
    }
  }, [selectedAddrZone, addrCity]);

  if (!firebaseUser) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-[#121214] border border-[#24211D] p-8 text-center space-y-5">
          <h1 className="font-display text-3xl text-[#F5F2EB]">
            {locale === 'ar' ? 'بوابة العميل' : 'Client Account'}
          </h1>
          <p className="text-sm text-[#A39A8A] leading-relaxed">
            {locale === 'ar'
              ? 'سجّل الدخول لمتابعة طلباتك، طلبات الاسترداد، عناوين التوصيل، المفضلة، ونقاط الولاء. كما يمكنك الشراء كزائر دون تسجيل.'
              : 'Sign in with Google to view your order history, refund statuses, saved addresses, wishlist, and loyalty ledger. Guest checkout remains available anytime.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <LuxuryButton onClick={signInCustomer}>{t(locale, 'signInGoogle')}</LuxuryButton>
            <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'track' })}>
              {t(locale, 'navTrack')}
            </LuxuryButton>
          </div>
        </div>
      </main>
    );
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: fullName.trim(),
        phone: phone.trim(),
        preferredLanguage: locale,
        preferredCurrency: currency,
      }),
    });
    if (res.ok) {
      await refreshAccount();
      pushToast(locale === 'ar' ? 'تم تحديث الملف الشخصي' : 'Profile updated', 'success');
    } else {
      pushToast('Failed to update profile', 'error');
    }
  }

  async function createAddress(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/account/addresses', {
      method: 'POST',
      body: JSON.stringify({
        label: addrLabel,
        recipientName: addrRecipient,
        phone: addrPhone,
        countryCode: addrCountry,
        city: addrCity,
        street: addrStreet,
        isDefault: addresses.length === 0,
      }),
    });
    if (res.ok) {
      setAddrStreet('');
      await loadCustomerPortal();
      pushToast(locale === 'ar' ? 'تم حفظ العنوان' : 'Address saved', 'success');
    } else {
      pushToast('Unable to save address', 'error');
    }
  }

  async function removeAddress(id: number) {
    const res = await authFetch(`/api/account/addresses/${id}`, { method: 'DELETE' });
    if (res.ok) await loadCustomerPortal();
  }

  async function submitRefundRequest(e: React.FormEvent, ord: OrderRow) {
    e.preventDefault();
    if (!ord.payment) return;
    setSubmittingRefund(true);
    try {
      const reqAmount =
        refundType === 'full' ? ord.payment.availableAfterPending : Number(refundAmount);
      const res = await authFetch(`/api/orders/${encodeURIComponent(ord.orderNumber)}/refund-request`, {
        method: 'POST',
        body: JSON.stringify({
          orderAccessToken: ord.orderAccessToken,
          requestedAmountCurrency: reqAmount,
          reason: refundReason.trim(),
          idempotencyKey: `acc_${ord.orderNumber}_${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Refund request failed');
      setActiveRefundOrder(null);
      setRefundReason('');
      await loadCustomerPortal();
      pushToast(
        locale === 'ar' ? 'تم إرسال طلب الاسترداد بنجاح' : 'Refund request submitted successfully',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refund request failed', 'error');
    } finally {
      setSubmittingRefund(false);
    }
  }

  async function retryOrderPayment(ord: OrderRow) {
    try {
      const res = await authFetch(`/api/payments/retry/${encodeURIComponent(ord.orderNumber)}`, {
        method: 'POST',
        body: JSON.stringify({ orderAccessToken: ord.orderAccessToken }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Retry failed');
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
      pushToast(err instanceof Error ? err.message : 'Unable to retry payment', 'error');
    }
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#24211D] pb-6">
        <div>
          <h1 className="font-display text-3xl text-[#F5F2EB]">
            {account?.profile.fullName || firebaseUser.email}
          </h1>
          <p className="text-xs text-[#A39A8A] mt-1">
            {firebaseUser.email} · {locale === 'ar' ? 'مستوى الولاء:' : 'Tier:'} {loyaltyData?.account.tier ?? 'Amber'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {account?.isAdmin && (
            <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'admin' })}>
              {t(locale, 'navAdmin')}
            </LuxuryButton>
          )}
          <LuxuryButton variant="ghost" onClick={signOutCustomer}>
            {t(locale, 'signOut')}
          </LuxuryButton>
        </div>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-[#24211D] pb-3">
        {(
          [
            ['orders', locale === 'ar' ? 'الطلبات والاسترداد' : 'Orders & Refunds'],
            ['profile', locale === 'ar' ? 'الملف الشخصي' : 'Profile'],
            ['addresses', locale === 'ar' ? 'العناوين' : 'Addresses'],
            ['wishlist', locale === 'ar' ? 'المفضلة' : 'Wishlist'],
            ['loyalty', locale === 'ar' ? 'نقاط الولاء' : 'Loyalty Points'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-xs font-medium transition-colors ${
              tab === key ? 'bg-[#C9A96E] text-[#0B0B0C]' : 'bg-[#121214] text-[#D0C8B8] border border-[#24211D]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loadingData ? (
        <LoadingBlock label={t(locale, 'loading')} />
      ) : (
        <>
          {tab === 'orders' && (
            <section className="space-y-4">
              {orders.length === 0 ? (
                <EmptyState
                  title={locale === 'ar' ? 'لا توجد طلبات سابقة' : 'No Orders Yet'}
                  description={locale === 'ar' ? 'ستظهر طلباتك هنا فور إتمام أول عملية شراء.' : 'Your completed fragrance orders will appear here.'}
                  actionLabel={t(locale, 'browseScents')}
                  onAction={() => navigate({ name: 'catalog' })}
                />
              ) : (
                orders.map((ord) => {
                  const ordCurrency = ((ord.currency as GccCurrencyCode) || currency) as GccCurrencyCode;
                  const payMeta = PAYMENT_STATUS_META[ord.paymentStatus] ?? PAYMENT_STATUS_META.pending;
                  const isRefOpen = activeRefundOrder === ord.orderNumber;
                  return (
                    <div key={ord.id} className="bg-[#121214] border border-[#24211D] p-5 space-y-4">
                      <div className="flex flex-wrap justify-between gap-4 border-b border-[#1E1C19] pb-3">
                        <div>
                          <span className="font-mono-tabular text-sm text-[#C9A96E]">{ord.orderNumber}</span>
                          <span className="text-xs text-[#8D8477] ms-3">
                            {new Date(ord.createdAt).toLocaleDateString()} · {ord.city}, {ord.countryCode}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#D0C8B8] tabular-nums">
                          <span>{ord.orderStatus}</span>
                          <span className={`px-2 py-0.5 border text-[11px] ${payMeta.badgeClass}`}>
                            {locale === 'ar' ? payMeta.ar : payMeta.en}
                          </span>
                          <strong className="text-[#F5F2EB]">
                            {formatExactCurrency(
                              Number(ord.totalCurrency ?? ord.totalSar),
                              ordCurrency,
                              locale,
                            )}
                          </strong>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs text-[#B6AEA0]">
                        {ord.items.map((i) => (
                          <div key={i.id}>
                            {locale === 'ar' ? i.productNameAr : i.productNameEn} ({i.volumeMl} ml) × {i.quantity}
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E1C19] text-xs">
                        <div className="text-[#8D8477] tabular-nums">
                          {ord.payment ? (
                            <>
                              <span className="uppercase font-mono-tabular text-[#D0C8B8]">{ord.payment.provider}</span>
                              {ord.payment.transactionReference && ` · Ref: ${ord.payment.transactionReference}`}
                              {ord.payment.refundedAmountCurrency > 0 &&
                                ` · ${locale === 'ar' ? 'مسترد:' : 'Refunded:'} ${formatExactCurrency(
                                  ord.payment.refundedAmountCurrency,
                                  ordCurrency,
                                  locale,
                                )}`}
                            </>
                          ) : (
                            ord.paymentMethod.toUpperCase()
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(ord.paymentStatus === 'pending' || ord.paymentStatus === 'failed') &&
                            ord.paymentMethod === 'online' && (
                              <LuxuryButton onClick={() => void retryOrderPayment(ord)}>
                                {locale === 'ar' ? 'إتمام أو إعادة الدفع' : 'Complete / Retry Payment'}
                              </LuxuryButton>
                            )}
                          {ord.payment?.canRequestRefund && !isRefOpen && (
                            <LuxuryButton
                              variant="secondary"
                              onClick={() => {
                                setActiveRefundOrder(ord.orderNumber);
                                setRefundType('full');
                                setRefundAmount(String(ord.payment!.availableAfterPending));
                                setRefundReason('');
                              }}
                            >
                              {locale === 'ar' ? 'طلب استرداد مالي' : 'Request Refund'}
                            </LuxuryButton>
                          )}
                        </div>
                      </div>

                      {isRefOpen && ord.payment && (
                        <form
                          onSubmit={(e) => void submitRefundRequest(e, ord)}
                          className="bg-[#0B0B0C] border border-[#C9A96E]/40 p-4 space-y-3 text-xs"
                        >
                          <div className="flex flex-wrap gap-3">
                            <label className="inline-flex items-center gap-2 text-[#F5F2EB] cursor-pointer">
                              <input
                                type="radio"
                                name={`accRefundType_${ord.orderNumber}`}
                                checked={refundType === 'full'}
                                onChange={() => {
                                  setRefundType('full');
                                  setRefundAmount(String(ord.payment!.availableAfterPending));
                                }}
                                className="accent-[#C9A96E]"
                              />
                              <span>
                                {locale === 'ar' ? 'استرداد كامل' : 'Full Refund'} (
                                {formatExactCurrency(ord.payment.availableAfterPending, ordCurrency, locale)})
                              </span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-[#F5F2EB] cursor-pointer">
                              <input
                                type="radio"
                                name={`accRefundType_${ord.orderNumber}`}
                                checked={refundType === 'partial'}
                                onChange={() => setRefundType('partial')}
                                className="accent-[#C9A96E]"
                              />
                              <span>{locale === 'ar' ? 'استرداد جزئي' : 'Partial Refund'}</span>
                            </label>
                          </div>

                          {refundType === 'partial' && (
                            <input
                              type="number"
                              required
                              min="0.01"
                              step="0.01"
                              max={ord.payment.availableAfterPending}
                              value={refundAmount}
                              onChange={(e) => setRefundAmount(e.target.value)}
                              placeholder={`${ord.payment.currency} (max ${ord.payment.availableAfterPending})`}
                              className="w-full sm:w-56 bg-[#121214] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB] font-mono-tabular"
                            />
                          )}

                          <textarea
                            required
                            minLength={5}
                            maxLength={500}
                            rows={2}
                            value={refundReason}
                            onChange={(e) => setRefundReason(e.target.value)}
                            placeholder={locale === 'ar' ? 'سبب طلب الاسترداد...' : 'Reason for refund...'}
                            className="w-full bg-[#121214] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                          />

                          <div className="flex gap-2">
                            <LuxuryButton type="submit" disabled={submittingRefund}>
                              {submittingRefund
                                ? t(locale, 'loading')
                                : locale === 'ar'
                                ? 'إرسال الطلب'
                                : 'Submit Request'}
                            </LuxuryButton>
                            <LuxuryButton type="button" variant="ghost" onClick={() => setActiveRefundOrder(null)}>
                              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                            </LuxuryButton>
                          </div>
                        </form>
                      )}

                      {ord.refunds && ord.refunds.length > 0 && (
                        <div className="space-y-2 pt-2">
                          {ord.refunds.map((ref) => {
                            const rMeta = REFUND_STATUS_META[ref.status] ?? REFUND_STATUS_META.refund_requested;
                            return (
                              <div key={ref.refundNumber} className="bg-[#0B0B0C] border border-[#24211D] p-3 space-y-1.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-mono-tabular text-[#C9A96E]">{ref.refundNumber}</span>
                                  <span className={`px-2 py-0.5 border text-[11px] ${rMeta.badgeClass}`}>
                                    {locale === 'ar' ? rMeta.ar : rMeta.en}
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-4 text-[#B6AEA0] tabular-nums">
                                  <span>
                                    {locale === 'ar' ? 'المطلوب:' : 'Requested:'}{' '}
                                    {formatExactCurrency(ref.requestedAmountCurrency, ordCurrency, locale)}
                                  </span>
                                  {ref.approvedAmountCurrency !== null && (
                                    <span>
                                      {locale === 'ar' ? 'المعتمد:' : 'Approved:'}{' '}
                                      {formatExactCurrency(ref.approvedAmountCurrency, ordCurrency, locale)}
                                    </span>
                                  )}
                                  {ref.externalRefundRef && (
                                    <span className="font-mono-tabular text-[#A39A8A]">
                                      Ref: {ref.externalRefundRef}
                                    </span>
                                  )}
                                  <span className="text-[#8D8477]">
                                    {new Date(ref.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#7D7568]">
                                  {locale === 'ar'
                                    ? 'يعتمد وصول الأموال الفعلي على البنك ومزود الدفع.'
                                    : 'Actual fund arrival depends on your bank and payment provider.'}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>
          )}

          {tab === 'profile' && (
            <form onSubmit={saveProfile} className="max-w-md bg-[#121214] border border-[#24211D] p-6 space-y-4">
              <label className="block space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'الاسم الكامل' : 'Full Name'}</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
                />
              </label>
              <label className="block space-y-1.5 text-xs text-[#A39A8A]">
                <span>{locale === 'ar' ? 'رقم الجوال' : 'Phone'}</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
                />
              </label>
              <LuxuryButton type="submit">{locale === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}</LuxuryButton>
            </form>
          )}

          {tab === 'addresses' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-3">
                {addresses.map((a) => (
                  <div key={a.id} className="bg-[#121214] border border-[#24211D] p-4 flex justify-between gap-4">
                    <div className="text-xs space-y-1">
                      <div className="text-sm font-medium text-[#F5F2EB]">{a.label} · {a.recipientName}</div>
                      <div className="text-[#A39A8A]">{a.street}, {a.city}, {a.countryCode}</div>
                      <div className="text-[#8D8477] font-mono-tabular">{a.phone}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAddress(a.id)}
                      aria-label={`Delete ${a.label}`}
                      className="text-[#8D8477] hover:text-[#D4847A]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <form onSubmit={createAddress} className="lg:col-span-5 bg-[#121214] border border-[#24211D] p-5 space-y-3">
                <h2 className="font-display text-xl text-[#F5F2EB]">
                  {locale === 'ar' ? 'إضافة عنوان جديد' : 'Add Delivery Address'}
                </h2>
                <input required value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} placeholder="Label (Home/Office)" className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={addrRecipient} onChange={(e) => setAddrRecipient(e.target.value)} placeholder={locale === 'ar' ? 'اسم المستلم' : 'Recipient Name'} className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="+20 10X / +966 5X" className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <select value={addrCountry} onChange={(e) => setAddrCountry(e.target.value as GccCountryCode)} className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  {zones.map((z) => (
                    <option key={z.countryCode} value={z.countryCode}>{locale === 'ar' ? z.countryNameAr : z.countryNameEn}</option>
                  ))}
                </select>
                <select aria-label={locale === 'ar' ? 'المدينة' : 'City'} value={addrCity} onChange={(e) => setAddrCity(e.target.value)} className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  {(selectedAddrZone?.cities ?? [addrCity]).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input required value={addrStreet} onChange={(e) => setAddrStreet(e.target.value)} placeholder={locale === 'ar' ? 'الشارع والحي' : 'Street & District'} className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <LuxuryButton type="submit">{locale === 'ar' ? 'حفظ العنوان' : 'Save Address'}</LuxuryButton>
              </form>
            </div>
          )}

          {tab === 'wishlist' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {wishlistProducts.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  locale={locale}
                  currency={currency}
                  onOpen={(slug) => navigate({ name: 'product', slug })}
                  onQuickAdd={(prod) => {
                    const v = prod.variants.find((x) => x.isActive && x.volumeMl === 50) || prod.variants.find((x) => x.isActive) || prod.variants[0];
                    if (v) addToCart(prod, v, 1, false);
                  }}
                />
              ))}
            </div>
          )}

          {tab === 'loyalty' && (
            <div className="bg-[#121214] border border-[#24211D] p-6 space-y-4">
              <div className="flex gap-8 border-b border-[#24211D] pb-4 tabular-nums">
                <div>
                  <div className="text-xs text-[#8D8477]">{locale === 'ar' ? 'الرصيد الحالي' : 'Points Balance'}</div>
                  <div className="text-2xl font-semibold text-[#C9A96E]">{loyaltyData?.account.pointsBalance ?? 0}</div>
                </div>
                <div>
                  <div className="text-xs text-[#8D8477]">{locale === 'ar' ? 'الفئة' : 'Tier'}</div>
                  <div className="text-2xl font-display text-[#F5F2EB]">{loyaltyData?.account.tier ?? 'Amber'}</div>
                </div>
              </div>
              <div className="space-y-2 text-xs">
                {(loyaltyData?.transactions ?? []).map((tx: any) => (
                  <div key={tx.id} className="flex justify-between py-1.5 border-b border-[#1E1C19]">
                    <span className="text-[#D0C8B8]">{tx.reason}</span>
                    <span className="font-mono-tabular text-[#C9A96E]">+{tx.pointsDelta}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
