import crypto from 'node:crypto';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  orders,
  paymentEvents,
  payments,
  reconciliationRuns,
  refunds,
} from './schema.ts';
import {
  executeProviderRefund,
  verifyPaymentWithProvider,
  verifyRefundWithProvider,
  type PaymentProviderCode,
  type RefundStatus,
} from '../lib/payments/adapter.ts';
import {
  ACTIVE_PENDING_REFUND_STATUSES,
  canTransitionRefundStatus,
  computeRefundAccounting,
  deriveOrderPaymentStatusAfterRefund,
  evaluatePaymentReconciliation,
  fromCurrencyMinorUnits,
  getCurrencyDecimals,
  toCurrencyMinorUnits,
  validateNewRefundRequest,
} from '../lib/payments/refundLogic.ts';
import { reverseOrderEffectsOnCancelOrRefund } from './orders.ts';

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function confirmSucceededRefundInTx(
  tx: DbTransaction,
  params: {
    refundRow: typeof refunds.$inferSelect;
    externalRefundRef: string;
    providerStatus: string;
    gatewayFeeCurrency?: number;
    actorProfileId?: number | null;
  },
) {
  const { refundRow } = params;
  const [order] = await tx.select().from(orders).where(eq(orders.id, refundRow.orderId)).for('update');
  const [payment] = await tx.select().from(payments).where(eq(payments.id, refundRow.paymentId)).for('update');
  if (!order || !payment) {
    throw new Error('Linked order or payment record not found.');
  }

  const allOrderRefunds = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id));
  const decimals = getCurrencyDecimals(payment.currency);
  const effectiveRefundAmount = Number(refundRow.approvedAmountCurrency ?? refundRow.requestedAmountCurrency);

  const priorSucceededMinor = allOrderRefunds
    .filter((r) => r.id !== refundRow.id && r.status === 'refund_succeeded')
    .reduce((sum, r) => sum + toCurrencyMinorUnits(Number(r.refundedAmountCurrency), payment.currency), 0);

  const thisRefundMinor = toCurrencyMinorUnits(effectiveRefundAmount, payment.currency);
  const newTotalSucceeded = fromCurrencyMinorUnits(priorSucceededMinor + thisRefundMinor, payment.currency);
  const originalPaid = Number(payment.amountCurrency);

  const nextPaymentStatus = deriveOrderPaymentStatusAfterRefund({
    originalPaidAmount: originalPaid,
    newTotalSucceededRefunded: newTotalSucceeded,
    currency: payment.currency,
  });

  const now = new Date();
  const [updatedRefund] = await tx
    .update(refunds)
    .set({
      status: 'refund_succeeded',
      refundedAmountCurrency: effectiveRefundAmount.toFixed(decimals),
      externalRefundRef: params.externalRefundRef || refundRow.externalRefundRef,
      providerStatus: params.providerStatus || refundRow.providerStatus,
      gatewayFeeCurrency: (params.gatewayFeeCurrency ?? Number(refundRow.gatewayFeeCurrency ?? 0)).toFixed(decimals),
      reconciliationStatus: 'matched',
      confirmedAt: now,
      updatedAt: now,
    })
    .where(eq(refunds.id, refundRow.id))
    .returning();

  await tx
    .update(payments)
    .set({
      status: nextPaymentStatus,
      refundedAmountCurrency: newTotalSucceeded.toFixed(decimals),
      providerStatus: params.providerStatus || payment.providerStatus,
      reconciliationStatus: 'matched',
      lastVerifiedAt: now,
      updatedAt: now,
    })
    .where(eq(payments.id, payment.id));

  await tx
    .update(orders)
    .set({
      paymentStatus: nextPaymentStatus,
      orderStatus: nextPaymentStatus === 'refunded' ? 'refunded' : order.orderStatus,
      updatedAt: now,
    })
    .where(eq(orders.id, order.id));

  if (nextPaymentStatus === 'refunded') {
    await reverseOrderEffectsOnCancelOrRefund(tx, {
      existingOrder: order,
      actorProfileId: params.actorProfileId ?? null,
      reason: `Full refund ${refundRow.refundNumber} confirmed via ${refundRow.provider}`,
      referenceType: 'order_refund',
    });
  }

  return {
    refund: updatedRefund,
    nextPaymentStatus,
    newTotalSucceeded,
  };
}

