import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  loyaltyAccounts,
  loyaltyTransactions,
  orderItems,
  orders,
  payments,
  profiles,
  refunds,
  reviews,
  shipmentEvents,
  shipments,
  wishlistItems,
  wishlists,
} from '../db/schema.ts';
import { createVerifiedReview } from '../db/orders.ts';
import { getCatalogProducts } from '../db/catalog.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { isAdminRoleSet } from '../lib/rbac.ts';
import { ACTIVE_PENDING_REFUND_STATUSES, computeRefundAccounting } from '../lib/payments/refundLogic.ts';
import type { RefundStatus } from '../lib/payments/types.ts';
import { signOrderAccessToken } from '../lib/security.ts';

export const accountRouter = Router();

accountRouter.use(requireAuth);

accountRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const authCtx = req.auth!;
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, authCtx.profileId));
    const [loyalty] = await db
      .select()
      .from(loyaltyAccounts)
      .where(eq(loyaltyAccounts.profileId, authCtx.profileId));

    res.json({
      profile: {
        id: profile.id,
        email: profile.email,
        fullName: profile.fullName,
        phone: profile.phone,
        preferredLanguage: profile.preferredLanguage,
        preferredCurrency: profile.preferredCurrency,
      },
      roles: authCtx.roles,
      permissions: authCtx.permissions,
      isAdmin: isAdminRoleSet(authCtx.roles),
      loyalty: loyalty ?? { pointsBalance: 0, lifetimePoints: 0, tier: 'Amber' },
    });
  } catch (err) {
    console.error('Account me error:', err);
    res.status(500).json({ error: 'Unable to load account profile.' });
  }
});

const profileUpdateSchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().max(25).optional(),
  preferredLanguage: z.enum(['ar', 'en']).optional(),
  preferredCurrency: z.enum(['EGP', 'SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR']).optional(),
});

accountRouter.patch('/profile', async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details' });
    return;
  }

  try {
    const [updated] = await db
      .update(profiles)
      .set({
        fullName: parsed.data.fullName,
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.preferredLanguage ? { preferredLanguage: parsed.data.preferredLanguage } : {}),
        ...(parsed.data.preferredCurrency ? { preferredCurrency: parsed.data.preferredCurrency } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, req.auth!.profileId))
      .returning();

    res.json({ profile: updated });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Unable to update profile.' });
  }
});

accountRouter.get('/addresses', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(addresses)
      .where(eq(addresses.profileId, req.auth!.profileId))
      .orderBy(desc(addresses.isDefault), desc(addresses.id));
    res.json({ addresses: rows });
  } catch (err) {
    console.error('Addresses fetch error:', err);
    res.status(500).json({ error: 'Unable to load addresses.' });
  }
});

const addressSchema = z.object({
  label: z.string().min(1).max(40),
  recipientName: z.string().min(2).max(120),
  phone: z.string().min(7).max(25),
  countryCode: z.enum(['EG', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM']),
  city: z.string().min(2).max(100),
  district: z.string().max(100).optional(),
  street: z.string().min(3).max(200),
  postalCode: z.string().max(20).optional(),
  isDefault: z.boolean().optional(),
});

accountRouter.post('/addresses', async (req: AuthRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid address fields' });
    return;
  }

  try {
    if (parsed.data.isDefault) {
      await db
        .update(addresses)
        .set({ isDefault: false })
        .where(eq(addresses.profileId, req.auth!.profileId));
    }
    const [created] = await db
      .insert(addresses)
      .values({
        profileId: req.auth!.profileId,
        label: parsed.data.label,
        recipientName: parsed.data.recipientName,
        phone: parsed.data.phone,
        countryCode: parsed.data.countryCode,
        city: parsed.data.city,
        district: parsed.data.district ?? '',
        street: parsed.data.street,
        postalCode: parsed.data.postalCode ?? '',
        isDefault: Boolean(parsed.data.isDefault),
      })
      .returning();

    res.status(201).json({ address: created });
  } catch (err) {
    console.error('Create address error:', err);
    res.status(500).json({ error: 'Unable to save address.' });
  }
});

accountRouter.delete('/addresses/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid address id' });
    return;
  }

  try {
    await db
      .delete(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.profileId, req.auth!.profileId)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete address error:', err);
    res.status(500).json({ error: 'Unable to delete address.' });
  }
});

