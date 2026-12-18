import crypto from 'node:crypto';
import { and, desc, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  couponRedemptions,
  coupons,
  inventory,
  inventoryMovements,
  loyaltyAccounts,
  loyaltyTransactions,
  orderItems,
  orders,
  paymentEvents,
  payments,
  productVariants,
  products,
  refunds,
  reviews,
  shipmentEvents,
  shipments,
  shippingZones,
} from './schema.ts';
import { ensureSeedData } from './seed.ts';
import {
  aggregateRequestedItems,
  calculateOrderPricing,
  validateStockLines,
  type CouponInput,
  type PricedLineInput,
} from '../lib/pricing.ts';
import { GCC_CURRENCIES, type GccCurrencyCode } from '../lib/currency.ts';
import {
  createPaymentSession,
  verifyPaymentWithProvider,
  type PaymentProviderCode,
} from '../lib/payments/adapter.ts';
import {
  ACTIVE_PENDING_REFUND_STATUSES,
  computeRefundAccounting,
  evaluatePaymentReconciliation,
  getCurrencyDecimals,
} from '../lib/payments/refundLogic.ts';
import type { RefundStatus } from '../lib/payments/types.ts';
import { signOrderAccessToken, verifyOrderAccessToken } from '../lib/security.ts';

export interface CheckoutItemRequest {
  variantId: number;
  quantity: number;
}

export interface CreateOrderInput {
  profileId: number | null;
  guestEmail: string;
  customerName: string;
  customerPhone: string;
  countryCode: string;
  city: string;
  shippingAddress: string;
  postalCode?: string;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  currency: GccCurrencyCode;
  shippingMethod: 'standard' | 'express';
  paymentMethod: 'online' | 'cod';
  paymentProvider: PaymentProviderCode;
  couponCode?: string | null;
  notes?: string;
  items: CheckoutItemRequest[];
  returnUrl: string;
  appBaseUrl?: string;
  idempotencyKey?: string;
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function computeLoyaltyTier(lifetimePoints: number): string {
  if (lifetimePoints >= 1500) return 'Royal Oud';
  if (lifetimePoints >= 500) return 'Saffron';
  return 'Amber';
}

export async function awardLoyaltyForPaidOrder(
  tx: DbTransaction,
  order: { id: number; orderNumber: string; profileId: number | null; totalSar: string | number },
): Promise<void> {
  if (!order.profileId) return;

  const [acct] = await tx
    .select()
    .from(loyaltyAccounts)
    .where(eq(loyaltyAccounts.profileId, order.profileId))
    .for('update');
  if (!acct) return;

  const existingTx = await tx
    .select()
    .from(loyaltyTransactions)
    .where(and(eq(loyaltyTransactions.accountId, acct.id), eq(loyaltyTransactions.orderId, order.id)));

  const alreadyAwarded = existingTx.some((t) => t.pointsDelta > 0);
  if (alreadyAwarded) return;

  const pointsEarned = Math.max(1, Math.floor(Number(order.totalSar) / 10));
  const nextBalance = acct.pointsBalance + pointsEarned;
  const nextLifetime = acct.lifetimePoints + pointsEarned;

  await tx
    .update(loyaltyAccounts)
    .set({
      pointsBalance: nextBalance,
      lifetimePoints: nextLifetime,
      tier: computeLoyaltyTier(nextLifetime),
      updatedAt: new Date(),
    })
    .where(eq(loyaltyAccounts.id, acct.id));

  await tx.insert(loyaltyTransactions).values({
    accountId: acct.id,
    orderId: order.id,
    pointsDelta: pointsEarned,
    reason: `Order ${order.orderNumber} paid reward`,
  });
}

export async function reverseOrderEffectsOnCancelOrRefund(
  tx: DbTransaction,
  params: {
    existingOrder: { id: number; orderNumber: string; profileId: number | null; orderStatus: string };
    actorProfileId: number | null;
    reason: string;
    referenceType: 'order_cancel' | 'order_refund';
  },
): Promise<void> {
  const { existingOrder, actorProfileId, reason, referenceType } = params;

  // 1. Idempotently restore inventory once per order
  const existingRestore = await tx
    .select()
    .from(inventoryMovements)
    .where(
      and(
        eq(inventoryMovements.referenceId, existingOrder.orderNumber),
        inArray(inventoryMovements.referenceType, ['order_cancel', 'order_refund']),
      ),
    )
    .limit(1);

  if (existingRestore.length === 0) {
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, existingOrder.id));
    for (const item of items) {
      await tx
        .update(inventory)
        .set({ quantityOnHand: sql`${inventory.quantityOnHand} + ${item.quantity}`, updatedAt: new Date() })
        .where(eq(inventory.variantId, item.variantId));

      await tx.insert(inventoryMovements).values({
        variantId: item.variantId,
        delta: item.quantity,
        reason,
        referenceType,
        referenceId: existingOrder.orderNumber,
        actorProfileId,
      });
    }
  }

  // 2. Idempotently decrement coupon usedCount & remove redemption row
  const redemptions = await tx
    .select()
    .from(couponRedemptions)
    .where(eq(couponRedemptions.orderId, existingOrder.id));

  for (const redemption of redemptions) {
    await tx
      .update(coupons)
      .set({ usedCount: sql`GREATEST(0, ${coupons.usedCount} - 1)` })
      .where(eq(coupons.id, redemption.couponId));
    await tx.delete(couponRedemptions).where(eq(couponRedemptions.id, redemption.id));
  }

  // 3. Idempotently claw back awarded loyalty points
  if (existingOrder.profileId) {
    const [acct] = await tx
      .select()
      .from(loyaltyAccounts)
      .where(eq(loyaltyAccounts.profileId, existingOrder.profileId))
      .for('update');

    if (acct) {
      const orderTxs = await tx
        .select()
        .from(loyaltyTransactions)
        .where(and(eq(loyaltyTransactions.accountId, acct.id), eq(loyaltyTransactions.orderId, existingOrder.id)));

      const netPointsForOrder = orderTxs.reduce((s, t) => s + t.pointsDelta, 0);
      if (netPointsForOrder > 0) {
        const nextBalance = Math.max(0, acct.pointsBalance - netPointsForOrder);
        const nextLifetime = Math.max(0, acct.lifetimePoints - netPointsForOrder);
        await tx
          .update(loyaltyAccounts)
          .set({
            pointsBalance: nextBalance,
            lifetimePoints: nextLifetime,
            tier: computeLoyaltyTier(nextLifetime),
            updatedAt: new Date(),
          })
          .where(eq(loyaltyAccounts.id, acct.id));

        await tx.insert(loyaltyTransactions).values({
          accountId: acct.id,
          orderId: existingOrder.id,
          pointsDelta: -netPointsForOrder,
          reason,
        });
      }
    }
  }
}

