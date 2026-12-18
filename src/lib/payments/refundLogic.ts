import { GCC_CURRENCIES, type SupportedCurrencyCode } from '../currency.ts';
import type { ReconciliationState, RefundStatus } from './types.ts';

export const REFUND_STATUSES: RefundStatus[] = [
  'refund_requested',
  'refund_under_review',
  'refund_approved',
  'refund_processing',
  'refund_succeeded',
  'refund_failed',
  'refund_rejected',
];

export const ACTIVE_PENDING_REFUND_STATUSES: RefundStatus[] = [
  'refund_requested',
  'refund_under_review',
  'refund_approved',
  'refund_processing',
];

export function getCurrencyDecimals(currency: string): number {
  const cfg = GCC_CURRENCIES[currency as SupportedCurrencyCode];
  return cfg?.decimals ?? 2;
}

export function toCurrencyMinorUnits(amount: number, currency: string): number {
  const decimals = getCurrencyDecimals(currency);
  const factor = Math.pow(10, decimals);
  return Math.round((amount + Number.EPSILON) * factor);
}

export function fromCurrencyMinorUnits(minor: number, currency: string): number {
  const decimals = getCurrencyDecimals(currency);
  const factor = Math.pow(10, decimals);
  return Math.round(minor) / factor;
}

export function computeRefundAccounting(params: {
  originalPaidAmount: number;
  succeededRefundsTotal: number;
  pendingRefundsTotal: number;
  currency: string;
}): {
  originalPaidAmount: number;
  succeededRefundedAmount: number;
  pendingRefundAmount: number;
  refundableRemaining: number;
  availableAfterPending: number;
} {
  const paidMinor = Math.max(0, toCurrencyMinorUnits(params.originalPaidAmount, params.currency));
  const succeededMinor = Math.max(0, toCurrencyMinorUnits(params.succeededRefundsTotal, params.currency));
  const pendingMinor = Math.max(0, toCurrencyMinorUnits(params.pendingRefundsTotal, params.currency));

  const remainingMinor = Math.max(0, paidMinor - succeededMinor);
  const availableAfterPendingMinor = Math.max(0, paidMinor - succeededMinor - pendingMinor);

  return {
    originalPaidAmount: fromCurrencyMinorUnits(paidMinor, params.currency),
    succeededRefundedAmount: fromCurrencyMinorUnits(succeededMinor, params.currency),
    pendingRefundAmount: fromCurrencyMinorUnits(pendingMinor, params.currency),
    refundableRemaining: fromCurrencyMinorUnits(remainingMinor, params.currency),
    availableAfterPending: fromCurrencyMinorUnits(availableAfterPendingMinor, params.currency),
  };
}

export interface RefundValidationInput {
  paymentStatus: string;
  paymentMethod: string;
  originalPaidAmount: number;
  succeededRefundsTotal: number;
  pendingRefundsTotal: number;
  hasActivePendingRefund: boolean;
  requestedAmount: number;
  currency: string;
}

export function validateNewRefundRequest(input: RefundValidationInput): {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  refundType?: 'full' | 'partial';
} {
  if (input.paymentMethod === 'cod' && input.paymentStatus !== 'paid') {
    return {
      ok: false,
      errorCode: 'UNPAID_COD',
      errorMessage: 'Cash on Delivery orders can only be refunded after payment collection is confirmed.',
    };
  }

  if (input.paymentStatus !== 'paid' && input.paymentStatus !== 'partially_refunded') {
    return {
      ok: false,
      errorCode: 'ORDER_NOT_PAID',
      errorMessage: `Cannot refund a payment with status "${input.paymentStatus}".`,
    };
  }

  if (!Number.isFinite(input.requestedAmount) || input.requestedAmount <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_AMOUNT',
      errorMessage: 'Refund amount must be greater than zero.',
    };
  }

  if (input.hasActivePendingRefund) {
    return {
      ok: false,
      errorCode: 'PENDING_REFUND_EXISTS',
      errorMessage: 'An active refund request is already in progress for this transaction.',
    };
  }

  const requestedMinor = toCurrencyMinorUnits(input.requestedAmount, input.currency);
  const accounting = computeRefundAccounting({
    originalPaidAmount: input.originalPaidAmount,
    succeededRefundsTotal: input.succeededRefundsTotal,
    pendingRefundsTotal: input.pendingRefundsTotal,
    currency: input.currency,
  });

  const maxAllowedMinor = toCurrencyMinorUnits(accounting.availableAfterPending, input.currency);
  if (requestedMinor > maxAllowedMinor) {
    return {
      ok: false,
      errorCode: 'EXCEEDS_REFUNDABLE_BALANCE',
      errorMessage: `Requested refund (${input.requestedAmount} ${input.currency}) exceeds remaining refundable balance (${accounting.availableAfterPending} ${input.currency}).`,
    };
  }

  const paidMinor = toCurrencyMinorUnits(input.originalPaidAmount, input.currency);
  const refundType: 'full' | 'partial' =
    accounting.succeededRefundedAmount === 0 && requestedMinor === paidMinor ? 'full' : 'partial';

  return { ok: true, refundType };
}

