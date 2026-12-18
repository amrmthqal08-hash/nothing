import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  brands,
  categories,
  cmsPages,
  coupons,
  fragranceFamilies,
  homepageSections,
  inventory,
  inventoryMovements,
  newsletters,
  orderItems,
  orders,
  paymentEvents,
  payments,
  productImages,
  productVariants,
  products,
  profiles,
  roles,
  shipmentEvents,
  shipments,
  shippingZones,
  siteSettings,
  uploadedImages,
  userRoles,
} from '../db/schema.ts';
import { getCatalogProducts } from '../db/catalog.ts';
import { awardLoyaltyForPaidOrder, reverseOrderEffectsOnCancelOrRefund } from '../db/orders.ts';
import {
  createRefundRequest,
  executeRefundWithProvider,
  getAccountingPaymentsAndRefundsLedger,
  reviewRefundRequest,
  runReconciliationWithProviders,
} from '../db/refunds.ts';
import { ensureSeedData } from '../db/seed.ts';
import {
  optionalAuth,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  detectImageMimeFromBuffer,
  escapeCsvCell,
  hashSecret,
  isSafeHttpUrl,
  rateLimit,
  safeCompareString,
  signAdminSessionToken,
  verifySecret,
} from '../lib/security.ts';
import { isAdminRoleSet } from '../lib/rbac.ts';
import { getPaymentProvidersStatus, type PaymentProviderCode } from '../lib/payments/adapter.ts';
import { getCarrierAdaptersStatus } from '../lib/shipping/adapter.ts';

export const adminRouter = Router();

async function recordAuditLog(params: {
  req: AuthRequest;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}) {
  await db.insert(auditLogs).values({
    actorProfileId: params.req.auth?.profileId ?? null,
    actorEmail: params.req.auth?.email ?? 'system',
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    metadataJson: params.metadata ?? null,
    ipAddress: params.req.ip || '',
  });
}

// Admin authentication bootstrap & status (safe public status check)
adminRouter.get('/auth/status', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeedData();
    const envPasscodeSet = Boolean(process.env['ADMIN_CLAIM_PASSCODE']?.trim());
    const [stored] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, 'admin_passcode_hash'));
    const claimed = Boolean(stored);

    const authenticated = Boolean(req.auth && isAdminRoleSet(req.auth.roles));
    res.json({
      authenticated,
      envConfigured: envPasscodeSet,
      claimed,
      roles: req.auth?.roles ?? [],
      permissions: req.auth?.permissions ?? [],
      email: req.auth?.email ?? null,
    });
  } catch (err) {
    console.error('Admin auth status error:', err);
    res.status(500).json({ error: 'Unable to check administration status.' });
  }
});

const passcodeSchema = z.object({
  passcode: z.string().min(8).max(128),
  email: z.string().email().optional(),
});