export async function priceCartServerSide(params: {
  items: CheckoutItemRequest[];
  countryCode: string;
  shippingMethod: 'standard' | 'express';
  paymentMethod: 'online' | 'cod';
  currency: GccCurrencyCode;
  couponCode?: string | null;
}) {
  await ensureSeedData();

  const [zone] = await db
    .select()
    .from(shippingZones)
    .where(and(eq(shippingZones.countryCode, params.countryCode), eq(shippingZones.isActive, true)));

  if (!zone) {
    throw new Error('Selected GCC shipping country is not supported.');
  }

  const normalizedItems = aggregateRequestedItems(params.items);
  const variantIds = normalizedItems.map((i) => i.variantId);
  if (variantIds.length === 0) {
    throw new Error('Your shopping bag is empty.');
  }

  const rows = await db
    .select({
      variantId: productVariants.id,
      productId: productVariants.productId,
      sku: productVariants.sku,
      volumeMl: productVariants.volumeMl,
      priceSar: productVariants.priceSar,
      salePriceSar: productVariants.salePriceSar,
      isActive: productVariants.isActive,
      isPublished: products.isPublished,
      nameAr: products.nameAr,
      nameEn: products.nameEn,
      quantityOnHand: inventory.quantityOnHand,
      reservedQuantity: inventory.reservedQuantity,
    })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(inventory, eq(inventory.variantId, productVariants.id))
    .where(inArray(productVariants.id, variantIds));

  const rowMap = new Map(rows.map((r) => [r.variantId, r]));

  const pricedLines: PricedLineInput[] = normalizedItems.map((reqItem) => {
    const dbRow = rowMap.get(reqItem.variantId);
    if (!dbRow || !dbRow.isActive || !dbRow.isPublished) {
      throw new Error(`Product variant ${reqItem.variantId} is unavailable.`);
    }
    const availableStock = Math.max(0, dbRow.quantityOnHand - dbRow.reservedQuantity);
    return {
      productId: dbRow.productId,
      variantId: dbRow.variantId,
      unitPriceSar: Number(dbRow.priceSar),
      salePriceSar: dbRow.salePriceSar !== null ? Number(dbRow.salePriceSar) : null,
      quantity: reqItem.quantity,
      availableStock,
    };
  });

  const stockCheck = validateStockLines(pricedLines);
  if (!stockCheck.ok) {
    throw new Error(stockCheck.error || 'Insufficient inventory');
  }

  let couponInput: CouponInput | null = null;
  let couponDbId: number | null = null;
  if (params.couponCode && params.couponCode.trim()) {
    const normalized = params.couponCode.trim().toUpperCase();
    const [c] = await db.select().from(coupons).where(eq(coupons.code, normalized));
    if (c) {
      couponDbId = c.id;
      couponInput = {
        code: c.code,
        discountType: c.discountType as 'percentage' | 'fixed',
        discountValue: Number(c.discountValue),
        minOrderSar: Number(c.minOrderSar),
        maxUses: c.maxUses,
        usedCount: c.usedCount,
        productId: c.productId,
        startsAt: c.startsAt,
        expiresAt: c.expiresAt,
        isActive: c.isActive,
      };
    } else {
      throw new Error('Coupon code was not found.');
    }
  }

  const pricing = calculateOrderPricing({
    lines: pricedLines,
    zone: {
      countryCode: zone.countryCode,
      standardFeeSar: Number(zone.standardFeeSar),
      expressFeeSar: Number(zone.expressFeeSar),
      freeShippingThresholdSar: Number(zone.freeShippingThresholdSar),
      vatRatePercent: Number(zone.vatRatePercent),
      codAvailable: zone.codAvailable,
      codFeeSar: Number(zone.codFeeSar),
    },
    shippingMethod: params.shippingMethod,
    paymentMethod: params.paymentMethod,
    currency: params.currency,
    coupon: couponInput,
  });

  if (pricing.couponError) {
    throw new Error(pricing.couponError);
  }

  return {
    pricing,
    zone,
    rowMap,
    couponDbId,
  };
}

