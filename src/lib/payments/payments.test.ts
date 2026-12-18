import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionRefundStatus,
  computeRefundAccounting,
  deriveOrderPaymentStatusAfterRefund,
  evaluatePaymentReconciliation,
  fromCurrencyMinorUnits,
  toCurrencyMinorUnits,
  validateNewRefundRequest,
} from './refundLogic.ts';
import { ApsPaymentAdapter, computeApsSignature, verifyApsSignature } from './aps.ts';
import { PayTabsPaymentAdapter, verifyPayTabsWebhookSignature } from './paytabs.ts';
import { convertFromSar, formatCurrency, formatExactCurrency } from '../currency.ts';
import { expandPermissionsForRoles, hasPermission } from '../rbac.ts';
import { signOrderAccessToken, verifyOrderAccessToken } from '../security.ts';

test('1. Full refund lifecycle, minor-unit math, and status derivation (never refunded prematurely)', () => {
  const reqCheck = validateNewRefundRequest({
    paymentStatus: 'paid',
    paymentMethod: 'online',
    originalPaidAmount: 1320,
    succeededRefundsTotal: 0,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 1320,
    currency: 'EGP',
  });
  assert.equal(reqCheck.ok, true);
  assert.equal(reqCheck.refundType, 'full');

  // Strict state machine progression
  assert.equal(canTransitionRefundStatus('refund_requested', 'refund_under_review'), true);
  assert.equal(canTransitionRefundStatus('refund_under_review', 'refund_approved'), true);
  assert.equal(canTransitionRefundStatus('refund_approved', 'refund_processing'), true);
  assert.equal(canTransitionRefundStatus('refund_processing', 'refund_succeeded'), true);
  assert.equal(canTransitionRefundStatus('refund_requested', 'refund_succeeded'), false);

  // Order remains paid while refund is still processing, only becomes refunded on refund_succeeded
  assert.equal(
    deriveOrderPaymentStatusAfterRefund({ originalPaidAmount: 1320, newTotalSucceededRefunded: 0, currency: 'EGP' }),
    'paid',
  );
  assert.equal(
    deriveOrderPaymentStatusAfterRefund({ originalPaidAmount: 1320, newTotalSucceededRefunded: 1320, currency: 'EGP' }),
    'refunded',
  );
});

test('2. Partial refunds compute exact remaining balances in EGP (2 decimals) and KWD (3 decimals)', () => {
  assert.equal(toCurrencyMinorUnits(105.25, 'EGP'), 10525);
  assert.equal(fromCurrencyMinorUnits(10525, 'EGP'), 105.25);
  assert.equal(toCurrencyMinorUnits(12.345, 'KWD'), 12345);
  assert.equal(fromCurrencyMinorUnits(12345, 'KWD'), 12.345);

  const firstPartial = validateNewRefundRequest({
    paymentStatus: 'paid',
    paymentMethod: 'online',
    originalPaidAmount: 2000,
    succeededRefundsTotal: 0,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 650.5,
    currency: 'EGP',
  });
  assert.equal(firstPartial.ok, true);
  assert.equal(firstPartial.refundType, 'partial');

  const statusAfterFirst = deriveOrderPaymentStatusAfterRefund({
    originalPaidAmount: 2000,
    newTotalSucceededRefunded: 650.5,
    currency: 'EGP',
  });
  assert.equal(statusAfterFirst, 'partially_refunded');

  const accounting = computeRefundAccounting({
    originalPaidAmount: 2000,
    succeededRefundsTotal: 650.5,
    pendingRefundsTotal: 0,
    currency: 'EGP',
  });
  assert.equal(accounting.refundableRemaining, 1349.5);
  assert.equal(accounting.availableAfterPending, 1349.5);

  // Second partial refund up to remaining 1349.5
  const secondPartial = validateNewRefundRequest({
    paymentStatus: 'partially_refunded',
    paymentMethod: 'online',
    originalPaidAmount: 2000,
    succeededRefundsTotal: 650.5,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 1349.5,
    currency: 'EGP',
  });
  assert.equal(secondPartial.ok, true);
});