accountRouter.get('/orders', async (req: AuthRequest, res) => {
  try {
    const userOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.profileId, req.auth!.profileId))
      .orderBy(desc(orders.createdAt));

    const enriched = await Promise.all(
      userOrders.map(async (order) => {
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
        const hasPending = refundRows.some((r) => ACTIVE_PENDING_REFUND_STATUSES.includes(r.status as RefundStatus));
        return {
          ...order,
          orderAccessToken: signOrderAccessToken(order.orderNumber, order.guestEmail),
          items,
          shipment,
          shipmentEvents: events,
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
                canRequestRefund:
                  (payment.status === 'paid' || payment.status === 'partially_refunded') &&
                  !hasPending &&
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
      }),
    );

    res.json({ orders: enriched });
  } catch (err) {
    console.error('Account orders error:', err);
    res.status(500).json({ error: 'Unable to load order history.' });
  }
});

accountRouter.get('/wishlist', async (req: AuthRequest, res) => {
  try {
    const [wl] = await db.select().from(wishlists).where(eq(wishlists.profileId, req.auth!.profileId));
    if (!wl) {
      res.json({ productIds: [], products: [] });
      return;
    }
    const items = await db.select().from(wishlistItems).where(eq(wishlistItems.wishlistId, wl.id));
    const productIds = items.map((i) => i.productId);
    const catalog = await getCatalogProducts(false);
    const matched = catalog.filter((p) => productIds.includes(p.id));
    res.json({ productIds, products: matched });
  } catch (err) {
    console.error('Wishlist get error:', err);
    res.status(500).json({ error: 'Unable to load wishlist.' });
  }
});

accountRouter.post('/wishlist/:productId', async (req: AuthRequest, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product id' });
    return;
  }

  try {
    let [wl] = await db.select().from(wishlists).where(eq(wishlists.profileId, req.auth!.profileId));
    if (!wl) {
      [wl] = await db.insert(wishlists).values({ profileId: req.auth!.profileId }).returning();
    }

    const [existing] = await db
      .select()
      .from(wishlistItems)
      .where(and(eq(wishlistItems.wishlistId, wl.id), eq(wishlistItems.productId, productId)));

    if (existing) {
      await db.delete(wishlistItems).where(eq(wishlistItems.id, existing.id));
      res.json({ wished: false });
    } else {
      await db.insert(wishlistItems).values({ wishlistId: wl.id, productId });
      res.json({ wished: true });
    }
  } catch (err) {
    console.error('Wishlist toggle error:', err);
    res.status(500).json({ error: 'Unable to update wishlist.' });
  }
});

const reviewSchema = z.object({
  productId: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  title: z.string().min(2).max(120),
  comment: z.string().min(5).max(1000),
});

accountRouter.post('/reviews', async (req: AuthRequest, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review fields' });
    return;
  }

  try {
    const created = await createVerifiedReview({
      profileId: req.auth!.profileId,
      productId: parsed.data.productId,
      authorName: req.auth!.fullName || req.auth!.email.split('@')[0],
      rating: parsed.data.rating,
      title: parsed.data.title,
      comment: parsed.data.comment,
    });
    res.status(201).json({ review: created });
  } catch (err) {
    console.error('Review create error:', err);
    res.status(500).json({ error: 'Unable to submit review.' });
  }
});

accountRouter.get('/reviews', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(reviews)
      .where(eq(reviews.profileId, req.auth!.profileId))
      .orderBy(desc(reviews.createdAt));
    res.json({ reviews: rows });
  } catch (err) {
    console.error('Account reviews error:', err);
    res.status(500).json({ error: 'Unable to load reviews.' });
  }
});

accountRouter.get('/loyalty', async (req: AuthRequest, res) => {
  try {
    const [acct] = await db
      .select()
      .from(loyaltyAccounts)
      .where(eq(loyaltyAccounts.profileId, req.auth!.profileId));
    const transactions = acct
      ? await db
          .select()
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.accountId, acct.id))
          .orderBy(desc(loyaltyTransactions.createdAt))
      : [];
    res.json({
      account: acct ?? { pointsBalance: 0, lifetimePoints: 0, tier: 'Amber' },
      transactions,
    });
  } catch (err) {
    console.error('Loyalty error:', err);
    res.status(500).json({ error: 'Unable to load loyalty balance.' });
  }
});