export async function createTransactionalOrder(input: CreateOrderInput) {
  await ensureSeedData();

  const normalizedIdempotencyKey = input.idempotencyKey?.trim() || `ord_idem_${crypto.randomBytes(8).toString('hex')}`;
  if (input.idempotencyKey?.trim()) {
    const [existingPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.idempotencyKey, normalizedIdempotencyKey));
    if (existingPayment) {
      const [existingOrder] = await db.select().from(orders).where(eq(orders.id, existingPayment.orderId));
      const [existingShip] = await db.select().from(shipments).where(eq(shipments.orderId, existingPayment.orderId));
      if (existingOrder) {
        const orderAccessToken = signOrderAccessToken(existingOrder.orderNumber, existingOrder.guestEmail);
        const raw = (existingPayment.rawSummary ?? {}) as Record<string, unknown>;
        return {
          order: existingOrder,
          pricing: null,
          orderAccessToken,
          paymentSession: {
            provider: existingPayment.provider as PaymentProviderCode,
            configured: Boolean(raw['configured'] ?? true),
            sessionId: existingPayment.providerSessionId,
            transactionReference: existingPayment.transactionReference,
            checkoutUrl: typeof raw['checkoutUrl'] === 'string' ? raw['checkoutUrl'] : null,
            hostedForm: (raw['hostedForm'] as any) ?? null,
            status: existingPayment.status as any,
            messageEn: String(raw['message'] ?? 'Existing checkout session returned idempotently.'),
            messageAr: String(raw['messageAr'] ?? 'تم استرجاع جلسة الطلب السابقة بأمان دون تكرار.'),
          },
          shipment: existingShip ?? null,
        };
      }
    }
  }

  const normalizedItems = aggregateRequestedItems(input.items);
  if (normalizedItems.length === 0) {
    throw new Error('Your shopping bag is empty.');
  }

  const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const currencyDecimals = GCC_CURRENCIES[input.currency].decimals;

  const txResult = await db.transaction(async (tx) => {
    const [zone] = await tx
      .select()
      .from(shippingZones)
      .where(and(eq(shippingZones.countryCode, input.countryCode), eq(shippingZones.isActive, true)));

    if (!zone) {
      throw new Error('Unsupported GCC shipping destination.');
    }
    if (input.paymentMethod === 'cod' && !zone.codAvailable) {
      throw new Error('Cash on Delivery is unavailable for this destination.');
    }

    const variantIds = normalizedItems.map((i) => i.variantId);
    const dbVariants = await tx
      .select({
        variantId: productVariants.id,
        productId: productVariants.productId,
        sku: productVariants.sku,
        volumeMl: productVariants.volumeMl,
        priceSar: productVariants.priceSar,
        salePriceSar: productVariants.salePriceSar,
        isActive: productVariants.isActive,
        isPublished: products.isPublished,
        nameAr: products.nameAr,
        nameEn: products.nameEn,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(inArray(productVariants.id, variantIds));

    // Lock inventory rows for update to prevent overselling under concurrency
    const invRows = await tx
      .select()
      .from(inventory)
      .where(inArray(inventory.variantId, variantIds))
      .for('update');

    const variantMap = new Map(dbVariants.map((v) => [v.variantId, v]));
    const invMap = new Map(invRows.map((i) => [i.variantId, i]));

    const pricedLines: PricedLineInput[] = normalizedItems.map((reqItem) => {
      const v = variantMap.get(reqItem.variantId);
      const inv = invMap.get(reqItem.variantId);
      if (!v || !v.isActive || !v.isPublished || !inv) {
        throw new Error(`Item ${reqItem.variantId} is no longer available.`);
      }
      const availableStock = Math.max(0, inv.quantityOnHand - inv.reservedQuantity);
      return {
        productId: v.productId,
        variantId: v.variantId,
        unitPriceSar: Number(v.priceSar),
        salePriceSar: v.salePriceSar !== null ? Number(v.salePriceSar) : null,
        quantity: reqItem.quantity,
        availableStock,
      };
    });

    const stockValidation = validateStockLines(pricedLines);
    if (!stockValidation.ok) {
      throw new Error(stockValidation.error || 'Insufficient inventory');
    }

    let couponInput: CouponInput | null = null;
    let couponId: number | null = null;
    if (input.couponCode && input.couponCode.trim()) {
      const normalized = input.couponCode.trim().toUpperCase();
      const [c] = await tx.select().from(coupons).where(eq(coupons.code, normalized)).for('update');
      if (!c) {
        throw new Error('Coupon code is invalid.');
      }
      couponId = c.id;
      couponInput = {
        code: c.code,
        discountType: c.discountType as 'percentage' | 'fixed',
        discountValue: Number(c.discountValue),
        minOrderSar: Number(c.minOrderSar),
        maxUses: c.maxUses,
        usedCount: c.usedCount,
        productId: c.productId,
        startsAt: c.startsAt,
        expiresAt: c.expiresAt,
        isActive: c.isActive,
      };
    }

    const pricing = calculateOrderPricing({
      lines: pricedLines,
      zone: {
        countryCode: zone.countryCode,
        standardFeeSar: Number(zone.standardFeeSar),
        expressFeeSar: Number(zone.expressFeeSar),
        freeShippingThresholdSar: Number(zone.freeShippingThresholdSar),
        vatRatePercent: Number(zone.vatRatePercent),
        codAvailable: zone.codAvailable,
        codFeeSar: Number(zone.codFeeSar),
      },
      shippingMethod: input.shippingMethod,
      paymentMethod: input.paymentMethod,
      currency: input.currency,
      coupon: couponInput,
    });

    if (pricing.couponError) {
      throw new Error(pricing.couponError);
    }

    const initialPaymentStatus =
      input.paymentMethod === 'cod' ? 'cod_pending_confirmation' : 'pending';
    const initialOrderStatus = 'pending';

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        orderNumber,
        profileId: input.profileId,
        guestEmail: input.guestEmail.toLowerCase(),
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        countryCode: input.countryCode,
        city: input.city,
        shippingAddress: input.shippingAddress,
        postalCode: input.postalCode ?? '',
        deliveryLat:
          typeof input.deliveryLat === 'number' && Number.isFinite(input.deliveryLat)
            ? input.deliveryLat.toFixed(7)
            : null,
        deliveryLng:
          typeof input.deliveryLng === 'number' && Number.isFinite(input.deliveryLng)
            ? input.deliveryLng.toFixed(7)
            : null,
        currency: input.currency,
        exchangeRate: pricing.exchangeRate.toFixed(6),
        subtotalSar: pricing.subtotalSar.toFixed(2),
        discountSar: pricing.discountSar.toFixed(2),
        shippingSar: pricing.shippingSar.toFixed(2),
        taxSar: pricing.taxSar.toFixed(2),
        totalSar: pricing.totalSar.toFixed(2),
        totalCurrency: pricing.totalCurrency.toFixed(currencyDecimals),
        couponCode: pricing.appliedCouponCode,
        paymentMethod: input.paymentMethod,
        paymentProvider: input.paymentMethod === 'cod' ? 'cod' : input.paymentProvider,
        paymentStatus: initialPaymentStatus,
        orderStatus: initialOrderStatus,
        shippingMethodCode: input.shippingMethod,
        notes: input.notes ?? '',
      })
      .returning();

    for (const reqItem of normalizedItems) {
      const v = variantMap.get(reqItem.variantId)!;
      const unitSar = v.salePriceSar !== null ? Number(v.salePriceSar) : Number(v.priceSar);
      const lineTotalSar = Math.round((unitSar * reqItem.quantity + Number.EPSILON) * 100) / 100;

      await tx.insert(orderItems).values({
        orderId: createdOrder.id,
        productId: v.productId,
        variantId: v.variantId,
        sku: v.sku,
        productNameAr: v.nameAr,
        productNameEn: v.nameEn,
        volumeMl: v.volumeMl,
        quantity: reqItem.quantity,
        unitPriceSar: unitSar.toFixed(2),
        lineTotalSar: lineTotalSar.toFixed(2),
      });

      await tx
        .update(inventory)
        .set({
          quantityOnHand: sql`${inventory.quantityOnHand} - ${reqItem.quantity}`,
          updatedAt: new Date(),
        })
        .where(eq(inventory.variantId, v.variantId));

      await tx.insert(inventoryMovements).values({
        variantId: v.variantId,
        delta: -reqItem.quantity,
        reason: `Order ${orderNumber} placed`,
        referenceType: 'order',
        referenceId: orderNumber,
        actorProfileId: input.profileId,
      });
    }

    if (couponId && pricing.appliedCouponCode) {
      await tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.id, couponId));

      await tx.insert(couponRedemptions).values({
        couponId,
        orderId: createdOrder.id,
        profileId: input.profileId,
        discountSar: pricing.discountSar.toFixed(2),
      });
    }

    const [createdPayment] = await tx
      .insert(payments)
      .values({
        orderId: createdOrder.id,
        provider: input.paymentMethod === 'cod' ? 'cod' : input.paymentProvider,
        providerSessionId: input.paymentMethod === 'cod' ? `cod_${orderNumber}` : '',
        idempotencyKey: normalizedIdempotencyKey,
        amountCurrency: pricing.totalCurrency.toFixed(currencyDecimals),
        currency: input.currency,
        status: initialPaymentStatus,
        method: input.paymentMethod,
        rawSummary: {},
      })
      .returning();

    const carrierNames: Record<string, string> = {
      aramex: 'Aramex GCC',
      smsa: 'SMSA Express',
      dhl: 'DHL Express',
    };
    const [createdShipment] = await tx
      .insert(shipments)
      .values({
        orderId: createdOrder.id,
        carrierCode: zone.carrierCode,
        carrierName: carrierNames[zone.carrierCode] || 'GCC Courier',
        trackingNumber: '',
        status: 'preparing',
        estimatedDays:
          input.shippingMethod === 'express' ? zone.estimatedExpressDays : zone.estimatedStandardDays,
      })
      .returning();

    await tx.insert(shipmentEvents).values({
      shipmentId: createdShipment.id,
      status: 'preparing',
      location: `${input.city}, ${input.countryCode}`,
      descriptionAr: 'تم استلام الطلب وجاري تجهيزه في المستودع المبرد.',
      descriptionEn: 'Order received and queued for climate-controlled fulfillment.',
    });

    return {
      order: createdOrder,
      paymentId: createdPayment.id,
      pricing,
      shipment: createdShipment,
    };
  });

  const orderAccessToken = signOrderAccessToken(orderNumber, input.guestEmail);
  const appBaseUrl = input.appBaseUrl || new URL(input.returnUrl).origin;
  const activeProvider = input.paymentMethod === 'cod' ? 'cod' : input.paymentProvider;

  // Initialize external payment session outside DB lock so HTTP calls never block transactions
  const paymentSession = await createPaymentSession(activeProvider, {
    orderNumber,
    amountCurrency: txResult.pricing.totalCurrency,
    currency: input.currency,
    customerName: input.customerName,
    customerEmail: input.guestEmail,
    customerPhone: input.customerPhone,
    countryCode: input.countryCode,
    returnUrl: input.returnUrl,
    webhookUrl: `${appBaseUrl}/api/payments/webhook/${activeProvider}`,
    idempotencyKey: normalizedIdempotencyKey,
    orderAccessToken,
    appBaseUrl,
  });

  await db
    .update(payments)
    .set({
      providerSessionId: paymentSession.sessionId,
      transactionReference: paymentSession.transactionReference || '',
      failureReason: paymentSession.status === 'gateway_error' ? paymentSession.messageEn : '',
      rawSummary: {
        configured: paymentSession.configured,
        checkoutUrl: paymentSession.checkoutUrl,
        hostedForm: paymentSession.hostedForm ?? null,
        message: paymentSession.messageEn,
        messageAr: paymentSession.messageAr,
      },
      updatedAt: new Date(),
    })
    .where(eq(payments.id, txResult.paymentId));

  return {
    order: txResult.order,
    pricing: txResult.pricing,
    orderAccessToken,
    paymentSession,
    shipment: txResult.shipment,
  };
}