export async function createRefundRequest(params: {
  orderNumber: string;
  requestedAmountCurrency?: number;
  reason: string;
  requestedByEmail: string;
  requestedByProfileId: number | null;
  idempotencyKey?: string;
  isAdminInitiated?: boolean;
}) {
  const idemKey =
    params.idempotencyKey?.trim() ||
    `req_${params.orderNumber}_${crypto.randomBytes(6).toString('hex')}`;

  return db.transaction(async (tx) => {
    const [existingByIdem] = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.idempotencyKey, idemKey));
    if (existingByIdem) {
      return { idempotentDuplicate: true, refund: existingByIdem };
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, params.orderNumber.trim()))
      .for('update');
    if (!order) {
      throw new Error('Order not found.');
    }

    if (!params.isAdminInitiated) {
      const emailMatches = order.guestEmail.toLowerCase() === params.requestedByEmail.trim().toLowerCase();
      const profileMatches =
        params.requestedByProfileId !== null && order.profileId === params.requestedByProfileId;
      if (!emailMatches && !profileMatches) {
        throw new Error('FORBIDDEN:You are not authorized to request a refund for this order.');
      }
    }

    const [payment] = await tx.select().from(payments).where(eq(payments.orderId, order.id)).for('update');
    if (!payment) {
      throw new Error('Payment record not found for this order.');
    }

    const existingRefunds = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.paymentId, payment.id))
      .for('update');

    const succeededTotal = existingRefunds
      .filter((r) => r.status === 'refund_succeeded')
      .reduce((s, r) => s + Number(r.refundedAmountCurrency), 0);

    const activePending = existingRefunds.filter((r) =>
      ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus),
    );
    const pendingTotal = activePending.reduce(
      (s, r) => s + Number(r.approvedAmountCurrency ?? r.requestedAmountCurrency),
      0,
    );

    const originalPaid = Number(payment.amountCurrency);
    const defaultRemaining = computeRefundAccounting({
      originalPaidAmount: originalPaid,
      succeededRefundsTotal: succeededTotal,
      pendingRefundsTotal: pendingTotal,
      currency: payment.currency,
    }).availableAfterPending;

    const targetAmount =
      params.requestedAmountCurrency !== undefined ? params.requestedAmountCurrency : defaultRemaining;

    const validation = validateNewRefundRequest({
      paymentStatus: payment.status,
      paymentMethod: payment.method,
      originalPaidAmount: originalPaid,
      succeededRefundsTotal: succeededTotal,
      pendingRefundsTotal: pendingTotal,
      hasActivePendingRefund: activePending.length > 0,
      requestedAmount: targetAmount,
      currency: payment.currency,
    });

    if (!validation.ok) {
      throw new Error(validation.errorMessage || 'Refund request validation failed.');
    }

    const decimals = getCurrencyDecimals(payment.currency);
    const refundNumber = `REF-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const [created] = await tx
      .insert(refunds)
      .values({
        refundNumber,
        orderId: order.id,
        paymentId: payment.id,
        provider: payment.provider,
        refundType: validation.refundType || 'full',
        status: 'refund_requested',
        requestedAmountCurrency: targetAmount.toFixed(decimals),
        currency: payment.currency,
        reason: params.reason.trim(),
        requestedByEmail: params.requestedByEmail.toLowerCase(),
        requestedByProfileId: params.requestedByProfileId,
        idempotencyKey: idemKey,
        originalTransactionRef: payment.transactionReference || payment.providerSessionId,
      })
      .returning();

    return { idempotentDuplicate: false, refund: created };
  });
}

export async function reviewRefundRequest(params: {
  refundId: number;
  decision: 'under_review' | 'approve' | 'reject';
  approvedAmountCurrency?: number;
  adminNote?: string;
  actorProfileId: number | null;
  actorEmail: string;
}) {
  return db.transaction(async (tx) => {
    const [refundRow] = await tx.select().from(refunds).where(eq(refunds.id, params.refundId)).for('update');
    if (!refundRow) {
      throw new Error('Refund request not found.');
    }

    const targetStatus: RefundStatus =
      params.decision === 'under_review'
        ? 'refund_under_review'
        : params.decision === 'approve'
        ? 'refund_approved'
        : 'refund_rejected';

    if (!canTransitionRefundStatus(refundRow.status as RefundStatus, targetStatus)) {
      throw new Error(`Cannot transition refund from "${refundRow.status}" to "${targetStatus}".`);
    }

    const [payment] = await tx.select().from(payments).where(eq(payments.id, refundRow.paymentId)).for('update');
    if (!payment) {
      throw new Error('Payment record not found.');
    }

    let approvedAmountStr: string | null = refundRow.approvedAmountCurrency;
    let nextRefundType = refundRow.refundType;

    if (targetStatus === 'refund_approved') {
      const siblingRefunds = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id));
      const succeededTotal = siblingRefunds
        .filter((r) => r.id !== refundRow.id && r.status === 'refund_succeeded')
        .reduce((s, r) => s + Number(r.refundedAmountCurrency), 0);
      const otherPendingTotal = siblingRefunds
        .filter((r) => r.id !== refundRow.id && ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus))
        .reduce((s, r) => s + Number(r.approvedAmountCurrency ?? r.requestedAmountCurrency), 0);

      const accounting = computeRefundAccounting({
        originalPaidAmount: Number(payment.amountCurrency),
        succeededRefundsTotal: succeededTotal,
        pendingRefundsTotal: otherPendingTotal,
        currency: payment.currency,
      });

      const chosenAmount = params.approvedAmountCurrency ?? Number(refundRow.requestedAmountCurrency);
      const chosenMinor = toCurrencyMinorUnits(chosenAmount, payment.currency);
      const maxMinor = toCurrencyMinorUnits(accounting.availableAfterPending, payment.currency);
      const paidMinor = toCurrencyMinorUnits(Number(payment.amountCurrency), payment.currency);

      if (chosenMinor <= 0 || chosenMinor > maxMinor) {
        throw new Error(
          `Approved refund amount (${chosenAmount} ${payment.currency}) exceeds available balance (${accounting.availableAfterPending} ${payment.currency}).`,
        );
      }

      const decimals = getCurrencyDecimals(payment.currency);
      approvedAmountStr = chosenAmount.toFixed(decimals);
      nextRefundType = succeededTotal === 0 && chosenMinor === paidMinor ? 'full' : 'partial';
    }

    const now = new Date();
    const [updated] = await tx
      .update(refunds)
      .set({
        status: targetStatus,
        refundType: nextRefundType,
        approvedAmountCurrency: approvedAmountStr,
        adminNote: params.adminNote?.trim() ?? refundRow.adminNote,
        reviewedByProfileId: params.actorProfileId,
        reviewedByEmail: params.actorEmail,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(refunds.id, refundRow.id))
      .returning();

    return updated;
  });
}

export async function executeRefundWithProvider(params: {
  refundId: number;
  actorProfileId: number | null;
  actorEmail: string;
}) {
  // Phase 1: Atomically lock and transition refund_approved -> refund_processing
  const prepared = await db.transaction(async (tx) => {
    const [refundRow] = await tx.select().from(refunds).where(eq(refunds.id, params.refundId)).for('update');
    if (!refundRow) throw new Error('Refund request not found.');

    if (refundRow.status === 'refund_succeeded') {
      return { alreadySucceeded: true as const, refund: refundRow };
    }
    if (refundRow.status === 'refund_processing') {
      throw new Error('Refund is already processing with the payment provider. Verify status instead of retrying.');
    }
    if (!canTransitionRefundStatus(refundRow.status as RefundStatus, 'refund_processing')) {
      throw new Error(`Refund must be approved before execution (current status: ${refundRow.status}).`);
    }

    const [order] = await tx.select().from(orders).where(eq(orders.id, refundRow.orderId)).for('update');
    const [payment] = await tx.select().from(payments).where(eq(payments.id, refundRow.paymentId)).for('update');
    if (!order || !payment) throw new Error('Order or payment record missing.');

    if (payment.status !== 'paid' && payment.status !== 'partially_refunded') {
      throw new Error(`Cannot execute refund on payment with status "${payment.status}".`);
    }

    const amountToRefund = Number(refundRow.approvedAmountCurrency ?? refundRow.requestedAmountCurrency);
    const siblingSucceeded = (
      await tx.select().from(refunds).where(and(eq(refunds.paymentId, payment.id), eq(refunds.status, 'refund_succeeded')))
    ).reduce((s, r) => s + Number(r.refundedAmountCurrency), 0);

    const accounting = computeRefundAccounting({
      originalPaidAmount: Number(payment.amountCurrency),
      succeededRefundsTotal: siblingSucceeded,
      pendingRefundsTotal: 0,
      currency: payment.currency,
    });

    if (
      toCurrencyMinorUnits(amountToRefund, payment.currency) >
      toCurrencyMinorUnits(accounting.refundableRemaining, payment.currency)
    ) {
      throw new Error('Refund amount exceeds remaining refundable balance.');
    }

    const now = new Date();
    const [lockedRefund] = await tx
      .update(refunds)
      .set({
        status: 'refund_processing',
        executedByProfileId: params.actorProfileId,
        executedByEmail: params.actorEmail,
        executedAt: now,
        updatedAt: now,
      })
      .where(eq(refunds.id, refundRow.id))
      .returning();

    return {
      alreadySucceeded: false as const,
      refund: lockedRefund,
      order,
      payment,
      amountToRefund,
    };
  });

  if (prepared.alreadySucceeded) {
    return { refund: prepared.refund, idempotent: true };
  }

  // Phase 2: Execute external provider Refund API outside DB lock
  const result = await executeProviderRefund(prepared.payment.provider as PaymentProviderCode, {
    refundNumber: prepared.refund.refundNumber,
    orderNumber: prepared.order.orderNumber,
    originalTransactionRef: prepared.payment.transactionReference || prepared.payment.providerSessionId,
    providerSessionId: prepared.payment.providerSessionId,
    amountCurrency: prepared.amountToRefund,
    currency: prepared.payment.currency,
    reason: prepared.refund.reason,
    idempotencyKey: prepared.refund.idempotencyKey,
  });

  // Phase 3: Persist confirmed gateway outcome
  const finalResult = await db.transaction(async (tx) => {
    const [currentRefund] = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.id, prepared.refund.id))
      .for('update');
    if (!currentRefund) throw new Error('Refund disappeared during processing.');

    // If a webhook already confirmed success while API call was in flight, avoid overwriting!
    if (currentRefund.status === 'refund_succeeded') {
      return { refund: currentRefund, paymentStatus: 'refunded' };
    }

    if (result.outcome === 'succeeded') {
      const confirmed = await confirmSucceededRefundInTx(tx, {
        refundRow: currentRefund,
        externalRefundRef: result.externalRefundRef,
        providerStatus: result.providerStatus,
        gatewayFeeCurrency: result.gatewayFeeCurrency,
        actorProfileId: params.actorProfileId,
      });
      return { refund: confirmed.refund, paymentStatus: confirmed.nextPaymentStatus };
    }

    const nextStatus: RefundStatus =
      result.outcome === 'rejected'
        ? 'refund_rejected'
        : result.outcome === 'failed'
        ? 'refund_failed'
        : 'refund_processing';

    const [updated] = await tx
      .update(refunds)
      .set({
        status: nextStatus,
        externalRefundRef: result.externalRefundRef || currentRefund.externalRefundRef,
        providerStatus: result.providerStatus,
        failureReason: result.failureReason || '',
        reconciliationStatus: nextStatus === 'refund_processing' ? 'under_review' : 'matched',
        updatedAt: new Date(),
      })
      .where(eq(refunds.id, currentRefund.id))
      .returning();

    return { refund: updated, paymentStatus: prepared.payment.status };
  });

  return { ...finalResult, idempotent: false };
}

export async function runReconciliationWithProviders(params: {
  providerFilter?: PaymentProviderCode | 'all';
  triggeredByEmail: string;
}) {
  const targetPayments = await db
    .select({
      payment: payments,
      orderNumber: orders.orderNumber,
    })
    .from(payments)
    .innerJoin(orders, eq(payments.orderId, orders.id))
    .where(ne(payments.method, 'cod'))
    .orderBy(desc(payments.createdAt))
    .limit(50);

  const filtered =
    params.providerFilter && params.providerFilter !== 'all'
      ? targetPayments.filter((r) => r.payment.provider === params.providerFilter)
      : targetPayments;

  let checkedCount = 0;
  let matchedCount = 0;
  let mismatchCount = 0;
  let underReviewCount = 0;
  const details: Array<Record<string, unknown>> = [];

  for (const row of filtered) {
    const p = row.payment;
    checkedCount += 1;

    const providerResult = await verifyPaymentWithProvider(p.provider as PaymentProviderCode, {
      orderNumber: row.orderNumber,
      providerSessionId: p.providerSessionId,
      transactionReference: p.transactionReference,
      expectedAmountCurrency: Number(p.amountCurrency),
      currency: p.currency,
    });

    const evaluation = evaluatePaymentReconciliation({
      localPaymentStatus: p.status,
      localAmountCurrency: Number(p.amountCurrency),
      localCurrency: p.currency,
      providerReachable: providerResult.reachable,
      providerReportedStatus: providerResult.status,
      providerAmountCurrency: providerResult.amountCurrency,
      providerCurrency: providerResult.currency,
    });

    if (evaluation.reconciliationStatus === 'matched') matchedCount += 1;
    else if (evaluation.reconciliationStatus === 'mismatch') mismatchCount += 1;
    else underReviewCount += 1;

    await db
      .update(payments)
      .set({
        reconciliationStatus: evaluation.reconciliationStatus,
        lastVerifiedAt: new Date(),
        ...(providerResult.reachable && providerResult.providerStatus
          ? { providerStatus: providerResult.providerStatus }
          : {}),
      })
      .where(eq(payments.id, p.id));

    details.push({
      orderNumber: row.orderNumber,
      paymentId: p.id,
      provider: p.provider,
      localStatus: p.status,
      providerStatus: providerResult.providerStatus,
      reconciliationStatus: evaluation.reconciliationStatus,
      reason: evaluation.reason ?? null,
    });
  }

  // Also check any refund_processing rows
  const processingRefunds = await db
    .select({
      refund: refunds,
      orderNumber: orders.orderNumber,
    })
    .from(refunds)
    .innerJoin(orders, eq(refunds.orderId, orders.id))
    .where(eq(refunds.status, 'refund_processing'));

  for (const item of processingRefunds) {
    const check = await verifyRefundWithProvider(item.refund.provider as PaymentProviderCode, {
      refundNumber: item.refund.refundNumber,
      orderNumber: item.orderNumber,
      externalRefundRef: item.refund.externalRefundRef,
      originalTransactionRef: item.refund.originalTransactionRef,
      currency: item.refund.currency,
    });
    if (check.reachable && check.status === 'refund_succeeded') {
      await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(refunds).where(eq(refunds.id, item.refund.id)).for('update');
        if (locked && locked.status === 'refund_processing') {
          await confirmSucceededRefundInTx(tx, {
            refundRow: locked,
            externalRefundRef: check.externalRefundRef,
            providerStatus: check.providerStatus,
            gatewayFeeCurrency: check.gatewayFeeCurrency,
          });
        }
      });
    } else if (!check.reachable) {
      await db
        .update(refunds)
        .set({ reconciliationStatus: 'under_review', updatedAt: new Date() })
        .where(eq(refunds.id, item.refund.id));
    }
  }

  const [run] = await db
    .insert(reconciliationRuns)
    .values({
      provider: params.providerFilter || 'all',
      checkedCount,
      matchedCount,
      mismatchCount,
      underReviewCount,
      detailsJson: details,
      triggeredByEmail: params.triggeredByEmail,
    })
    .returning();

  return run;
}

export async function getAccountingPaymentsAndRefundsLedger() {
  const [txRows, refundRows, evtRows, reconRows] = await Promise.all([
    db
      .select({
        payment: payments,
        orderNumber: orders.orderNumber,
        orderStatus: orders.orderStatus,
        orderPaymentStatus: orders.paymentStatus,
        customerEmail: orders.guestEmail,
        customerName: orders.customerName,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .orderBy(desc(payments.createdAt))
      .limit(100),
    db
      .select({
        refund: refunds,
        orderNumber: orders.orderNumber,
        customerEmail: orders.guestEmail,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.orderId, orders.id))
      .orderBy(desc(refunds.createdAt))
      .limit(100),
    db.select().from(paymentEvents).orderBy(desc(paymentEvents.processedAt)).limit(60),
    db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.createdAt)).limit(20),
  ]);

  const refundsByPayment = new Map<number, Array<typeof refunds.$inferSelect>>();
  for (const row of refundRows) {
    const list = refundsByPayment.get(row.refund.paymentId) ?? [];
    list.push(row.refund);
    refundsByPayment.set(row.refund.paymentId, list);
  }

  const ledger = txRows.map(({ payment, orderNumber, orderStatus, orderPaymentStatus, customerEmail, customerName }) => {
    const pRefunds = refundsByPayment.get(payment.id) ?? [];
    const succeededTotal = pRefunds
      .filter((r) => r.status === 'refund_succeeded')
      .reduce((s, r) => s + Number(r.refundedAmountCurrency), 0);
    const pendingTotal = pRefunds
      .filter((r) => ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus))
      .reduce((s, r) => s + Number(r.approvedAmountCurrency ?? r.requestedAmountCurrency), 0);

    const accounting = computeRefundAccounting({
      originalPaidAmount: Number(payment.amountCurrency),
      succeededRefundsTotal: succeededTotal,
      pendingRefundsTotal: pendingTotal,
      currency: payment.currency,
    });

    return {
      ...payment,
      orderNumber,
      orderStatus,
      orderPaymentStatus,
      customerEmail,
      customerName,
      originalAmount: accounting.originalPaidAmount,
      refundedAmount: accounting.succeededRefundedAmount,
      pendingRefundAmount: accounting.pendingRefundAmount,
      remainingRefundable: accounting.refundableRemaining,
      availableAfterPending: accounting.availableAfterPending,
      refundCount: pRefunds.length,
    };
  });

  return {
    ledger,
    refunds: refundRows.map((r) => ({
      ...r.refund,
      orderNumber: r.orderNumber,
      customerEmail: r.customerEmail,
    })),
    webhookEvents: evtRows,
    reconciliationRuns: reconRows,
  };
}

export async function recordPaymentAudit(params: {
  actorProfileId: number | null;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}) {
  await db.insert(auditLogs).values({
    actorProfileId: params.actorProfileId,
    actorEmail: params.actorEmail,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    metadataJson: params.metadata ?? null,
    ipAddress: params.ipAddress ?? '',
  });
}
