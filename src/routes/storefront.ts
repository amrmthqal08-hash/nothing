import { Router } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { newsletters, products, uploadedImages } from '../db/schema.ts';
import {
  getCatalogProducts,
  getProductReviews,
  getStorefrontBootstrap,
} from '../db/catalog.ts';
import {
  createTransactionalOrder,
  getOrderDetailsForTracking,
  priceCartServerSide,
  processPaymentWebhook,
  retryPaymentSessionForOrder,
  verifyAndSyncOrderPayment,
} from '../db/orders.ts';
import { createRefundRequest, recordPaymentAudit } from '../db/refunds.ts';
import { ensureSeedData } from '../db/seed.ts';
import { optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import { isSupportedCountry, isSupportedCurrency, type GccCurrencyCode } from '../lib/currency.ts';
import { rankQuizRecommendations } from '../lib/quiz.ts';
import {
  getPaymentProvidersStatus,
  parseProviderWebhookPayload,
  verifyProviderWebhookSignature,
  type PaymentProviderCode,
} from '../lib/payments/adapter.ts';
import { getCarrierAdaptersStatus } from '../lib/shipping/adapter.ts';
import { rateLimit, verifyOrderAccessToken } from '../lib/security.ts';

export const storefrontRouter = Router();

storefrontRouter.get('/bootstrap', async (_req, res) => {
  try {
    const data = await getStorefrontBootstrap();
    res.json({
      ...data,
      paymentProviders: getPaymentProvidersStatus(),
      carriers: getCarrierAdaptersStatus(),
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ error: 'Unable to load storefront configuration.' });
  }
});

storefrontRouter.get('/uploads/:id', async (req, res) => {
  const imageId = Number(req.params.id);
  if (!Number.isInteger(imageId) || imageId <= 0) {
    res.status(400).json({ error: 'Invalid image ID.' });
    return;
  }
  try {
    const [img] = await db
      .select()
      .from(uploadedImages)
      .where(eq(uploadedImages.id, imageId));
    if (!img) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const buf = Buffer.from(img.dataBase64, 'base64');
    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  } catch (err) {
    console.error('Uploaded image fetch error:', err);
    res.status(500).json({ error: 'Unable to load image.' });
  }
});

storefrontRouter.get('/products', async (req, res) => {
  try {
    const all = await getCatalogProducts(false);

    const search = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const category = typeof req.query['category'] === 'string' ? req.query['category'] : '';
    const brand = typeof req.query['brand'] === 'string' ? req.query['brand'] : '';
    const family = typeof req.query['family'] === 'string' ? req.query['family'] : '';
    const gender = typeof req.query['gender'] === 'string' ? req.query['gender'] : '';
    const originStyle = typeof req.query['originStyle'] === 'string' ? req.query['originStyle'] : '';
    const concentration = typeof req.query['concentration'] === 'string' ? req.query['concentration'] : '';
    const inStockOnly = req.query['inStock'] === 'true';
    const onSaleOnly = req.query['onSale'] === 'true';
    const minPrice = req.query['minPrice'] ? Number(req.query['minPrice']) : null;
    const maxPrice = req.query['maxPrice'] ? Number(req.query['maxPrice']) : null;
    const sort = typeof req.query['sort'] === 'string' ? req.query['sort'] : 'featured';

    let filtered = all.filter((p) => {
      if (category && p.category.slug !== category) return false;
      if (brand && p.brand.slug !== brand) return false;
      if (family && p.family.slug !== family) return false;
      if (gender && p.gender !== gender) return false;
      if (originStyle && p.originStyle !== originStyle) return false;
      if (concentration && p.concentration !== concentration) return false;

      const totalStock = p.variants.reduce((s, v) => s + v.availableStock, 0);
      if (inStockOnly && totalStock <= 0) return false;

      const hasSale = p.variants.some((v) => v.salePriceSar !== null);
      if (onSaleOnly && !hasSale) return false;

      const prices = p.variants.map((v) => v.salePriceSar ?? v.priceSar);
      const lowest = prices.length ? Math.min(...prices) : 0;
      if (minPrice !== null && !Number.isNaN(minPrice) && lowest < minPrice) return false;
      if (maxPrice !== null && !Number.isNaN(maxPrice) && lowest > maxPrice) return false;

      if (search) {
        const haystack = [
          p.nameAr,
          p.nameEn,
          p.subtitleAr,
          p.subtitleEn,
          p.brand.nameAr,
          p.brand.nameEn,
          p.category.nameAr,
          p.category.nameEn,
          p.family.nameAr,
          p.family.nameEn,
          ...p.variants.map((v) => v.sku),
          ...p.notes.map((n) => `${n.nameAr} ${n.nameEn}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }

      return true;
    });

    const lowestPrice = (p: (typeof all)[number]) => {
      const prices = p.variants.map((v) => v.salePriceSar ?? v.priceSar);
      return prices.length ? Math.min(...prices) : 0;
    };

    if (sort === 'price_asc') {
      filtered = [...filtered].sort((a, b) => lowestPrice(a) - lowestPrice(b));
    } else if (sort === 'price_desc') {
      filtered = [...filtered].sort((a, b) => lowestPrice(b) - lowestPrice(a));
    } else if (sort === 'newest') {
      filtered = [...filtered].sort((a, b) => Number(b.isNewArrival) - Number(a.isNewArrival));
    } else if (sort === 'bestseller') {
      filtered = [...filtered].sort((a, b) => Number(b.isBestseller) - Number(a.isBestseller));
    }

    res.json({ products: filtered, total: filtered.length });
  } catch (err) {
    console.error('Products list error:', err);
    res.status(500).json({ error: 'Failed to load fragrance catalog.' });
  }
});

storefrontRouter.get('/products/:slug', async (req, res) => {
  try {
    const all = await getCatalogProducts(false);
    const product = all.find((p) => p.slug === req.params.slug);
    if (!product) {
      res.status(404).json({ error: 'Fragrance not found.' });
      return;
    }

    const productReviews = await getProductReviews(product.id);
    const related = all
      .filter((p) => p.id !== product.id && (p.family.id === product.family.id || p.originStyle === product.originStyle))
      .slice(0, 3);

    res.json({ product, reviews: productReviews, related });
  } catch (err) {
    console.error('Product detail error:', err);
    res.status(500).json({ error: 'Failed to load fragrance details.' });
  }
});

const quizSchema = z.object({
  familySlug: z.string().optional(),
  preferredNoteSlugs: z.array(z.string()).default([]),
  gender: z.enum(['men', 'women', 'unisex', 'any']).default('any'),
  occasion: z.string().optional(),
  maxBudgetSar: z.number().positive().optional(),
  originStyle: z.enum(['oriental', 'french', 'fusion', 'any']).default('any'),
});

storefrontRouter.post('/quiz', async (req, res) => {
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quiz preferences', details: parsed.error.flatten() });
    return;
  }

  try {
    const catalog = await getCatalogProducts(false);
    const candidates = catalog.map((p) => {
      const prices = p.variants.map((v) => v.salePriceSar ?? v.priceSar);
      const totalStock = p.variants.reduce((s, v) => s + v.availableStock, 0);
      return {
        ...p,
        familySlug: p.family.slug,
        noteSlugs: p.notes.map((n) => n.slug),
        minPriceSar: prices.length ? Math.min(...prices) : 0,
        inStock: totalStock > 0,
      };
    });

    const recommendations = rankQuizRecommendations(candidates, parsed.data, 4);
    res.json({
      recommendations: recommendations.map((r) => ({
        product: r.product,
        score: r.score,
        matchedReasons: r.matchedReasons,
      })),
    });
  } catch (err) {
    console.error('Quiz error:', err);
    res.status(500).json({ error: 'Failed to evaluate scent quiz.' });
  }
});

const cartPriceSchema = z.object({
  items: z.array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().positive().max(25) })).min(1),
  countryCode: z.string().refine(isSupportedCountry, 'Unsupported shipping destination'),
  shippingMethod: z.enum(['standard', 'express']).default('standard'),
  paymentMethod: z.enum(['online', 'cod']).default('online'),
  currency: z.string().refine(isSupportedCurrency, 'Unsupported currency').default('SAR'),
  couponCode: z.string().max(40).nullable().optional(),
});

storefrontRouter.post('/cart/price', async (req, res) => {
  const parsed = cartPriceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid cart payload' });
    return;
  }

  try {
    const result = await priceCartServerSide({
      items: parsed.data.items,
      countryCode: parsed.data.countryCode,
      shippingMethod: parsed.data.shippingMethod,
      paymentMethod: parsed.data.paymentMethod,
      currency: parsed.data.currency as GccCurrencyCode,
      couponCode: parsed.data.couponCode ?? null,
    });

    res.json({
      pricing: result.pricing,
      zone: {
        countryCode: result.zone.countryCode,
        codAvailable: result.zone.codAvailable,
        vatRatePercent: Number(result.zone.vatRatePercent),
        estimatedDays:
          parsed.data.shippingMethod === 'express'
            ? result.zone.estimatedExpressDays
            : result.zone.estimatedStandardDays,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to calculate cart totals.';
    res.status(400).json({ error: message });
  }
});

const checkoutSchema = z.object({
  guestEmail: z.string().email(),
  customerName: z.string().min(2).max(120),
  customerPhone: z.string().min(7).max(25),
  countryCode: z.string().refine(isSupportedCountry, 'Unsupported shipping destination'),
  city: z.string().min(2).max(100),
  shippingAddress: z.string().min(5).max(300),
  postalCode: z.string().max(20).optional(),
  deliveryLat: z.number().min(-90).max(90).nullable().optional(),
  deliveryLng: z.number().min(-180).max(180).nullable().optional(),
  currency: z.string().refine(isSupportedCurrency, 'Unsupported currency').default('SAR'),
  shippingMethod: z.enum(['standard', 'express']).default('standard'),
  paymentMethod: z.enum(['online', 'cod']),
  paymentProvider: z.enum(['cod', 'aps', 'paytabs', 'tap', 'moyasar', 'hyperpay', 'checkout']).default('cod'),
  couponCode: z.string().max(40).nullable().optional(),
  notes: z.string().max(500).optional(),
  idempotencyKey: z.string().max(120).optional(),
  items: z.array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().positive().max(25) })).min(1),
});

function resolveAppBaseUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  if (host) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (isLocal || !process.env['APP_URL']?.trim()) {
      return `${isLocal ? 'http' : proto}://${host}`;
    }
  }
  const configured = process.env['APP_URL']?.trim();
  return configured ? configured.replace(/\/$/, '') : 'http://localhost:3000';
}

storefrontRouter.post('/checkout', rateLimit(20, 60_000), optionalAuth, async (req: AuthRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout fields' });
    return;
  }

  try {
    const appUrl = resolveAppBaseUrl(req);
    const created = await createTransactionalOrder({
      ...parsed.data,
      currency: parsed.data.currency as GccCurrencyCode,
      profileId: req.auth?.profileId ?? null,
      returnUrl: `${appUrl}/checkout/confirm`,
      appBaseUrl: appUrl,
    });

    res.status(201).json({
      orderNumber: created.order.orderNumber,
      orderStatus: created.order.orderStatus,
      paymentStatus: created.order.paymentStatus,
      orderAccessToken: created.orderAccessToken,
      currency: created.order.currency,
      subtotalSar: Number(created.order.subtotalSar),
      discountSar: Number(created.order.discountSar),
      shippingSar: Number(created.order.shippingSar),
      taxSar: Number(created.order.taxSar),
      totalSar: Number(created.order.totalSar),
      totalCurrency: Number(created.order.totalCurrency),
      paymentSession: created.paymentSession,
      shipment: created.shipment,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Checkout could not be completed.';
    res.status(400).json({ error: message });
  }
});

const trackOrderSchema = z.object({
  orderNumber: z.string().min(4).max(40),
  email: z.string().email(),
});

storefrontRouter.post('/orders/track', rateLimit(25, 60_000), async (req, res) => {
  const parsed = trackOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid order number and email are required.' });
    return;
  }

  try {
    const details = await getOrderDetailsForTracking(parsed.data.orderNumber, parsed.data.email);
    if (!details) {
      res.status(404).json({ error: 'No matching order found for that order number and email.' });
      return;
    }
    res.json(details);
  } catch (err) {
    console.error('Order tracking error:', err);
    res.status(500).json({ error: 'Unable to track order.' });
  }
});

const newsletterSchema = z.object({
  email: z.string().email(),
  language: z.enum(['ar', 'en']).default('ar'),
  consentGiven: z.boolean().refine((v) => v === true, 'Marketing consent is required'),
});

storefrontRouter.post('/newsletter', rateLimit(15, 60_000), async (req, res) => {
  const parsed = newsletterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid email and consent required' });
    return;
  }

  try {
    await ensureSeedData();
    await db
      .insert(newsletters)
      .values({
        email: parsed.data.email.toLowerCase(),
        language: parsed.data.language,
        consentGiven: true,
      })
      .onConflictDoUpdate({
        target: newsletters.email,
        set: { language: parsed.data.language, consentGiven: true },
      });

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Newsletter error:', err);
    res.status(500).json({ error: 'Unable to subscribe right now.' });
  }
});

storefrontRouter.get('/payments/providers', (_req, res) => {
  res.json({ providers: getPaymentProvidersStatus() });
});

// Verify payment status cleanly on return (requires ownership via token, signed-in profile, or email)
storefrontRouter.get('/payments/status/:orderNumber', rateLimit(40, 60_000), optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const token = typeof req.query['token'] === 'string' ? req.query['token'] : String(req.headers['x-order-token'] || '');
    const email = typeof req.query['email'] === 'string' ? req.query['email'] : undefined;

    const result = await verifyAndSyncOrderPayment({
      orderNumber,
      orderAccessToken: token || undefined,
      profileId: req.auth?.profileId ?? null,
      email: email || req.auth?.email,
    });
    if (!result) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({
      order: {
        orderNumber: result.order.orderNumber,
        orderStatus: result.order.orderStatus,
        paymentStatus: result.order.paymentStatus,
        paymentMethod: result.order.paymentMethod,
        paymentProvider: result.order.paymentProvider,
        totalSar: Number(result.order.totalSar),
        totalCurrency: Number(result.order.totalCurrency),
        currency: result.order.currency,
        createdAt: result.order.createdAt,
      },
      payment: result.payment
        ? {
            provider: result.payment.provider,
            status: result.payment.status,
            transactionReference: result.payment.transactionReference,
            reconciliationStatus: result.payment.reconciliationStatus,
            paymentMethodDetail: result.payment.paymentMethodDetail,
            failureReason: result.payment.failureReason,
            confirmedAt: result.payment.confirmedAt,
          }
        : null,
      refunds: result.refunds,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to verify payment status.';
    if (msg.startsWith('FORBIDDEN:')) {
      res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
      return;
    }
    res.status(400).json({ error: msg });
  }
});

// Retry online payment session safely without duplicating order or stock lock
storefrontRouter.post('/payments/retry/:orderNumber', rateLimit(15, 60_000), optionalAuth, async (req: AuthRequest, res) => {
  try {
    const token =
      typeof req.body?.orderAccessToken === 'string'
        ? req.body.orderAccessToken
        : String(req.headers['x-order-token'] || '');
    const appUrl = resolveAppBaseUrl(req);
    const result = await retryPaymentSessionForOrder({
      orderNumber: String(req.params.orderNumber || ''),
      orderAccessToken: token || undefined,
      profileId: req.auth?.profileId ?? null,
      returnUrl: `${appUrl}/checkout/confirm`,
      appBaseUrl: appUrl,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to retry payment session.';
    if (msg.startsWith('FORBIDDEN:')) {
      res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
      return;
    }
    res.status(400).json({ error: msg });
  }
});

// Customer Refund Request (strictly creates refund_requested; NEVER approves or executes refund!)
const customerRefundSchema = z.object({
  orderAccessToken: z.string().optional(),
  email: z.string().email().optional(),
  requestedAmountCurrency: z.number().positive().optional(),
  reason: z.string().min(5).max(500),
  idempotencyKey: z.string().max(120).optional(),
});

storefrontRouter.post('/orders/:orderNumber/refund-request', rateLimit(10, 60_000), optionalAuth, async (req: AuthRequest, res) => {
  const parsed = customerRefundSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid refund reason and amount required.' });
    return;
  }

  try {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const tokenPayload = parsed.data.orderAccessToken
      ? verifyOrderAccessToken(parsed.data.orderAccessToken, orderNumber)
      : null;

    const actorEmail = req.auth?.email || tokenPayload?.email || parsed.data.email?.trim().toLowerCase() || '';
    if (!actorEmail && !req.auth?.profileId) {
      res.status(403).json({ error: 'Order ownership verification required to request a refund.' });
      return;
    }

    const result = await createRefundRequest({
      orderNumber,
      requestedAmountCurrency: parsed.data.requestedAmountCurrency,
      reason: parsed.data.reason,
      requestedByEmail: actorEmail,
      requestedByProfileId: req.auth?.profileId ?? null,
      idempotencyKey: parsed.data.idempotencyKey,
      isAdminInitiated: false,
    });

    await recordPaymentAudit({
      actorProfileId: req.auth?.profileId ?? null,
      actorEmail: actorEmail || 'customer',
      action: 'refund.customer_request',
      resourceType: 'refund',
      resourceId: result.refund.refundNumber,
      metadata: {
        orderNumber,
        amount: result.refund.requestedAmountCurrency,
        currency: result.refund.currency,
        idempotentDuplicate: result.idempotentDuplicate,
      },
      ipAddress: req.ip || '',
    });

    res.status(result.idempotentDuplicate ? 200 : 201).json({
      idempotentDuplicate: result.idempotentDuplicate,
      refund: {
        refundNumber: result.refund.refundNumber,
        refundType: result.refund.refundType,
        status: result.refund.status,
        requestedAmountCurrency: Number(result.refund.requestedAmountCurrency),
        approvedAmountCurrency:
          result.refund.approvedAmountCurrency !== null ? Number(result.refund.approvedAmountCurrency) : null,
        currency: result.refund.currency,
        externalRefundRef: result.refund.externalRefundRef,
        createdAt: result.refund.createdAt,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to submit refund request.';
    if (msg.startsWith('FORBIDDEN:')) {
      res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
      return;
    }
    res.status(400).json({ error: msg });
  }
});

// APS Official Hosted Redirection Auto-POST Form Launcher (zero card inputs on our server)
storefrontRouter.get('/payments/aps/launch/:orderNumber', rateLimit(30, 60_000), async (req, res) => {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const token = String(req.query['token'] || '');
  if (!verifyOrderAccessToken(token, orderNumber)) {
    res.status(403).send('Forbidden: Invalid checkout launch token.');
    return;
  }

  const { orders, payments } = await import('../db/schema.ts');
  const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
  if (!order) {
    res.status(404).send('Order not found.');
    return;
  }
  const [payment] = await db.select().from(payments).where(eq(payments.orderId, order.id));
  const raw = (payment?.rawSummary ?? {}) as { hostedForm?: { actionUrl?: string; fields?: Record<string, string> } };
  const form = raw.hostedForm;
  if (!form?.actionUrl || !form.fields) {
    res.status(400).send('Hosted checkout form is unavailable for this order.');
    return;
  }

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const inputs = Object.entries(form.fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}" />`)
    .join('\n');

  res.type('text/html').send(`<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>Redirecting to Amazon Payment Services</title></head>
<body style="background:#0B0B0C;color:#F5F2EB;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;">
  <div style="text-align:center;">
    <p>جاري تحويلك بأمان إلى صفحة الدفع الرسمية (Amazon Payment Services)...</p>
    <form id="apsForm" method="POST" action="${escapeHtml(form.actionUrl)}">${inputs}<noscript><button type="submit">Continue to Payment</button></noscript></form>
  </div>
  <script>document.getElementById('apsForm').submit();</script>
</body></html>`);
});

storefrontRouter.post('/payments/webhook/:provider', rateLimit(60, 60_000), async (req, res) => {
  const provider = req.params.provider as PaymentProviderCode;
  if (!['aps', 'paytabs', 'tap', 'moyasar', 'hyperpay', 'checkout'].includes(provider)) {
    res.status(400).json({ error: 'Unsupported payment provider.' });
    return;
  }

  const sigHeader = String(req.headers['signature'] || req.headers['x-webhook-signature'] || '');
  const rawBody = (req as typeof req & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
  const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const verification = verifyProviderWebhookSignature(provider, rawBody, sigHeader, req.headers, bodyObj);

  if (!verification.verified) {
    res.status(401).json({ error: verification.reason || 'Unauthorized webhook signature' });
    return;
  }

  const parsedEvent = parseProviderWebhookPayload(provider, bodyObj);
  if (!parsedEvent) {
    res.status(400).json({ error: 'Invalid or unrecognized webhook payload' });
    return;
  }

  try {
    const result = await processPaymentWebhook({
      provider,
      externalEventId: parsedEvent.externalEventId,
      eventType: parsedEvent.eventType,
      orderNumber: parsedEvent.orderNumber,
      paidAmountCurrency: parsedEvent.amountCurrency,
      currency: parsedEvent.currency,
      transactionReference: parsedEvent.transactionReference,
      externalRefundRef: parsedEvent.externalRefundRef,
      refundNumber: parsedEvent.refundNumber,
      gatewayFeeCurrency: parsedEvent.gatewayFeeCurrency,
      paymentMethodDetail: parsedEvent.paymentMethodDetail,
      providerStatus: parsedEvent.providerStatus,
      failureReason: parsedEvent.failureReason,
      signatureVerified: true,
      payloadSummary: {
        eventType: parsedEvent.eventType,
        orderNumber: parsedEvent.orderNumber,
        providerStatus: parsedEvent.providerStatus ?? null,
      },
    });
    res.json({ received: true, idempotentDuplicate: result.idempotentDuplicate });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing error';
    res.status(400).json({ error: msg });
  }
});

storefrontRouter.get('/seo/sitemap-data', async (_req, res) => {
  try {
    await ensureSeedData();
    const prods = await db.select({ slug: products.slug, updatedAt: products.updatedAt }).from(products).where(eq(products.isPublished, true));
    res.json({ products: prods });
  } catch {
    res.status(500).json({ error: 'Failed to load sitemap data' });
  }
});