export async function processPaymentWebhook(params: {
  provider: PaymentProviderCode;
  externalEventId: string;
  eventType:
    | 'payment.succeeded'
    | 'payment.failed'
    | 'payment.refunded'
    | 'refund.succeeded'
    | 'refund.failed'
    | 'refund.rejected';
  orderNumber: string;
  paidAmountCurrency?: number;
  currency?: string;
  transactionReference?: string;
  externalRefundRef?: string;
  refundNumber?: string;
  gatewayFeeCurrency?: number;
  paymentMethodDetail?: string;
  providerStatus?: string;
  failureReason?: string;
  signatureVerified: boolean;
  payloadSummary: Record<string, unknown>;
}) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.externalEventId, params.externalEventId));

    if (existing) {
      return { idempotentDuplicate: true, event: existing };
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, params.orderNumber))
      .for('update');

    if (!order) {
      throw new Error('Order not found for webhook event.');
    }

    const [payment] = await tx.select().from(payments).where(eq(payments.orderId, order.id)).for('update');

    const [recordedEvent] = await tx
      .insert(paymentEvents)
      .values({
        paymentId: payment?.id ?? null,
        provider: params.provider,
        externalEventId: params.externalEventId,
        eventType: params.eventType,
        signatureVerified: params.signatureVerified,
        payloadSummary: params.payloadSummary,
      })
      .returning();

    if (!params.signatureVerified) {
      return { idempotentDuplicate: false, event: recordedEvent };
    }

    const now = new Date();
    const decimals = getCurrencyDecimals(order.currency);

    if (params.eventType === 'payment.succeeded') {
      if (params.currency && params.currency.toUpperCase() !== order.currency.toUpperCase()) {
        if (payment) {
          await tx
            .update(payments)
            .set({
              reconciliationStatus: 'mismatch',
              failureReason: `Webhook currency mismatch (${params.currency} vs ${order.currency})`,
              updatedAt: now,
            })
            .where(eq(payments.id, payment.id));
        }
        throw new Error('Webhook currency mismatch detected.');
      }

      if (
        params.paidAmountCurrency !== undefined &&
        Math.abs(params.paidAmountCurrency - Number(order.totalCurrency)) > 0.01
      ) {
        if (payment) {
          await tx
            .update(payments)
            .set({
              reconciliationStatus: 'mismatch',
              failureReason: `Webhook amount mismatch (${params.paidAmountCurrency} vs ${order.totalCurrency})`,
              updatedAt: now,
            })
            .where(eq(payments.id, payment.id));
        }
        throw new Error('Webhook amount mismatch detected.');
      }

      await tx
        .update(orders)
        .set({
          paymentStatus: 'paid',
          orderStatus: order.orderStatus === 'pending' ? 'confirmed' : order.orderStatus,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));

      if (payment) {
        await tx
          .update(payments)
          .set({
            status: 'paid',
            transactionReference: params.transactionReference || payment.transactionReference || payment.providerSessionId,
            providerStatus: params.providerStatus || payment.providerStatus || 'CONFIRMED',
            paymentMethodDetail: params.paymentMethodDetail || payment.paymentMethodDetail,
            ...(params.gatewayFeeCurrency !== undefined
              ? { gatewayFeeCurrency: params.gatewayFeeCurrency.toFixed(decimals) }
              : {}),
            reconciliationStatus: 'matched',
            lastVerifiedAt: now,
            confirmedAt: payment.confirmedAt ?? now,
            failureReason: '',
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id));
      }

      await awardLoyaltyForPaidOrder(tx, order);
    } else if (params.eventType === 'payment.failed') {
      if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'partially_refunded' && order.paymentStatus !== 'refunded') {
        await tx
          .update(orders)
          .set({ paymentStatus: 'failed', orderStatus: 'cancelled', updatedAt: now })
          .where(eq(orders.id, order.id));
        if (payment) {
          await tx
            .update(payments)
            .set({
              status: 'failed',
              providerStatus: params.providerStatus || 'FAILED',
              failureReason: params.failureReason || 'Payment failed at gateway',
              lastVerifiedAt: now,
              updatedAt: now,
            })
            .where(eq(payments.id, payment.id));
        }
        await reverseOrderEffectsOnCancelOrRefund(tx, {
          existingOrder: order,
          actorProfileId: null,
          reason: `Order ${order.orderNumber} payment failed`,
          referenceType: 'order_cancel',
        });
      }
    } else if (params.eventType === 'payment.refunded' || params.eventType === 'refund.succeeded') {
      if (!payment) throw new Error('Payment record not found for refund webhook.');
      const existingRefunds = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id)).for('update');
      const matchedRefund =
        existingRefunds.find(
          (r) =>
            (params.refundNumber && r.refundNumber === params.refundNumber) ||
            (params.externalRefundRef && r.externalRefundRef === params.externalRefundRef) ||
            r.status === 'refund_processing' ||
            r.status === 'refund_approved',
        ) ?? null;

      if (matchedRefund) {
        if (matchedRefund.status !== 'refund_succeeded') {
          const { confirmSucceededRefundInTx } = await import('./refunds.ts');
          await confirmSucceededRefundInTx(tx, {
            refundRow: matchedRefund,
            externalRefundRef: params.externalRefundRef || params.transactionReference || matchedRefund.refundNumber,
            providerStatus: params.providerStatus || 'WEBHOOK_REFUND_SUCCEEDED',
            gatewayFeeCurrency: params.gatewayFeeCurrency,
          });
        }
      } else {
        // Provider-dashboard initiated refund webhook -> record reconciled entry safely
        const amountToApply = params.paidAmountCurrency ?? Number(payment.amountCurrency);
        const accounting = computeRefundAccounting({
          originalPaidAmount: Number(payment.amountCurrency),
          succeededRefundsTotal: existingRefunds
            .filter((r) => r.status === 'refund_succeeded')
            .reduce((s, r) => s + Number(r.refundedAmountCurrency), 0),
          pendingRefundsTotal: 0,
          currency: payment.currency,
        });
        const clamped = Math.min(amountToApply, accounting.refundableRemaining);
        if (clamped > 0) {
          const refNum = `REF-WH-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          const [createdWhRefund] = await tx
            .insert(refunds)
            .values({
              refundNumber: refNum,
              orderId: order.id,
              paymentId: payment.id,
              provider: params.provider,
              refundType: clamped >= Number(payment.amountCurrency) - 0.01 ? 'full' : 'partial',
              status: 'refund_processing',
              requestedAmountCurrency: clamped.toFixed(decimals),
              approvedAmountCurrency: clamped.toFixed(decimals),
              currency: payment.currency,
              reason: 'Confirmed via provider refund webhook',
              requestedByEmail: order.guestEmail,
              idempotencyKey: `wh_${params.externalEventId}`,
              originalTransactionRef: payment.transactionReference || payment.providerSessionId,
              externalRefundRef: params.externalRefundRef || params.externalEventId,
              providerStatus: params.providerStatus || 'WEBHOOK_REFUND',
            })
            .returning();

          const { confirmSucceededRefundInTx } = await import('./refunds.ts');
          await confirmSucceededRefundInTx(tx, {
            refundRow: createdWhRefund,
            externalRefundRef: params.externalRefundRef || params.externalEventId,
            providerStatus: params.providerStatus || 'WEBHOOK_REFUND_SUCCEEDED',
            gatewayFeeCurrency: params.gatewayFeeCurrency,
          });
        }
      }
    } else if (params.eventType === 'refund.failed' || params.eventType === 'refund.rejected') {
      if (payment) {
        const existingRefunds = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id)).for('update');
        const target = existingRefunds.find(
          (r) =>
            (params.refundNumber && r.refundNumber === params.refundNumber) ||
            (params.externalRefundRef && r.externalRefundRef === params.externalRefundRef) ||
            r.status === 'refund_processing',
        );
        if (target && target.status !== 'refund_succeeded') {
          await tx
            .update(refunds)
            .set({
              status: params.eventType === 'refund.rejected' ? 'refund_rejected' : 'refund_failed',
              providerStatus: params.providerStatus || target.providerStatus,
              failureReason: params.failureReason || 'Provider reported refund failure or rejection',
              updatedAt: now,
            })
            .where(eq(refunds.id, target.id));
        }
      }
    }

    return { idempotentDuplicate: false, event: recordedEvent };
  });
}

export async function verifyAndSyncOrderPayment(params: {
  orderNumber: string;
  orderAccessToken?: string;
  profileId?: number | null;
  email?: string;
}) {
  await ensureSeedData();
  const [order] = await db.select().from(orders).where(eq(orders.orderNumber, params.orderNumber.trim()));
  if (!order) return null;

  const tokenPayload = params.orderAccessToken
    ? verifyOrderAccessToken(params.orderAccessToken, order.orderNumber)
    : null;
  const profileMatches = params.profileId !== null && params.profileId !== undefined && order.profileId === params.profileId;
  const emailMatches = params.email && order.guestEmail.toLowerCase() === params.email.trim().toLowerCase();

  if (!tokenPayload && !profileMatches && !emailMatches) {
    throw new Error('FORBIDDEN:Order verification access denied.');
  }

  const [payment] = await db.select().from(payments).where(eq(payments.orderId, order.id));
  if (!payment) return { order, payment: null, refunds: [] };

  // Never trust return URL query params alone — actively verify against provider if pending & real API keys are active
  if (payment.status === 'pending' && payment.method === 'online') {
    const check = await verifyPaymentWithProvider(payment.provider as PaymentProviderCode, {
      orderNumber: order.orderNumber,
      providerSessionId: payment.providerSessionId,
      transactionReference: payment.transactionReference,
      expectedAmountCurrency: Number(payment.amountCurrency),
      currency: payment.currency,
    });

    if (check.reachable) {
      const evalResult = evaluatePaymentReconciliation({
        localPaymentStatus: payment.status,
        localAmountCurrency: Number(payment.amountCurrency),
        localCurrency: payment.currency,
        providerReachable: check.reachable,
        providerReportedStatus: check.status,
        providerAmountCurrency: check.amountCurrency,
        providerCurrency: check.currency,
      });

      const now = new Date();
      if (check.status === 'paid' && !evalResult.shouldFlagUnderReview) {
        // Amount & currency verified cleanly — safe to record confirmation!
        await db.transaction(async (tx) => {
          const [lockedOrd] = await tx.select().from(orders).where(eq(orders.id, order.id)).for('update');
          if (lockedOrd && lockedOrd.paymentStatus === 'pending') {
            await tx
              .update(orders)
              .set({
                paymentStatus: 'paid',
                orderStatus: lockedOrd.orderStatus === 'pending' ? 'confirmed' : lockedOrd.orderStatus,
                updatedAt: now,
              })
              .where(eq(orders.id, order.id));
            await tx
              .update(payments)
              .set({
                status: 'paid',
                transactionReference: check.transactionReference || payment.transactionReference,
                providerStatus: check.providerStatus,
                paymentMethodDetail: check.paymentMethodDetail || payment.paymentMethodDetail,
                reconciliationStatus: 'matched',
                lastVerifiedAt: now,
                confirmedAt: now,
                updatedAt: now,
              })
              .where(eq(payments.id, payment.id));
            await awardLoyaltyForPaidOrder(tx, lockedOrd);
          }
        });
      } else if (check.status === 'failed') {
        await db
          .update(payments)
          .set({
            status: 'failed',
            providerStatus: check.providerStatus,
            failureReason: check.failureReason || 'Gateway declined payment',
            lastVerifiedAt: now,
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id));
        await db
          .update(orders)
          .set({ paymentStatus: 'failed', updatedAt: now })
          .where(eq(orders.id, order.id));
      } else if (evalResult.shouldFlagUnderReview) {
        await db
          .update(payments)
          .set({
            reconciliationStatus: evalResult.reconciliationStatus,
            providerStatus: check.providerStatus,
            lastVerifiedAt: now,
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id));
      }
    }
  }

  const [freshOrder] = await db.select().from(orders).where(eq(orders.id, order.id));
  const [freshPayment] = await db.select().from(payments).where(eq(payments.id, payment.id));
  const orderRefunds = await db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(desc(refunds.createdAt));

  return {
    order: freshOrder,
    payment: freshPayment,
    refunds: orderRefunds,
  };
}

export async function retryPaymentSessionForOrder(params: {
  orderNumber: string;
  orderAccessToken?: string;
  profileId?: number | null;
  returnUrl: string;
  appBaseUrl: string;
}) {
  const [order] = await db.select().from(orders).where(eq(orders.orderNumber, params.orderNumber.trim()));
  if (!order) throw new Error('Order not found.');

  const tokenPayload = params.orderAccessToken
    ? verifyOrderAccessToken(params.orderAccessToken, order.orderNumber)
    : null;
  const profileMatches = params.profileId !== null && params.profileId !== undefined && order.profileId === params.profileId;
  if (!tokenPayload && !profileMatches) {
    throw new Error('FORBIDDEN:Not authorized to retry payment for this order.');
  }
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded') {
    throw new Error('Order payment has already been completed.');
  }

  const [payment] = await db.select().from(payments).where(eq(payments.orderId, order.id));
  if (!payment) throw new Error('Payment record missing.');

  const accessToken = signOrderAccessToken(order.orderNumber, order.guestEmail);
  const retryIdem = `retry_${order.orderNumber}_${Date.now()}`;
  const provider = (order.paymentProvider || payment.provider) as PaymentProviderCode;

  const session = await createPaymentSession(provider, {
    orderNumber: order.orderNumber,
    amountCurrency: Number(order.totalCurrency),
    currency: order.currency,
    customerName: order.customerName,
    customerEmail: order.guestEmail,
    customerPhone: order.customerPhone,
    countryCode: order.countryCode,
    returnUrl: params.returnUrl,
    webhookUrl: `${params.appBaseUrl}/api/payments/webhook/${provider}`,
    idempotencyKey: retryIdem,
    orderAccessToken: accessToken,
    appBaseUrl: params.appBaseUrl,
  });

  await db
    .update(payments)
    .set({
      status: session.status === 'gateway_error' ? payment.status : 'pending',
      providerSessionId: session.sessionId || payment.providerSessionId,
      rawSummary: {
        configured: session.configured,
        checkoutUrl: session.checkoutUrl,
        hostedForm: session.hostedForm ?? null,
        message: session.messageEn,
        messageAr: session.messageAr,
      },
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id));

  return { orderAccessToken: accessToken, paymentSession: session };
}

export async function getOrderDetailsForTracking(orderNumber: string, email: string) {
  await ensureSeedData();
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.orderNumber, orderNumber.trim()), eq(orders.guestEmail, email.trim().toLowerCase())));

  if (!order) return null;

  const [items, shipmentRows, paymentRows, refundRows] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)),
    db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(desc(refunds.createdAt)),
  ]);

  const shipment = shipmentRows[0] ?? null;
  const events = shipment
    ? await db
        .select()
        .from(shipmentEvents)
        .where(eq(shipmentEvents.shipmentId, shipment.id))
        .orderBy(desc(shipmentEvents.occurredAt))
    : [];

  const payment = paymentRows[0] ?? null;
  const succeededTotal = refundRows
    .filter((r) => r.status === 'refund_succeeded')
    .reduce((s, r) => s + Number(r.refundedAmountCurrency), 0);
  const pendingTotal = refundRows
    .filter((r) => ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus))
    .reduce((s, r) => s + Number(r.approvedAmountCurrency ?? r.requestedAmountCurrency), 0);

  const accounting = payment
    ? computeRefundAccounting({
        originalPaidAmount: Number(payment.amountCurrency),
        succeededRefundsTotal: succeededTotal,
        pendingRefundsTotal: pendingTotal,
        currency: payment.currency,
      })
    : null;

  const hasActivePendingRefund = refundRows.some((r) =>
    ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus),
  );

  return {
    order,
    orderAccessToken: signOrderAccessToken(order.orderNumber, order.guestEmail),
    items,
    shipment,
    events,
    payment: payment
      ? {
          provider: payment.provider,
          status: payment.status,
          transactionReference: payment.transactionReference || payment.providerSessionId,
          amountCurrency: Number(payment.amountCurrency),
          refundedAmountCurrency: Number(payment.refundedAmountCurrency),
          refundableRemaining: accounting?.refundableRemaining ?? 0,
          availableAfterPending: accounting?.availableAfterPending ?? 0,
          currency: payment.currency,
          method: payment.method,
          paymentMethodDetail: payment.paymentMethodDetail,
          canRequestRefund:
            (payment.status === 'paid' || payment.status === 'partially_refunded') &&
            !hasActivePendingRefund &&
            (accounting?.availableAfterPending ?? 0) > 0,
        }
      : null,
    refunds: refundRows.map((r) => ({
      refundNumber: r.refundNumber,
      refundType: r.refundType,
      status: r.status,
      requestedAmountCurrency: Number(r.requestedAmountCurrency),
      approvedAmountCurrency: r.approvedAmountCurrency !== null ? Number(r.approvedAmountCurrency) : null,
      refundedAmountCurrency: Number(r.refundedAmountCurrency),
      currency: r.currency,
      reason: r.reason,
      externalRefundRef: r.externalRefundRef,
      createdAt: r.createdAt,
      confirmedAt: r.confirmedAt,
    })),
  };
}

export async function createVerifiedReview(params: {
  profileId: number;
  productId: number;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
}) {
  const matchingOrders = await db
    .select({ orderId: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.profileId, params.profileId),
        eq(orderItems.productId, params.productId),
        notInArray(orders.orderStatus, ['cancelled', 'refunded']),
        ne(orders.paymentStatus, 'failed'),
        ne(orders.paymentStatus, 'refunded'),
      ),
    )
    .limit(1);

  const verifiedOrderId = matchingOrders[0]?.orderId ?? null;

  const [created] = await db
    .insert(reviews)
    .values({
      productId: params.productId,
      profileId: params.profileId,
      orderId: verifiedOrderId,
      authorName: params.authorName,
      rating: params.rating,
      title: params.title,
      comment: params.comment,
      isVerifiedPurchase: verifiedOrderId !== null,
      isApproved: true,
    })
    .returning();

  return created;
}