// One-time first-run admin claim if ADMIN_CLAIM_PASSCODE is unset and no hash exists yet
adminRouter.post('/auth/claim', rateLimit(10, 15 * 60_000), async (req, res) => {
  const parsed = passcodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Passcode must be at least 8 characters.' });
    return;
  }

  try {
    await ensureSeedData();
    if (process.env['ADMIN_CLAIM_PASSCODE']?.trim()) {
      res.status(403).json({ error: 'Claim disabled: ADMIN_CLAIM_PASSCODE environment secret is active.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, 'admin_passcode_hash'));

    if (existing) {
      res.status(409).json({ error: 'Admin access has already been claimed. Please sign in.' });
      return;
    }

    const hash = hashSecret(parsed.data.passcode);
    await db.insert(siteSettings).values({
      key: 'admin_passcode_hash',
      valueJson: { hash, claimedAt: new Date().toISOString() },
    });

    const email = parsed.data.email || 'owner-session@al-areeq.local';
    const token = signAdminSessionToken({
      sub: 'admin-owner-session',
      email,
      roles: ['owner'],
    });

    await db.insert(auditLogs).values({
      actorEmail: email,
      action: 'admin.claim_passcode',
      resourceType: 'admin_auth',
      resourceId: 'owner',
      metadataJson: { method: 'first_run_claim' },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ token, roles: ['owner'], email });
  } catch (err) {
    console.error('Admin claim error:', err);
    res.status(500).json({ error: 'Failed to claim admin access.' });
  }
});

adminRouter.post('/auth/login', rateLimit(10, 15 * 60_000), async (req, res) => {
  const parsed = passcodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid passcode is required.' });
    return;
  }

  try {
    await ensureSeedData();
    const envPass = process.env['ADMIN_CLAIM_PASSCODE']?.trim();
    let valid = false;

    if (envPass) {
      valid = safeCompareString(parsed.data.passcode, envPass);
    } else {
      const [stored] = await db
        .select()
        .from(siteSettings)
        .where(eq(siteSettings.key, 'admin_passcode_hash'));
      const storedObj = stored?.valueJson as { hash?: string } | undefined;
      if (storedObj?.hash) {
        valid = verifySecret(parsed.data.passcode, storedObj.hash);
      }
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid administrator passcode.' });
      return;
    }

    const email = parsed.data.email || 'owner-session@al-areeq.local';
    const token = signAdminSessionToken({
      sub: 'admin-owner-session',
      email,
      roles: ['owner'],
    });

    await db.insert(auditLogs).values({
      actorEmail: email,
      action: 'admin.login',
      resourceType: 'admin_auth',
      resourceId: 'owner',
      ipAddress: req.ip || '',
    });

    res.json({ token, roles: ['owner'], email });
  } catch (err) {
    console.error('Admin login error:', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

// Protect all remaining admin routes
adminRouter.use(requireAuth);

// 1. Overview
adminRouter.get('/overview', requirePermission('dashboard:read'), async (_req, res) => {
  try {
    await ensureSeedData();
    const [allOrders, allProfiles, invRows, recentAudits] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(profiles).where(ne(profiles.uid, 'admin-owner-session')),
      db
        .select({
          variantId: inventory.variantId,
          quantityOnHand: inventory.quantityOnHand,
          reservedQuantity: inventory.reservedQuantity,
          lowStockThreshold: inventory.lowStockThreshold,
          sku: productVariants.sku,
          volumeMl: productVariants.volumeMl,
          productNameAr: products.nameAr,
          productNameEn: products.nameEn,
        })
        .from(inventory)
        .innerJoin(productVariants, eq(inventory.variantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
    ]);

    const activeOrders = allOrders.filter((o) => o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded');
    const totalRevenueSar = activeOrders.reduce((s, o) => s + Number(o.totalSar), 0);
    const totalOrdersCount = allOrders.length;
    const avgOrderValueSar = activeOrders.length > 0 ? totalRevenueSar / activeOrders.length : 0;
    const pendingOrdersCount = allOrders.filter(
      (o) => o.orderStatus === 'pending' || o.paymentStatus === 'cod_pending_confirmation',
    ).length;

    const lowStockAlerts = invRows.filter(
      (i) => i.quantityOnHand - i.reservedQuantity <= i.lowStockThreshold,
    );

    const salesByCountryMap = new Map<string, { countryCode: string; orders: number; revenueSar: number }>();
    for (const o of activeOrders) {
      const curr = salesByCountryMap.get(o.countryCode) ?? {
        countryCode: o.countryCode,
        orders: 0,
        revenueSar: 0,
      };
      curr.orders += 1;
      curr.revenueSar += Number(o.totalSar);
      salesByCountryMap.set(o.countryCode, curr);
    }

    res.json({
      kpis: {
        totalRevenueSar: Math.round(totalRevenueSar * 100) / 100,
        totalOrders: totalOrdersCount,
        averageOrderValueSar: Math.round(avgOrderValueSar * 100) / 100,
        totalCustomers: allProfiles.length,
        pendingOrders: pendingOrdersCount,
        lowStockCount: lowStockAlerts.length,
      },
      lowStockAlerts,
      salesByCountry: Array.from(salesByCountryMap.values()),
      recentOrders: allOrders.slice(0, 8),
      recentActivity: recentAudits,
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Unable to load dashboard overview.' });
  }
});

// 2. Product Management
adminRouter.get('/products', requirePermission('products:read'), async (_req, res) => {
  try {
    const items = await getCatalogProducts(true);
    res.json({ products: items });
  } catch (err) {
    console.error('Admin products error:', err);
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

// Upload product image directly from device/mobile
const uploadImageSchema = z.object({
  dataUrl: z.string().min(32).max(5_000_000),
});

adminRouter.post('/upload-image', requirePermission('products:write'), async (req: AuthRequest, res) => {
  const parsed = uploadImageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image data is required (max 3MB).' });
    return;
  }

  try {
    const raw = parsed.data.dataUrl.trim();
    const base64Part = raw.includes(',') ? raw.split(',')[1] ?? '' : raw;
    const buf = Buffer.from(base64Part, 'base64');

    if (buf.length === 0 || buf.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be between 1 byte and 3 MB.' });
      return;
    }

    const detectedMime = detectImageMimeFromBuffer(buf);
    if (!detectedMime) {
      res.status(400).json({ error: 'Unsupported image format. Allowed: JPEG, PNG, WebP.' });
      return;
    }

    const [created] = await db
      .insert(uploadedImages)
      .values({
        mimeType: detectedMime,
        dataBase64: buf.toString('base64'),
        sizeBytes: buf.length,
        createdByProfileId: req.auth?.profileId ?? null,
      })
      .returning({ id: uploadedImages.id, mimeType: uploadedImages.mimeType, sizeBytes: uploadedImages.sizeBytes });

    await recordAuditLog({
      req,
      action: 'product.upload_image',
      resourceType: 'uploaded_image',
      resourceId: String(created.id),
      metadata: { mimeType: created.mimeType, sizeBytes: created.sizeBytes },
    });

    res.status(201).json({
      url: `/api/uploads/${created.id}`,
      mimeType: created.mimeType,
      sizeBytes: created.sizeBytes,
    });
  } catch (err) {
    console.error('Upload image error:', err);
    res.status(500).json({ error: 'Failed to store uploaded image.' });
  }
});

const createProductSchema = z.object({
  nameAr: z.string().trim().min(2, 'اسم العطر مطلوب (حرفين على الأقل)'),
  priceSar: z.number().positive('السعر يجب أن يكون أكبر من صفر'),
  gender: z.enum(['men', 'women', 'unisex']),
  slug: z.string().trim().max(120).optional(),
  brandId: z.number().int().positive().optional(),
  categoryId: z.number().int().positive().optional(),
  familyId: z.number().int().positive().optional(),
  nameEn: z.string().trim().optional(),
  subtitleAr: z.string().optional(),
  subtitleEn: z.string().optional(),
  descriptionAr: z.string().optional(),
  descriptionEn: z.string().optional(),
  originStyle: z.enum(['oriental', 'french', 'fusion']).optional(),
  concentration: z.enum(['extrait', 'edp', 'edt', 'oil']).optional(),
  longevityTextAr: z.string().optional(),
  longevityTextEn: z.string().optional(),
  sillageTextAr: z.string().optional(),
  sillageTextEn: z.string().optional(),
  imageUrl: z.string().refine(isSafeHttpUrl, 'Invalid image URL').optional(),
  sku: z.string().trim().optional(),
  volumeMl: z.number().int().positive().optional(),
  salePriceSar: z.number().positive().nullable().optional(),
  initialStock: z.number().int().nonnegative().optional(),
  isFeatured: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

function buildDefaultSlug(seedText: string): string {
  const ascii = seedText
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Date.now().toString(36).slice(-5);
  return ascii.length >= 2 ? `${ascii}-${suffix}` : `perfume-${suffix}`;
}

adminRouter.post('/products', requirePermission('products:write'), async (req: AuthRequest, res) => {
  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product fields' });
    return;
  }

  try {
    const data = parsed.data;
    const created = await db.transaction(async (tx) => {
      let brandId = data.brandId;
      if (!brandId) {
        const [firstBrand] = await tx.select({ id: brands.id }).from(brands).limit(1);
        brandId = firstBrand?.id;
      }
      let categoryId = data.categoryId;
      if (!categoryId) {
        const [firstCat] = await tx.select({ id: categories.id }).from(categories).limit(1);
        categoryId = firstCat?.id;
      }
      let familyId = data.familyId;
      if (!familyId) {
        const [firstFam] = await tx.select({ id: fragranceFamilies.id }).from(fragranceFamilies).limit(1);
        familyId = firstFam?.id;
      }

      if (!brandId || !categoryId || !familyId) {
        throw new Error('Default brand, category, or fragrance family is missing in catalog setup.');
      }

      const nameAr = data.nameAr.trim();
      const nameEn = data.nameEn?.trim() || nameAr;
      const slug = data.slug?.trim() ? data.slug.trim().toLowerCase() : buildDefaultSlug(nameEn);
      const sku = data.sku?.trim()
        ? data.sku.trim().toUpperCase()
        : `PRF-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(10 + Math.random() * 89)}`;
      const volumeMl = data.volumeMl ?? 50;
      const initialStock = data.initialStock ?? 10;
      const descriptionAr = data.descriptionAr?.trim() || 'إصدار عطري فاخر.';
      const descriptionEn = data.descriptionEn?.trim() || 'Luxury fine fragrance creation.';

      const [prod] = await tx
        .insert(products)
        .values({
          slug,
          brandId,
          categoryId,
          familyId,
          nameAr,
          nameEn,
          subtitleAr: data.subtitleAr ?? '',
          subtitleEn: data.subtitleEn ?? '',
          descriptionAr,
          descriptionEn,
          gender: data.gender,
          originStyle: data.originStyle ?? 'oriental',
          concentration: data.concentration ?? 'extrait',
          longevityTextAr: data.longevityTextAr ?? '',
          longevityTextEn: data.longevityTextEn ?? '',
          sillageTextAr: data.sillageTextAr ?? '',
          sillageTextEn: data.sillageTextEn ?? '',
          isFeatured: Boolean(data.isFeatured),
          isPublished: data.isPublished ?? true,
        })
        .returning();

      await tx.insert(productImages).values({
        productId: prod.id,
        url: data.imageUrl || '/src/assets/images/perfume_oud_imperial_1797421765926.jpg',
        altAr: nameAr,
        altEn: nameEn,
        sortOrder: 0,
        isPrimary: true,
      });

      const [variant] = await tx
        .insert(productVariants)
        .values({
          productId: prod.id,
          sku,
          volumeMl,
          labelAr: `${volumeMl} مل`,
          labelEn: `${volumeMl} ml`,
          priceSar: data.priceSar.toFixed(2),
          salePriceSar: data.salePriceSar ? data.salePriceSar.toFixed(2) : null,
          isActive: true,
        })
        .returning();

      await tx.insert(inventory).values({
        variantId: variant.id,
        quantityOnHand: initialStock,
        reservedQuantity: 0,
        lowStockThreshold: 5,
      });

      await tx.insert(inventoryMovements).values({
        variantId: variant.id,
        delta: initialStock,
        reason: 'Product created via Admin',
        referenceType: 'admin_create',
        referenceId: variant.sku,
        actorProfileId: req.auth?.profileId ?? null,
      });

      return prod;
    });

    await recordAuditLog({
      req,
      action: 'product.create',
      resourceType: 'product',
      resourceId: String(created.id),
      metadata: { slug: created.slug },
    });

    res.status(201).json({ product: created });
  } catch (err) {
    console.error('Admin create product error:', err);
    res.status(400).json({ error: 'Could not create product (check duplicate slug or SKU).' });
  }
});

const patchProductSchema = z.object({
  nameAr: z.string().min(2).optional(),
  nameEn: z.string().min(2).optional(),
  subtitleAr: z.string().optional(),
  subtitleEn: z.string().optional(),
  descriptionAr: z.string().min(5).optional(),
  descriptionEn: z.string().min(5).optional(),
  gender: z.enum(['men', 'women', 'unisex']).optional(),
  originStyle: z.enum(['oriental', 'french', 'fusion']).optional(),
  concentration: z.enum(['extrait', 'edp', 'edt', 'oil']).optional(),
  isPublished: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  isExclusive: z.boolean().optional(),
  variantId: z.number().int().positive().optional(),
  priceSar: z.number().positive().optional(),
  salePriceSar: z.number().positive().nullable().optional(),
});

adminRouter.patch('/products/:id', requirePermission('products:write'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = patchProductSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid product update payload' });
    return;
  }

  try {
    const d = parsed.data;
    const [updated] = await db
      .update(products)
      .set({
        ...(d.nameAr !== undefined ? { nameAr: d.nameAr } : {}),
        ...(d.nameEn !== undefined ? { nameEn: d.nameEn } : {}),
        ...(d.subtitleAr !== undefined ? { subtitleAr: d.subtitleAr } : {}),
        ...(d.subtitleEn !== undefined ? { subtitleEn: d.subtitleEn } : {}),
        ...(d.descriptionAr !== undefined ? { descriptionAr: d.descriptionAr } : {}),
        ...(d.descriptionEn !== undefined ? { descriptionEn: d.descriptionEn } : {}),
        ...(d.gender !== undefined ? { gender: d.gender } : {}),
        ...(d.originStyle !== undefined ? { originStyle: d.originStyle } : {}),
        ...(d.concentration !== undefined ? { concentration: d.concentration } : {}),
        ...(d.isPublished !== undefined ? { isPublished: d.isPublished } : {}),
        ...(d.isFeatured !== undefined ? { isFeatured: d.isFeatured } : {}),
        ...(d.isExclusive !== undefined ? { isExclusive: d.isExclusive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    if (d.variantId && (d.priceSar !== undefined || d.salePriceSar !== undefined)) {
      await db
        .update(productVariants)
        .set({
          ...(d.priceSar !== undefined ? { priceSar: d.priceSar.toFixed(2) } : {}),
          ...(d.salePriceSar !== undefined
            ? { salePriceSar: d.salePriceSar !== null ? d.salePriceSar.toFixed(2) : null }
            : {}),
        })
        .where(and(eq(productVariants.id, d.variantId), eq(productVariants.productId, id)));
    }

    await recordAuditLog({
      req,
      action: 'product.update',
      resourceType: 'product',
      resourceId: String(id),
      metadata: d,
    });

    res.json({ product: updated });
  } catch (err) {
    console.error('Admin patch product error:', err);
    res.status(500).json({ error: 'Failed to update product.' });
  }
});

adminRouter.delete('/products/:id', requirePermission('products:write'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid product id' });
    return;
  }

  try {
    // Soft-unpublish if referenced by orders, otherwise delete
    const referenced = await db.select().from(orderItems).where(eq(orderItems.productId, id)).limit(1);
    if (referenced.length > 0) {
      await db.update(products).set({ isPublished: false, updatedAt: new Date() }).where(eq(products.id, id));
      await recordAuditLog({
        req,
        action: 'product.archive_unpublished',
        resourceType: 'product',
        resourceId: String(id),
      });
      res.json({ ok: true, archived: true });
      return;
    }

    await db.delete(products).where(eq(products.id, id));
    await recordAuditLog({
      req,
      action: 'product.delete',
      resourceType: 'product',
      resourceId: String(id),
    });
    res.json({ ok: true, deleted: true });
  } catch (err) {
    console.error('Delete product error:', err);
    res.status(500).json({ error: 'Failed to remove product.' });
  }
});

// 3. Categories & Brands
adminRouter.get('/categories', requirePermission('products:read'), async (_req, res) => {
  const rows = await db.select().from(categories).orderBy(categories.sortOrder);
  res.json({ categories: rows });
});

adminRouter.post('/categories', requirePermission('categories:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    slug: z.string().min(2),
    nameAr: z.string().min(2),
    nameEn: z.string().min(2),
    descriptionAr: z.string().optional(),
    descriptionEn: z.string().optional(),
    parentId: z.number().int().nullable().optional(),
    imageUrl: z.string().refine(isSafeHttpUrl).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid category payload' });
    return;
  }
  try {
    const [created] = await db.insert(categories).values(parsed.data).returning();
    await recordAuditLog({ req, action: 'category.create', resourceType: 'category', resourceId: String(created.id) });
    res.status(201).json({ category: created });
  } catch {
    res.status(400).json({ error: 'Could not create category.' });
  }
});

adminRouter.get('/brands', requirePermission('products:read'), async (_req, res) => {
  const rows = await db.select().from(brands);
  res.json({ brands: rows });
});

adminRouter.post('/brands', requirePermission('brands:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    slug: z.string().min(2),
    nameAr: z.string().min(2),
    nameEn: z.string().min(2),
    originCountry: z.string().optional(),
    descriptionAr: z.string().optional(),
    descriptionEn: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid brand payload' });
    return;
  }
  try {
    const [created] = await db.insert(brands).values(parsed.data).returning();
    await recordAuditLog({ req, action: 'brand.create', resourceType: 'brand', resourceId: String(created.id) });
    res.status(201).json({ brand: created });
  } catch {
    res.status(400).json({ error: 'Could not create brand.' });
  }
});

// 4. Inventory Management
adminRouter.get('/inventory', requirePermission('products:read'), async (_req, res) => {
  try {
    const [items, movements] = await Promise.all([
      db
        .select({
          variantId: inventory.variantId,
          quantityOnHand: inventory.quantityOnHand,
          reservedQuantity: inventory.reservedQuantity,
          lowStockThreshold: inventory.lowStockThreshold,
          sku: productVariants.sku,
          volumeMl: productVariants.volumeMl,
          productNameAr: products.nameAr,
          productNameEn: products.nameEn,
        })
        .from(inventory)
        .innerJoin(productVariants, eq(inventory.variantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id)),
      db.select().from(inventoryMovements).orderBy(desc(inventoryMovements.createdAt)).limit(30),
    ]);
    res.json({ inventory: items, movements });
  } catch (err) {
    console.error('Inventory error:', err);
    res.status(500).json({ error: 'Failed to load inventory.' });
  }
});

adminRouter.post('/inventory/adjust', requirePermission('inventory:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    variantId: z.number().int().positive(),
    delta: z.number().int().refine((n) => n !== 0, 'Delta cannot be zero'),
    reason: z.string().min(2).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid inventory adjustment' });
    return;
  }

  try {
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(inventory)
        .where(eq(inventory.variantId, parsed.data.variantId))
        .for('update');
      if (!row) throw new Error('Variant inventory record not found.');
      const nextQty = row.quantityOnHand + parsed.data.delta;
      if (nextQty < 0) throw new Error('Adjustment would result in negative inventory.');

      const [inv] = await tx
        .update(inventory)
        .set({ quantityOnHand: nextQty, updatedAt: new Date() })
        .where(eq(inventory.variantId, parsed.data.variantId))
        .returning();

      await tx.insert(inventoryMovements).values({
        variantId: parsed.data.variantId,
        delta: parsed.data.delta,
        reason: parsed.data.reason,
        referenceType: 'admin_adjustment',
        actorProfileId: req.auth?.profileId ?? null,
      });

      return inv;
    });

    await recordAuditLog({
      req,
      action: 'inventory.adjust',
      resourceType: 'inventory',
      resourceId: String(parsed.data.variantId),
      metadata: parsed.data,
    });

    res.json({ inventory: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Adjustment failed.';
    res.status(400).json({ error: msg });
  }
});

// 5. Order & Fulfillment Management
adminRouter.get('/orders', requirePermission('orders:read'), async (req, res) => {
  try {
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';

    const all = await db.select().from(orders).orderBy(desc(orders.createdAt));
    const filtered = all.filter((o) => {
      if (statusFilter && o.orderStatus !== statusFilter) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName} ${o.guestEmail} ${o.city} ${o.countryCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const orderIds = filtered.map((o) => o.id);
    const [allItems, allShipments] =
      orderIds.length > 0
        ? await Promise.all([
            db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
            db.select().from(shipments).where(inArray(shipments.orderId, orderIds)),
          ])
        : [[], []];

    const itemsByOrder = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }
    const shipmentByOrder = new Map(allShipments.map((s) => [s.orderId, s]));

    const enriched = filtered.map((o) => ({
      ...o,
      items: itemsByOrder.get(o.id) ?? [],
      shipment: shipmentByOrder.get(o.id) ?? null,
    }));

    res.json({ orders: enriched });
  } catch (err) {
    console.error('Admin orders error:', err);
    res.status(500).json({ error: 'Unable to fetch orders.' });
  }
});

adminRouter.patch('/orders/:id', requirePermission('orders:write'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    orderStatus: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']).optional(),
    paymentStatus: z.enum(['pending', 'cod_pending_confirmation', 'paid', 'failed', 'refunded']).optional(),
    trackingNumber: z.string().max(100).optional(),
    shipmentStatus: z.enum(['preparing', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered', 'cancelled']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid order update payload' });
    return;
  }

  try {
    const d = parsed.data;
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
      if (!existing) throw new Error('Order not found');

      if (
        (d.orderStatus === 'refunded' || d.paymentStatus === 'refunded') &&
        existing.paymentMethod === 'online' &&
        (existing.paymentStatus === 'paid' || existing.paymentStatus === 'partially_refunded')
      ) {
        throw new Error(
          'Online-paid orders cannot be marked refunded locally. Use the Refund Management workflow (approve & execute via gateway).',
        );
      }

      const isCancellingOrRefunding =
        d.orderStatus === 'cancelled' ||
        d.orderStatus === 'refunded' ||
        d.paymentStatus === 'refunded';

      if (isCancellingOrRefunding) {
        await reverseOrderEffectsOnCancelOrRefund(tx, {
          existingOrder: existing,
          actorProfileId: req.auth?.profileId ?? null,
          reason: `Order ${existing.orderNumber} ${d.orderStatus || d.paymentStatus}`,
          referenceType: d.orderStatus === 'refunded' || d.paymentStatus === 'refunded' ? 'order_refund' : 'order_cancel',
        });
      }

      const [nextOrder] = await tx
        .update(orders)
        .set({
          ...(d.orderStatus ? { orderStatus: d.orderStatus } : {}),
          ...(d.paymentStatus ? { paymentStatus: d.paymentStatus } : {}),
          updatedAt: new Date(),
        })
        .where(eq(orders.id, id))
        .returning();

      if (d.paymentStatus) {
        await tx
          .update(payments)
          .set({ status: d.paymentStatus, updatedAt: new Date() })
          .where(eq(payments.orderId, id));

        if (d.paymentStatus === 'paid' && nextOrder.orderStatus !== 'cancelled' && nextOrder.orderStatus !== 'refunded') {
          await awardLoyaltyForPaidOrder(tx, nextOrder);
        }
      }

      if (d.trackingNumber !== undefined || d.shipmentStatus !== undefined) {
        const [ship] = await tx.select().from(shipments).where(eq(shipments.orderId, id));
        if (ship) {
          await tx
            .update(shipments)
            .set({
              ...(d.trackingNumber !== undefined ? { trackingNumber: d.trackingNumber.trim() } : {}),
              ...(d.shipmentStatus ? { status: d.shipmentStatus } : {}),
              ...(d.shipmentStatus === 'dispatched' && !ship.shippedAt ? { shippedAt: new Date() } : {}),
              ...(d.shipmentStatus === 'delivered' && !ship.deliveredAt ? { deliveredAt: new Date() } : {}),
            })
            .where(eq(shipments.id, ship.id));

          if (d.shipmentStatus) {
            await tx.insert(shipmentEvents).values({
              shipmentId: ship.id,
              status: d.shipmentStatus,
              location: `${existing.city}, ${existing.countryCode}`,
              descriptionAr: `تحديث حالة الشحنة: ${d.shipmentStatus}`,
              descriptionEn: `Shipment updated to ${d.shipmentStatus}`,
            });
          }
        }
      }

      return nextOrder;
    });

    await recordAuditLog({
      req,
      action: 'order.update',
      resourceType: 'order',
      resourceId: updated.orderNumber,
      metadata: d,
    });

    res.json({ order: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update order.';
    res.status(400).json({ error: msg });
  }
});

// 6. Customers
adminRouter.get('/customers', requirePermission('customers:read'), async (_req, res) => {
  try {
    const [allProfiles, allOrders] = await Promise.all([
      db.select().from(profiles).where(ne(profiles.uid, 'admin-owner-session')).orderBy(desc(profiles.createdAt)),
      db.select().from(orders),
    ]);
    const list = allProfiles.map((p) => {
      const custOrders = allOrders.filter(
        (o) => o.profileId === p.id && o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded',
      );
      const totalSpentSar = custOrders.reduce((s, o) => s + Number(o.totalSar), 0);
      return {
        id: p.id,
        email: p.email,
        fullName: p.fullName,
        phone: p.phone,
        preferredLanguage: p.preferredLanguage,
        preferredCurrency: p.preferredCurrency,
        isActive: p.isActive,
        orderCount: custOrders.length,
        totalSpentSar: Math.round(totalSpentSar * 100) / 100,
        createdAt: p.createdAt,
      };
    });
    res.json({ customers: list });
  } catch (err) {
    console.error('Admin customers error:', err);
    res.status(500).json({ error: 'Unable to fetch customers.' });
  }
});

// 7. Discounts & Coupons
adminRouter.get('/coupons', requirePermission('coupons:write'), async (_req, res) => {
  const rows = await db.select().from(coupons).orderBy(desc(coupons.createdAt));
  res.json({ coupons: rows });
});

adminRouter.post('/coupons', requirePermission('coupons:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    code: z.string().min(3).max(40),
    discountType: z.enum(['percentage', 'fixed']),
    discountValue: z.number().positive(),
    minOrderSar: z.number().nonnegative().default(0),
    maxUses: z.number().int().positive().nullable().optional(),
    expiresAt: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coupon fields' });
    return;
  }

  try {
    const [created] = await db
      .insert(coupons)
      .values({
        code: parsed.data.code.trim().toUpperCase(),
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue.toFixed(2),
        minOrderSar: parsed.data.minOrderSar.toFixed(2),
        maxUses: parsed.data.maxUses ?? null,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
        isActive: true,
      })
      .returning();

    await recordAuditLog({ req, action: 'coupon.create', resourceType: 'coupon', resourceId: created.code });
    res.status(201).json({ coupon: created });
  } catch {
    res.status(400).json({ error: 'Coupon code already exists or is invalid.' });
  }
});

adminRouter.patch('/coupons/:id', requirePermission('coupons:write'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid coupon id or status' });
    return;
  }
  const [updated] = await db
    .update(coupons)
    .set({ isActive: parsed.data.isActive })
    .where(eq(coupons.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: 'Coupon not found.' });
    return;
  }

  await recordAuditLog({
    req,
    action: 'coupon.toggle',
    resourceType: 'coupon',
    resourceId: String(id),
    metadata: { isActive: parsed.data.isActive },
  });
  res.json({ coupon: updated });
});

// 8. Shipping Management
adminRouter.get('/shipping', requirePermission('shipping:write'), async (_req, res) => {
  const zones = await db.select().from(shippingZones).orderBy(shippingZones.id);
  res.json({ zones, carriers: getCarrierAdaptersStatus() });
});

adminRouter.patch('/shipping/:id', requirePermission('shipping:write'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    standardFeeSar: z.number().nonnegative().optional(),
    expressFeeSar: z.number().nonnegative().optional(),
    freeShippingThresholdSar: z.number().nonnegative().optional(),
    codAvailable: z.boolean().optional(),
    codFeeSar: z.number().nonnegative().optional(),
    carrierCode: z.enum(['aramex', 'smsa', 'dhl']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid shipping zone update' });
    return;
  }
  const d = parsed.data;
  const [updated] = await db
    .update(shippingZones)
    .set({
      ...(d.standardFeeSar !== undefined ? { standardFeeSar: d.standardFeeSar.toFixed(2) } : {}),
      ...(d.expressFeeSar !== undefined ? { expressFeeSar: d.expressFeeSar.toFixed(2) } : {}),
      ...(d.freeShippingThresholdSar !== undefined
        ? { freeShippingThresholdSar: d.freeShippingThresholdSar.toFixed(2) }
        : {}),
      ...(d.codAvailable !== undefined ? { codAvailable: d.codAvailable } : {}),
      ...(d.codFeeSar !== undefined ? { codFeeSar: d.codFeeSar.toFixed(2) } : {}),
      ...(d.carrierCode ? { carrierCode: d.carrierCode } : {}),
    })
    .where(eq(shippingZones.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: 'Shipping zone not found.' });
    return;
  }

  await recordAuditLog({ req, action: 'shipping.update_zone', resourceType: 'shipping_zone', resourceId: updated.countryCode, metadata: d });
  res.json({ zone: updated });
});

// 9. Payments, Accounting Ledger, Refunds & Reconciliation
adminRouter.get('/payments', requirePermission('payments:read'), async (_req, res) => {
  try {
    const ledgerData = await getAccountingPaymentsAndRefundsLedger();
    res.json({
      providers: getPaymentProvidersStatus(),
      transactions: ledgerData.ledger,
      ledger: ledgerData.ledger,
      refunds: ledgerData.refunds,
      webhookEvents: ledgerData.webhookEvents,
      reconciliationRuns: ledgerData.reconciliationRuns,
    });
  } catch (err) {
    console.error('Admin payments ledger error:', err);
    res.status(500).json({ error: 'Unable to load payment and refund ledger.' });
  }
});

adminRouter.post('/refunds', requirePermission('refunds:approve'), async (req: AuthRequest, res) => {
  const schema = z.object({
    orderNumber: z.string().min(4).max(40),
    requestedAmountCurrency: z.number().positive().optional(),
    reason: z.string().min(5).max(500),
    idempotencyKey: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid refund request fields' });
    return;
  }

  try {
    const result = await createRefundRequest({
      orderNumber: parsed.data.orderNumber,
      requestedAmountCurrency: parsed.data.requestedAmountCurrency,
      reason: parsed.data.reason,
      requestedByEmail: req.auth?.email ?? 'admin',
      requestedByProfileId: req.auth?.profileId ?? null,
      idempotencyKey: parsed.data.idempotencyKey,
      isAdminInitiated: true,
    });

    await recordAuditLog({
      req,
      action: 'refund.admin_create',
      resourceType: 'refund',
      resourceId: result.refund.refundNumber,
      metadata: {
        orderNumber: parsed.data.orderNumber,
        amount: result.refund.requestedAmountCurrency,
        currency: result.refund.currency,
      },
    });

    res.status(result.idempotentDuplicate ? 200 : 201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create refund request.' });
  }
});

adminRouter.post('/refunds/:id/review', requirePermission('refunds:approve'), async (req: AuthRequest, res) => {
  const refundId = Number(req.params.id);
  const schema = z.object({
    decision: z.enum(['under_review', 'approve', 'reject']),
    approvedAmountCurrency: z.number().positive().optional(),
    adminNote: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(refundId) || refundId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid refund review payload' });
    return;
  }

  try {
    const updated = await reviewRefundRequest({
      refundId,
      decision: parsed.data.decision,
      approvedAmountCurrency: parsed.data.approvedAmountCurrency,
      adminNote: parsed.data.adminNote,
      actorProfileId: req.auth?.profileId ?? null,
      actorEmail: req.auth?.email ?? 'admin',
    });

    await recordAuditLog({
      req,
      action: `refund.${parsed.data.decision}`,
      resourceType: 'refund',
      resourceId: updated.refundNumber,
      metadata: {
        status: updated.status,
        approvedAmount: updated.approvedAmountCurrency,
        adminNote: updated.adminNote,
      },
    });

    res.json({ refund: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to review refund request.' });
  }
});

adminRouter.post('/refunds/:id/execute', requirePermission('refunds:execute'), async (req: AuthRequest, res) => {
  const refundId = Number(req.params.id);
  if (!Number.isInteger(refundId) || refundId <= 0) {
    res.status(400).json({ error: 'Invalid refund id' });
    return;
  }

  try {
    const result = await executeRefundWithProvider({
      refundId,
      actorProfileId: req.auth?.profileId ?? null,
      actorEmail: req.auth?.email ?? 'admin',
    });

    await recordAuditLog({
      req,
      action: 'refund.execute',
      resourceType: 'refund',
      resourceId: result.refund.refundNumber,
      metadata: {
        status: result.refund.status,
        externalRefundRef: result.refund.externalRefundRef,
        providerStatus: result.refund.providerStatus,
      },
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to execute refund.' });
  }
});

adminRouter.post('/payments/reconcile', requirePermission('payments:reconcile'), async (req: AuthRequest, res) => {
  const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'all';
  try {
    const run = await runReconciliationWithProviders({
      providerFilter: provider as PaymentProviderCode | 'all',
      triggeredByEmail: req.auth?.email ?? 'admin',
    });

    await recordAuditLog({
      req,
      action: 'payment.reconcile',
      resourceType: 'reconciliation_run',
      resourceId: String(run.id),
      metadata: {
        provider: run.provider,
        checkedCount: run.checkedCount,
        matchedCount: run.matchedCount,
        mismatchCount: run.mismatchCount,
        underReviewCount: run.underReviewCount,
      },
    });

    res.json({ run });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to run reconciliation.' });
  }
});

// 10. CMS, Brand Settings, Homepage Sections, Newsletter
adminRouter.get('/cms', requirePermission('cms:write'), async (_req, res) => {
  const [pages, sections, subs, brandSetting] = await Promise.all([
    db.select().from(cmsPages).orderBy(cmsPages.id),
    db.select().from(homepageSections).orderBy(homepageSections.sortOrder),
    db.select().from(newsletters).orderBy(desc(newsletters.createdAt)).limit(100),
    db.select().from(siteSettings).where(eq(siteSettings.key, 'store_brand')),
  ]);
  res.json({
    pages,
    sections,
    newsletters: subs,
    brandSetting: brandSetting[0]?.valueJson ?? null,
  });
});

adminRouter.patch('/cms/pages/:slug', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    titleAr: z.string().min(2),
    titleEn: z.string().min(2),
    bodyAr: z.string().min(5),
    bodyEn: z.string().min(5),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid CMS page content' });
    return;
  }

  const [updated] = await db
    .update(cmsPages)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(cmsPages.slug, req.params.slug))
    .returning();

  if (!updated) {
    res.status(404).json({ error: 'CMS page not found' });
    return;
  }

  await recordAuditLog({ req, action: 'cms.update_page', resourceType: 'cms_page', resourceId: req.params.slug });
  res.json({ page: updated });
});

adminRouter.patch('/cms/brand', requirePermission('cms:write'), async (req: AuthRequest, res) => {
  const schema = z.object({
    nameAr: z.string().min(2).max(100),
    nameEn: z.string().min(2).max(100),
    taglineAr: z.string().max(200),
    taglineEn: z.string().max(200),
    supportEmail: z.string().email(),
    supportPhone: z.string().max(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid brand settings' });
    return;
  }

  const valueJson = { ...parsed.data };
  await db
    .insert(siteSettings)
    .values({ key: 'store_brand', valueJson })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: new Date() } });

  await recordAuditLog({ req, action: 'cms.update_brand', resourceType: 'site_settings', resourceId: 'store_brand' });
  res.json({ brand: valueJson });
});

// 11. Users & RBAC
adminRouter.get('/users', requirePermission('users:read'), async (_req, res) => {
  const [allProfiles, allRoles, assigned] = await Promise.all([
    db.select().from(profiles).orderBy(desc(profiles.createdAt)),
    db.select().from(roles),
    db
      .select({
        profileId: userRoles.profileId,
        roleSlug: roles.slug,
        roleId: roles.id,
      })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id)),
  ]);

  const usersWithRoles = allProfiles.map((p) => ({
    id: p.id,
    email: p.email,
    fullName: p.fullName,
    isActive: p.isActive,
    roles: assigned.filter((a) => a.profileId === p.id).map((a) => a.roleSlug),
  }));

  res.json({ users: usersWithRoles, availableRoles: allRoles });
});

adminRouter.post('/users/:id/role', requirePermission('users:write'), async (req: AuthRequest, res) => {
  const profileId = Number(req.params.id);
  const roleSlug = String(req.body?.roleSlug || '');
  if (!Number.isInteger(profileId) || profileId <= 0 || !roleSlug) {
    res.status(400).json({ error: 'Invalid profileId or roleSlug' });
    return;
  }

  try {
    await db.transaction(async (tx) => {
      const [targetProfile] = await tx.select().from(profiles).where(eq(profiles.id, profileId));
      if (!targetProfile) {
        throw new Error('NOT_FOUND:User profile not found');
      }

      const [role] = await tx.select().from(roles).where(eq(roles.slug, roleSlug));
      if (!role) {
        throw new Error('NOT_FOUND:Role not found');
      }

      if (roleSlug !== 'owner') {
        const [ownerRole] = await tx.select().from(roles).where(eq(roles.slug, 'owner'));
        if (ownerRole) {
          const allOwners = await tx
            .select({ profileId: userRoles.profileId })
            .from(userRoles)
            .where(eq(userRoles.roleId, ownerRole.id));
          const targetIsOwner = allOwners.some((o) => o.profileId === profileId);
          if (targetIsOwner && allOwners.length <= 1) {
            throw new Error('BAD_REQUEST:Cannot remove the last platform owner.');
          }
        }
      }

      await tx.delete(userRoles).where(eq(userRoles.profileId, profileId));
      await tx.insert(userRoles).values({
        profileId,
        roleId: role.id,
        assignedBy: req.auth?.email ?? 'admin',
      });
    });

    await recordAuditLog({
      req,
      action: 'user.assign_role',
      resourceType: 'user_role',
      resourceId: String(profileId),
      metadata: { roleSlug },
    });

    res.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update role.';
    if (msg.startsWith('NOT_FOUND:')) {
      res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
      return;
    }
    res.status(400).json({ error: msg.replace(/^BAD_REQUEST:/, '') });
  }
});

// 12. Reports & CSV Export + Audit Logs
adminRouter.get('/reports', requirePermission('reports:export'), async (req, res) => {
  try {
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));
    if (req.query['format'] === 'csv') {
      const header = 'order_number,country_code,city,currency,subtotal_sar,discount_sar,shipping_sar,tax_sar,total_sar,payment_method,payment_status,order_status,created_at\n';
      const rows = allOrders
        .map((o) =>
          [
            escapeCsvCell(o.orderNumber),
            escapeCsvCell(o.countryCode),
            escapeCsvCell(o.city),
            escapeCsvCell(o.currency),
            escapeCsvCell(o.subtotalSar),
            escapeCsvCell(o.discountSar),
            escapeCsvCell(o.shippingSar),
            escapeCsvCell(o.taxSar),
            escapeCsvCell(o.totalSar),
            escapeCsvCell(o.paymentMethod),
            escapeCsvCell(o.paymentStatus),
            escapeCsvCell(o.orderStatus),
            escapeCsvCell(o.createdAt.toISOString()),
          ].join(','),
        )
        .join('\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gcc-sales-report.csv"');
      res.send(header + rows);
      return;
    }

    const byCountry = new Map<string, { countryCode: string; orders: number; revenueSar: number }>();
    for (const o of allOrders) {
      if (o.orderStatus === 'cancelled' || o.orderStatus === 'refunded') continue;
      const entry = byCountry.get(o.countryCode) ?? { countryCode: o.countryCode, orders: 0, revenueSar: 0 };
      entry.orders += 1;
      entry.revenueSar += Number(o.totalSar);
      byCountry.set(o.countryCode, entry);
    }

    res.json({
      countrySales: Array.from(byCountry.values()),
      totalOrders: allOrders.length,
    });
  } catch (err) {
    console.error('Reports error:', err);
    res.status(500).json({ error: 'Unable to generate reports.' });
  }
});

adminRouter.get('/audit-logs', requirePermission('audit:read'), async (_req, res) => {
  const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
  res.json({ logs: rows });
});
