import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. profiles
export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull().default(''),
    phone: text('phone').notNull().default(''),
    preferredLanguage: text('preferred_language').notNull().default('ar'),
    preferredCurrency: text('preferred_currency').notNull().default('SAR'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_profiles_email').on(t.email)],
);

// 2. roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // owner, admin, product_manager, order_manager, support, analyst, customer
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. permissions
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // e.g., products:write, orders:read, reports:export
  resource: text('resource').notNull(),
  action: text('action').notNull(),
  description: text('description').notNull().default(''),
});

// role_permissions mapping for explicit RBAC
export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (t) => [uniqueIndex('uq_role_permission').on(t.roleId, t.permissionId)],
);

// 4. user_roles
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    assignedBy: text('assigned_by').notNull().default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_user_role').on(t.profileId, t.roleId)],
);

// 5. categories
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  descriptionAr: text('description_ar').notNull().default(''),
  descriptionEn: text('description_en').notNull().default(''),
  parentId: integer('parent_id'),
  imageUrl: text('image_url').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. brands
export const brands = pgTable('brands', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  originCountry: text('origin_country').notNull().default(''),
  descriptionAr: text('description_ar').notNull().default(''),
  descriptionEn: text('description_en').notNull().default(''),
  logoUrl: text('logo_url').notNull().default(''),
  isFeatured: boolean('is_featured').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. fragrance_families
export const fragranceFamilies = pgTable('fragrance_families', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  descriptionAr: text('description_ar').notNull().default(''),
  descriptionEn: text('description_en').notNull().default(''),
  accentHex: text('accent_hex').notNull().default('#C9A96E'),
});

// 11. fragrance_notes
export const fragranceNotes = pgTable('fragrance_notes', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  familyId: integer('family_id').references(() => fragranceFamilies.id, { onDelete: 'set null' }),
});

// 7. products
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    brandId: integer('brand_id')
      .references(() => brands.id, { onDelete: 'restrict' })
      .notNull(),
    categoryId: integer('category_id')
      .references(() => categories.id, { onDelete: 'restrict' })
      .notNull(),
    familyId: integer('family_id')
      .references(() => fragranceFamilies.id, { onDelete: 'restrict' })
      .notNull(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    subtitleAr: text('subtitle_ar').notNull().default(''),
    subtitleEn: text('subtitle_en').notNull().default(''),
    descriptionAr: text('description_ar').notNull(),
    descriptionEn: text('description_en').notNull(),
    gender: text('gender').notNull().default('unisex'), // men | women | unisex
    originStyle: text('origin_style').notNull().default('oriental'), // oriental | french | fusion
    concentration: text('concentration').notNull().default('extrait'), // extrait | edp | edt | oil
    longevityTextAr: text('longevity_text_ar').notNull().default(''),
    longevityTextEn: text('longevity_text_en').notNull().default(''),
    sillageTextAr: text('sillage_text_ar').notNull().default(''),
    sillageTextEn: text('sillage_text_en').notNull().default(''),
    occasionTags: text('occasion_tags').notNull().default('evening,formal'),
    isFeatured: boolean('is_featured').notNull().default(false),
    isBestseller: boolean('is_bestseller').notNull().default(false),
    isNewArrival: boolean('is_new_arrival').notNull().default(false),
    isExclusive: boolean('is_exclusive').notNull().default(false),
    isPublished: boolean('is_published').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_products_brand').on(t.brandId),
    index('idx_products_category').on(t.categoryId),
    index('idx_products_family').on(t.familyId),
    index('idx_products_published').on(t.isPublished),
  ],
);

// 8. product_images
export const productImages = pgTable(
  'product_images',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    altAr: text('alt_ar').notNull().default(''),
    altEn: text('alt_en').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [index('idx_product_images_product').on(t.productId)],
);

// 9. product_variants
export const productVariants = pgTable(
  'product_variants',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    sku: text('sku').notNull().unique(),
    volumeMl: integer('volume_ml').notNull(),
    labelAr: text('label_ar').notNull(),
    labelEn: text('label_en').notNull(),
    priceSar: numeric('price_sar', { precision: 12, scale: 2 }).notNull(),
    salePriceSar: numeric('sale_price_sar', { precision: 12, scale: 2 }),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [index('idx_variants_product').on(t.productId)],
);

// 12. product_notes
export const productNotes = pgTable(
  'product_notes',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    noteId: integer('note_id')
      .references(() => fragranceNotes.id, { onDelete: 'cascade' })
      .notNull(),
    pyramidLevel: text('pyramid_level').notNull(), // top | heart | base
    intensity: integer('intensity').notNull().default(3),
  },
  (t) => [uniqueIndex('uq_product_note_level').on(t.productId, t.noteId, t.pyramidLevel)],
);