const ALLOWED_TRANSITIONS: Record<RefundStatus, RefundStatus[]> = {
  refund_requested: ['refund_under_review', 'refund_approved', 'refund_rejected'],
  refund_under_review: ['refund_approved', 'refund_rejected'],
  refund_approved: ['refund_processing', 'refund_rejected'],
  refund_processing: ['refund_succeeded', 'refund_failed'],
  refund_failed: ['refund_under_review', 'refund_processing', 'refund_rejected'],
  refund_succeeded: [],
  refund_rejected: [],
};

export function canTransitionRefundStatus(from: RefundStatus, to: RefundStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function deriveOrderPaymentStatusAfterRefund(params: {
  originalPaidAmount: number;
  newTotalSucceededRefunded: number;
  currency: string;
}): 'paid' | 'partially_refunded' | 'refunded' {
  const paidMinor = toCurrencyMinorUnits(params.originalPaidAmount, params.currency);
  const refundedMinor = toCurrencyMinorUnits(params.newTotalSucceededRefunded, params.currency);
  if (refundedMinor <= 0) return 'paid';
  if (refundedMinor >= paidMinor) return 'refunded';
  return 'partially_refunded';
}

export function evaluatePaymentReconciliation(params: {
  localPaymentStatus: string;
  localAmountCurrency: number;
  localCurrency: string;
  providerReachable: boolean;
  providerReportedStatus: 'paid' | 'pending' | 'failed' | 'refunded' | 'partially_refunded' | 'unknown';
  providerAmountCurrency?: number;
  providerCurrency?: string;
}): {
  reconciliationStatus: ReconciliationState;
  shouldFlagUnderReview: boolean;
  reason?: string;
} {
  if (!params.providerReachable || params.providerReportedStatus === 'unknown') {
    return {
      reconciliationStatus: 'under_review',
      shouldFlagUnderReview: true,
      reason: 'Provider verification unreachable or status inconclusive; marked under review without automatic retry.',
    };
  }

  if (params.providerCurrency && params.providerCurrency.toUpperCase() !== params.localCurrency.toUpperCase()) {
    return {
      reconciliationStatus: 'mismatch',
      shouldFlagUnderReview: true,
      reason: `Currency mismatch: local ${params.localCurrency} vs provider ${params.providerCurrency}`,
    };
  }

  if (params.providerAmountCurrency !== undefined) {
    const localMinor = toCurrencyMinorUnits(params.localAmountCurrency, params.localCurrency);
    const providerMinor = toCurrencyMinorUnits(params.providerAmountCurrency, params.localCurrency);
    if (Math.abs(localMinor - providerMinor) > 1) {
      return {
        reconciliationStatus: 'mismatch',
        shouldFlagUnderReview: true,
        reason: `Amount mismatch: local ${params.localAmountCurrency} vs provider ${params.providerAmountCurrency}`,
      };
    }
  }

  const normalizedLocal = params.localPaymentStatus;
  const reported = params.providerReportedStatus;

  const exactMatch =
    normalizedLocal === reported ||
    (normalizedLocal === 'under_review' && reported === 'pending');

  if (!exactMatch) {
    // Example: DB shows paid, provider shows failed or pending -> flag mismatch/under_review!
    // Example: DB shows pending, provider shows paid -> mismatch flagged so caller can safely sync or review.
    return {
      reconciliationStatus: 'mismatch',
      shouldFlagUnderReview: true,
      reason: `Status conflict: local "${normalizedLocal}" vs provider "${reported}"`,
    };
  }

  return {
    reconciliationStatus: 'matched',
    shouldFlagUnderReview: false,
  };
}