test('3. Duplicate refund request blocked while an active pending refund is open', () => {
  const blocked = validateNewRefundRequest({
    paymentStatus: 'paid',
    paymentMethod: 'online',
    originalPaidAmount: 1500,
    succeededRefundsTotal: 0,
    pendingRefundsTotal: 500,
    hasActivePendingRefund: true,
    requestedAmount: 500,
    currency: 'EGP',
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, 'PENDING_REFUND_EXISTS');
});

test('4. Over-refund blocked when requested exceeds original paid minus already refunded', () => {
  const overRefund = validateNewRefundRequest({
    paymentStatus: 'partially_refunded',
    paymentMethod: 'online',
    originalPaidAmount: 1000,
    succeededRefundsTotal: 400,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 600.01,
    currency: 'SAR',
  });
  assert.equal(overRefund.ok, false);
  assert.equal(overRefund.errorCode, 'EXCEEDS_REFUNDABLE_BALANCE');
});

test('5. Refund rejected on unpaid online or uncollected COD orders', () => {
  const unpaidOnline = validateNewRefundRequest({
    paymentStatus: 'pending',
    paymentMethod: 'online',
    originalPaidAmount: 1000,
    succeededRefundsTotal: 0,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 1000,
    currency: 'EGP',
  });
  assert.equal(unpaidOnline.ok, false);
  assert.equal(unpaidOnline.errorCode, 'ORDER_NOT_PAID');

  const uncollectedCod = validateNewRefundRequest({
    paymentStatus: 'cod_pending_confirmation',
    paymentMethod: 'cod',
    originalPaidAmount: 1000,
    succeededRefundsTotal: 0,
    pendingRefundsTotal: 0,
    hasActivePendingRefund: false,
    requestedAmount: 1000,
    currency: 'EGP',
  });
  assert.equal(uncollectedCod.ok, false);
  assert.equal(uncollectedCod.errorCode, 'UNPAID_COD');
});

test('6. Rejected & failed refund transitions enforce safe terminal/retry states', () => {
  assert.equal(canTransitionRefundStatus('refund_requested', 'refund_rejected'), true);
  assert.equal(canTransitionRefundStatus('refund_rejected', 'refund_approved'), false);
  assert.equal(canTransitionRefundStatus('refund_succeeded', 'refund_failed'), false);

  assert.equal(canTransitionRefundStatus('refund_processing', 'refund_failed'), true);
  assert.equal(canTransitionRefundStatus('refund_failed', 'refund_processing'), true);
  assert.equal(canTransitionRefundStatus('refund_failed', 'refund_rejected'), true);
});

test('7 & 8. Provider connection failure and DB/provider mismatch trigger under_review & mismatch flags', () => {
  const offlineCheck = evaluatePaymentReconciliation({
    localPaymentStatus: 'pending',
    localAmountCurrency: 1500,
    localCurrency: 'EGP',
    providerReachable: false,
    providerReportedStatus: 'unknown',
  });
  assert.equal(offlineCheck.reconciliationStatus, 'under_review');
  assert.equal(offlineCheck.shouldFlagUnderReview, true);

  const amountMismatch = evaluatePaymentReconciliation({
    localPaymentStatus: 'paid',
    localAmountCurrency: 1500,
    localCurrency: 'EGP',
    providerReachable: true,
    providerReportedStatus: 'paid',
    providerAmountCurrency: 1200,
    providerCurrency: 'EGP',
  });
  assert.equal(amountMismatch.reconciliationStatus, 'mismatch');
  assert.equal(amountMismatch.shouldFlagUnderReview, true);

  const currencyMismatch = evaluatePaymentReconciliation({
    localPaymentStatus: 'paid',
    localAmountCurrency: 1500,
    localCurrency: 'EGP',
    providerReachable: true,
    providerReportedStatus: 'paid',
    providerAmountCurrency: 1500,
    providerCurrency: 'SAR',
  });
  assert.equal(currencyMismatch.reconciliationStatus, 'mismatch');
  assert.equal(currencyMismatch.shouldFlagUnderReview, true);

  const conflictStatus = evaluatePaymentReconciliation({
    localPaymentStatus: 'paid',
    localAmountCurrency: 1500,
    localCurrency: 'EGP',
    providerReachable: true,
    providerReportedStatus: 'failed',
    providerAmountCurrency: 1500,
    providerCurrency: 'EGP',
  });
  assert.equal(conflictStatus.reconciliationStatus, 'mismatch');

  const cleanMatch = evaluatePaymentReconciliation({
    localPaymentStatus: 'paid',
    localAmountCurrency: 1500,
    localCurrency: 'EGP',
    providerReachable: true,
    providerReportedStatus: 'paid',
    providerAmountCurrency: 1500,
    providerCurrency: 'EGP',
  });
  assert.equal(cleanMatch.reconciliationStatus, 'matched');
  assert.equal(cleanMatch.shouldFlagUnderReview, false);
});

test('9. Amazon Payment Services (APS) SHA-256 signature calculation, verification, and webhook parsing', () => {
  const phrase = 'TEST_SHA_PHRASE_AL_AREEQ';
  const payload = {
    command: 'PURCHASE',
    merchant_reference: 'ORD-123456-ABCD',
    amount: '264000',
    currency: 'EGP',
    status: '14',
    fort_id: 'FORT998877',
    response_message: 'Success',
  };
  const sig = computeApsSignature(payload, phrase, 'sha256');
  assert.equal(verifyApsSignature({ ...payload, signature: sig }, phrase, 'sha256'), true);
  assert.equal(verifyApsSignature({ ...payload, amount: '100', signature: sig }, phrase, 'sha256'), false);

  const adapter = new ApsPaymentAdapter();
  const parsedPurchase = adapter.parseWebhook({ ...payload, signature: sig });
  assert.equal(parsedPurchase?.eventType, 'payment.succeeded');
  assert.equal(parsedPurchase?.orderNumber, 'ORD-123456-ABCD');
  assert.equal(parsedPurchase?.amountCurrency, 2640);
  assert.equal(parsedPurchase?.transactionReference, 'FORT998877');

  const parsedRefund = adapter.parseWebhook({
    command: 'REFUND',
    merchant_reference: 'ORD-123456-ABCD',
    amount: '132000',
    currency: 'EGP',
    status: '06',
    fort_id: 'FORTREF55',
    response_message: 'Refunded',
  });
  assert.equal(parsedRefund?.eventType, 'refund.succeeded');
  assert.equal(parsedRefund?.externalRefundRef, 'FORTREF55');
  assert.equal(parsedRefund?.amountCurrency, 1320);
});

test('10. PayTabs Egypt HMAC-SHA256 webhook verification and delayed refund/sale parsing', () => {
  const serverKey = 'PT_SERVER_KEY_SANDBOX_TEST';
  const rawBody = JSON.stringify({
    tran_ref: 'TST2600001122',
    tran_type: 'refund',
    cart_id: 'ORD-778899-EFGH',
    cart_amount: 950.5,
    cart_currency: 'EGP',
    payment_result: { response_status: 'A', response_message: 'Authorised' },
    payment_info: { card_scheme: 'Meeza' },
  });
  const validSig = crypto.createHmac('sha256', serverKey).update(rawBody).digest('hex');

  assert.equal(verifyPayTabsWebhookSignature(rawBody, validSig, serverKey), true);
  assert.equal(verifyPayTabsWebhookSignature(`${rawBody} `, validSig, serverKey), false);

  const adapter = new PayTabsPaymentAdapter();
  const parsed = adapter.parseWebhook(JSON.parse(rawBody));
  assert.equal(parsed?.eventType, 'refund.succeeded');
  assert.equal(parsed?.orderNumber, 'ORD-778899-EFGH');
  assert.equal(parsed?.externalRefundRef, 'TST2600001122');
  assert.equal(parsed?.amountCurrency, 950.5);
  assert.equal(parsed?.paymentMethodDetail, 'meeza');
});

test('11. Order access token & RBAC separation of duties (refunds:approve vs refunds:execute)', () => {
  const token = signOrderAccessToken('ORD-555111-AA', 'Client@Example.com');
  const verified = verifyOrderAccessToken(token, 'ORD-555111-AA');
  assert.equal(verified?.email, 'client@example.com');
  assert.equal(verifyOrderAccessToken(token, 'ORD-999999-ZZ'), null);

  const orderManagerPerms = expandPermissionsForRoles(['order_manager']);
  assert.equal(hasPermission(orderManagerPerms, 'refunds:approve'), true);
  assert.equal(hasPermission(orderManagerPerms, 'payments:reconcile'), true);
  assert.equal(hasPermission(orderManagerPerms, 'refunds:execute'), false);

  const supportPerms = expandPermissionsForRoles(['support']);
  assert.equal(hasPermission(supportPerms, 'refunds:read'), true);
  assert.equal(hasPermission(supportPerms, 'refunds:approve'), false);

  const customerPerms = expandPermissionsForRoles(['customer']);
  assert.equal(hasPermission(customerPerms, 'refunds:read'), false);
  assert.equal(hasPermission(customerPerms, 'refunds:execute'), false);
});

test('12. EGP currency formatting and conversion accuracy', () => {
  assert.equal(convertFromSar(100, 'EGP'), 1320);
  assert.equal(formatCurrency(100, 'EGP', 'en'), 'EGP 1,320.00');
  assert.equal(formatExactCurrency(1320, 'EGP', 'ar'), '1,320.00 ج.م');
});