// 13. inventory
export const inventory = pgTable('inventory', {
  id: serial('id').primaryKey(),
  variantId: integer('variant_id')
    .references(() => productVariants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  quantityOnHand: integer('quantity_on_hand').notNull().default(0),
  reservedQuantity: integer('reserved_quantity').notNull().default(0),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 14. inventory_movements
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .references(() => productVariants.id, { onDelete: 'cascade' })
      .notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    referenceType: text('reference_type').notNull().default('manual'),
    referenceId: text('reference_id').notNull().default(''),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_inv_movements_variant').on(t.variantId)],
);

// 15. addresses
export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull().default('Home'),
    recipientName: text('recipient_name').notNull(),
    phone: text('phone').notNull(),
    countryCode: text('country_code').notNull(), // SA | AE | KW | QA | BH | OM
    city: text('city').notNull(),
    district: text('district').notNull().default(''),
    street: text('street').notNull(),
    postalCode: text('postal_code').notNull().default(''),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_addresses_profile').on(t.profileId)],
);

// 16. carts
export const carts = pgTable(
  'carts',
  {
    id: serial('id').primaryKey(),
    sessionToken: text('session_token').notNull().unique(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    currency: text('currency').notNull().default('SAR'),
    couponCode: text('coupon_code'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_carts_profile').on(t.profileId)],
);

// 17. cart_items
export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    cartId: integer('cart_id')
      .references(() => carts.id, { onDelete: 'cascade' })
      .notNull(),
    variantId: integer('variant_id')
      .references(() => productVariants.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_cart_variant').on(t.cartId, t.variantId)],
);

// 24. coupons (declared before coupon_redemptions)
export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull().default('percentage'), // percentage | fixed
  discountValue: numeric('discount_value', { precision: 12, scale: 2 }).notNull(),
  minOrderSar: numeric('min_order_sar', { precision: 12, scale: 2 }).notNull().default('0'),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. orders
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    guestEmail: text('guest_email').notNull(),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone').notNull(),
    countryCode: text('country_code').notNull(),
    city: text('city').notNull(),
    shippingAddress: text('shipping_address').notNull(),
    postalCode: text('postal_code').notNull().default(''),
    deliveryLat: numeric('delivery_lat', { precision: 10, scale: 7 }),
    deliveryLng: numeric('delivery_lng', { precision: 10, scale: 7 }),
    currency: text('currency').notNull().default('SAR'),
    exchangeRate: numeric('exchange_rate', { precision: 10, scale: 6 }).notNull().default('1.000000'),
    subtotalSar: numeric('subtotal_sar', { precision: 12, scale: 2 }).notNull(),
    discountSar: numeric('discount_sar', { precision: 12, scale: 2 }).notNull().default('0'),
    shippingSar: numeric('shipping_sar', { precision: 12, scale: 2 }).notNull().default('0'),
    taxSar: numeric('tax_sar', { precision: 12, scale: 2 }).notNull().default('0'),
    totalSar: numeric('total_sar', { precision: 12, scale: 2 }).notNull(),
    totalCurrency: numeric('total_currency', { precision: 12, scale: 3 }).notNull(),
    couponCode: text('coupon_code'),
    paymentMethod: text('payment_method').notNull(), // online | cod
    paymentProvider: text('payment_provider').notNull().default('cod'), // cod | tap | moyasar | hyperpay | checkout
    paymentStatus: text('payment_status').notNull().default('pending'), // pending | cod_pending_confirmation | paid | failed | refunded
    orderStatus: text('order_status').notNull().default('pending'), // pending | confirmed | processing | shipped | delivered | cancelled | refunded
    shippingMethodCode: text('shipping_method_code').notNull().default('standard'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_orders_profile').on(t.profileId),
    index('idx_orders_status').on(t.orderStatus),
    index('idx_orders_country').on(t.countryCode),
    index('idx_orders_created').on(t.createdAt),
  ],
);

// 19. order_items
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'restrict' })
      .notNull(),
    variantId: integer('variant_id')
      .references(() => productVariants.id, { onDelete: 'restrict' })
      .notNull(),
    sku: text('sku').notNull(),
    productNameAr: text('product_name_ar').notNull(),
    productNameEn: text('product_name_en').notNull(),
    volumeMl: integer('volume_ml').notNull(),
    quantity: integer('quantity').notNull(),
    unitPriceSar: numeric('unit_price_sar', { precision: 12, scale: 2 }).notNull(),
    lineTotalSar: numeric('line_total_sar', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('idx_order_items_order').on(t.orderId)],
);

