import type { PaymentMethodCapability, RefundStatus } from './payments/types';

export const REFUND_STATUS_META: Record<
  RefundStatus,
  { ar: string; en: string; badgeClass: string }
> = {
  refund_requested: {
    ar: 'تم استلام طلب الاسترداد',
    en: 'Refund Requested',
    badgeClass: 'border-[#5B4728] bg-[#1D1812] text-[#D8B47C]',
  },
  refund_under_review: {
    ar: 'طلب الاسترداد قيد المراجعة',
    en: 'Under Review',
    badgeClass: 'border-[#5B4728] bg-[#1D1812] text-[#E6C78B]',
  },
  refund_approved: {
    ar: 'تمت الموافقة — بانتظار التنفيذ عبر البوابة',
    en: 'Approved — Pending Gateway Payout',
    badgeClass: 'border-[#475E49] bg-[#131C14] text-[#B7D4A8]',
  },
  refund_processing: {
    ar: 'جاري التنفيذ لدى مزود الدفع',
    en: 'Processing at Payment Provider',
    badgeClass: 'border-[#3E4C63] bg-[#11161F] text-[#A8C4E8]',
  },
  refund_succeeded: {
    ar: 'تم رد الأموال',
    en: 'Refund Succeeded',
    badgeClass: 'border-[#496A42] bg-[#121D12] text-[#9EC48F]',
  },
  refund_failed: {
    ar: 'فشل تنفيذ الاسترداد',
    en: 'Refund Failed',
    badgeClass: 'border-[#8D413D] bg-[#211314] text-[#F4D5D2]',
  },
  refund_rejected: {
    ar: 'تم رفض طلب الاسترداد',
    en: 'Refund Rejected',
    badgeClass: 'border-[#8D413D] bg-[#211314] text-[#D4847A]',
  },
};

export const PAYMENT_STATUS_META: Record<
  string,
  { ar: string; en: string; badgeClass: string }
> = {
  pending: {
    ar: 'بانتظار إتمام الدفع',
    en: 'Pending Payment',
    badgeClass: 'border-[#5B4728] bg-[#1D1812] text-[#D8B47C]',
  },
  cod_pending_confirmation: {
    ar: 'الدفع عند الاستلام (قيد التأكيد)',
    en: 'COD Pending Confirmation',
    badgeClass: 'border-[#5B4728] bg-[#1D1812] text-[#D8B47C]',
  },
  paid: {
    ar: 'مدفوع ومؤكد',
    en: 'Paid & Verified',
    badgeClass: 'border-[#496A42] bg-[#121D12] text-[#9EC48F]',
  },
  partially_refunded: {
    ar: 'مسترد جزئياً',
    en: 'Partially Refunded',
    badgeClass: 'border-[#3E4C63] bg-[#11161F] text-[#A8C4E8]',
  },
  refunded: {
    ar: 'مسترد بالكامل',
    en: 'Fully Refunded',
    badgeClass: 'border-[#496A42] bg-[#121D12] text-[#9EC48F]',
  },
  failed: {
    ar: 'فشلت عملية الدفع',
    en: 'Payment Failed',
    badgeClass: 'border-[#8D413D] bg-[#211314] text-[#D4847A]',
  },
  under_review: {
    ar: 'قيد المراجعة والمطابقة',
    en: 'Under Reconciliation Review',
    badgeClass: 'border-[#8D413D] bg-[#211314] text-[#E6C78B]',
  },
};

export const METHOD_CAPABILITY_LABELS: Record<PaymentMethodCapability, { ar: string; en: string }> = {
  visa: { ar: 'Visa', en: 'Visa' },
  mastercard: { ar: 'Mastercard', en: 'Mastercard' },
  mada: { ar: 'مدى (Mada)', en: 'Mada' },
  meeza: { ar: 'ميزة (Meeza)', en: 'Meeza' },
  apple_pay: { ar: 'Apple Pay', en: 'Apple Pay' },
  google_pay: { ar: 'Google Pay', en: 'Google Pay' },
  valu: { ar: 'valU', en: 'valU' },
  knet: { ar: 'كي نت (KNET)', en: 'KNET' },
};

const TOKEN_STORAGE_PREFIX = 'al_areeq_ord_tok_';

export function storeOrderAccessToken(orderNumber: string, token?: string | null): void {
  if (!orderNumber || !token) return;
  try {
    sessionStorage.setItem(`${TOKEN_STORAGE_PREFIX}${orderNumber}`, token);
  } catch {
    // ignore storage errors
  }
}

export function readOrderAccessToken(orderNumber?: string | null): string | undefined {
  if (!orderNumber) return undefined;
  try {
    return sessionStorage.getItem(`${TOKEN_STORAGE_PREFIX}${orderNumber}`) || undefined;
  } catch {
    return undefined;
  }
}