// 20. payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(),
    providerSessionId: text('provider_session_id').notNull().default(''),
    transactionReference: text('transaction_reference').notNull().default(''),
    idempotencyKey: text('idempotency_key'),
    providerStatus: text('provider_status').notNull().default(''),
    paymentMethodDetail: text('payment_method_detail').notNull().default(''),
    amountCurrency: numeric('amount_currency', { precision: 12, scale: 3 }).notNull(),
    refundedAmountCurrency: numeric('refunded_amount_currency', { precision: 12, scale: 3 }).notNull().default('0'),
    gatewayFeeCurrency: numeric('gateway_fee_currency', { precision: 12, scale: 3 }).notNull().default('0'),
    currency: text('currency').notNull(),
    status: text('status').notNull().default('pending'),
    failureReason: text('failure_reason').notNull().default(''),
    reconciliationStatus: text('reconciliation_status').notNull().default('unverified'),
    lastVerifiedAt: timestamp('last_verified_at'),
    confirmedAt: timestamp('confirmed_at'),
    method: text('method').notNull(), // online | cod
    rawSummary: jsonb('raw_summary'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_payments_order').on(t.orderId),
    index('idx_payments_idempotency').on(t.idempotencyKey),
  ],
);

// 21. payment_events
export const paymentEvents = pgTable(
  'payment_events',
  {
    id: serial('id').primaryKey(),
    paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalEventId: text('external_event_id').notNull().unique(),
    eventType: text('event_type').notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    payloadSummary: jsonb('payload_summary'),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
  },
  (t) => [index('idx_payment_events_payment').on(t.paymentId)],
);

// 21b. refunds (independent financial refund ledger & workflow)
export const refunds = pgTable(
  'refunds',
  {
    id: serial('id').primaryKey(),
    refundNumber: text('refund_number').notNull().unique(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    paymentId: integer('payment_id')
      .references(() => payments.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(),
    refundType: text('refund_type').notNull().default('full'), // full | partial
    status: text('status').notNull().default('refund_requested'),
    // refund_requested | refund_under_review | refund_approved | refund_processing | refund_succeeded | refund_failed | refund_rejected
    requestedAmountCurrency: numeric('requested_amount_currency', { precision: 12, scale: 3 }).notNull(),
    approvedAmountCurrency: numeric('approved_amount_currency', { precision: 12, scale: 3 }),
    refundedAmountCurrency: numeric('refunded_amount_currency', { precision: 12, scale: 3 }).notNull().default('0'),
    currency: text('currency').notNull(),
    reason: text('reason').notNull(),
    adminNote: text('admin_note').notNull().default(''),
    requestedByEmail: text('requested_by_email').notNull(),
    requestedByProfileId: integer('requested_by_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedByProfileId: integer('reviewed_by_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedByEmail: text('reviewed_by_email'),
    executedByProfileId: integer('executed_by_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    executedByEmail: text('executed_by_email'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    originalTransactionRef: text('original_transaction_ref').notNull().default(''),
    externalRefundRef: text('external_refund_ref').notNull().default(''),
    gatewayFeeCurrency: numeric('gateway_fee_currency', { precision: 12, scale: 3 }).notNull().default('0'),
    providerStatus: text('provider_status').notNull().default(''),
    failureReason: text('failure_reason').notNull().default(''),
    reconciliationStatus: text('reconciliation_status').notNull().default('pending'),
    reviewedAt: timestamp('reviewed_at'),
    executedAt: timestamp('executed_at'),
    confirmedAt: timestamp('confirmed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_refunds_order').on(t.orderId),
    index('idx_refunds_payment').on(t.paymentId),
    index('idx_refunds_status').on(t.status),
  ],
);

// 21c. reconciliation_runs
export const reconciliationRuns = pgTable('reconciliation_runs', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull().default('all'),
  checkedCount: integer('checked_count').notNull().default(0),
  matchedCount: integer('matched_count').notNull().default(0),
  mismatchCount: integer('mismatch_count').notNull().default(0),
  underReviewCount: integer('under_review_count').notNull().default(0),
  detailsJson: jsonb('details_json'),
  triggeredByEmail: text('triggered_by_email').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 22. shipments
export const shipments = pgTable(
  'shipments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    carrierCode: text('carrier_code').notNull().default('aramex'),
    carrierName: text('carrier_name').notNull().default('Aramex GCC'),
    trackingNumber: text('tracking_number').notNull().default(''),
    status: text('status').notNull().default('preparing'), // preparing | dispatched | in_transit | out_for_delivery | delivered | cancelled
    estimatedDays: text('estimated_days').notNull().default('2-4'),
    shippedAt: timestamp('shipped_at'),
    deliveredAt: timestamp('delivered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_shipments_order').on(t.orderId)],
);

// 23. shipment_events
export const shipmentEvents = pgTable(
  'shipment_events',
  {
    id: serial('id').primaryKey(),
    shipmentId: integer('shipment_id')
      .references(() => shipments.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull(),
    location: text('location').notNull().default(''),
    descriptionAr: text('description_ar').notNull(),
    descriptionEn: text('description_en').notNull(),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  },
  (t) => [index('idx_shipment_events_shipment').on(t.shipmentId)],
);

// 25. coupon_redemptions
export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: serial('id').primaryKey(),
    couponId: integer('coupon_id')
      .references(() => coupons.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    discountSar: numeric('discount_sar', { precision: 12, scale: 2 }).notNull(),
    redeemedAt: timestamp('redeemed_at').defaultNow().notNull(),
  },
  (t) => [index('idx_coupon_redemptions_coupon').on(t.couponId)],
);

// 26. reviews
export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    rating: integer('rating').notNull(),
    title: text('title').notNull(),
    comment: text('comment').notNull(),
    isVerifiedPurchase: boolean('is_verified_purchase').notNull().default(false),
    isApproved: boolean('is_approved').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_reviews_product').on(t.productId)],
);

// 27. wishlists
export const wishlists = pgTable('wishlists', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 28. wishlist_items
export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: serial('id').primaryKey(),
    wishlistId: integer('wishlist_id')
      .references(() => wishlists.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_wishlist_product').on(t.wishlistId, t.productId)],
);

// 29. loyalty_accounts
export const loyaltyAccounts = pgTable('loyalty_accounts', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  pointsBalance: integer('points_balance').notNull().default(0),
  lifetimePoints: integer('lifetime_points').notNull().default(0),
  tier: text('tier').notNull().default('Amber'), // Amber | Saffron | Royal Oud
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 30. loyalty_transactions
export const loyaltyTransactions = pgTable(
  'loyalty_transactions',
  {
    id: serial('id').primaryKey(),
    accountId: integer('account_id')
      .references(() => loyaltyAccounts.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    pointsDelta: integer('points_delta').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_loyalty_tx_account').on(t.accountId)],
);

// 31. newsletters
export const newsletters = pgTable('newsletters', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  language: text('language').notNull().default('ar'),
  consentGiven: boolean('consent_given').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 32. site_settings
export const siteSettings = pgTable('site_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: jsonb('value_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 33. homepage_sections
export const homepageSections = pgTable('homepage_sections', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  type: text('type').notNull(), // hero | banner | editorial | collection_spotlight
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  subtitleAr: text('subtitle_ar').notNull().default(''),
  subtitleEn: text('subtitle_en').notNull().default(''),
  ctaTextAr: text('cta_text_ar').notNull().default(''),
  ctaTextEn: text('cta_text_en').notNull().default(''),
  ctaHref: text('cta_href').notNull().default('/catalog'),
  imageUrl: text('image_url').notNull().default(''),
  configJson: jsonb('config_json'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
});

// 34. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull().default(''),
    metadataJson: jsonb('metadata_json'),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_audit_created').on(t.createdAt)],
);

// Normalized GCC Shipping Zones & Rates + Editable CMS Pages
export const shippingZones = pgTable('shipping_zones', {
  id: serial('id').primaryKey(),
  countryCode: text('country_code').notNull().unique(), // SA, AE, KW, QA, BH, OM
  countryNameAr: text('country_name_ar').notNull(),
  countryNameEn: text('country_name_en').notNull(),
  citiesJson: jsonb('cities_json').notNull(), // array of supported cities
  standardFeeSar: numeric('standard_fee_sar', { precision: 12, scale: 2 }).notNull(),
  expressFeeSar: numeric('express_fee_sar', { precision: 12, scale: 2 }).notNull(),
  freeShippingThresholdSar: numeric('free_shipping_threshold_sar', { precision: 12, scale: 2 }).notNull(),
  vatRatePercent: numeric('vat_rate_percent', { precision: 5, scale: 2 }).notNull().default('15.00'),
  estimatedStandardDays: text('estimated_standard_days').notNull().default('2-4'),
  estimatedExpressDays: text('estimated_express_days').notNull().default('1-2'),
  codAvailable: boolean('cod_available').notNull().default(true),
  codFeeSar: numeric('cod_fee_sar', { precision: 12, scale: 2 }).notNull().default('0'),
  carrierCode: text('carrier_code').notNull().default('aramex'),
  isActive: boolean('is_active').notNull().default(true),
});

export const cmsPages = pgTable('cms_pages', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // about, contact, faq, shipping-policy, returns, privacy, terms
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  bodyAr: text('body_ar').notNull(),
  bodyEn: text('body_en').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const uploadedImages = pgTable('uploaded_images', {
  id: serial('id').primaryKey(),
  mimeType: text('mime_type').notNull(),
  dataBase64: text('data_base64').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdByProfileId: integer('created_by_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
