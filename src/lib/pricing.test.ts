import test from 'node:test';
import assert from 'node:assert/strict';
import { convertFromSar, formatCurrency } from './currency';
import { calculateOrderPricing, validateStockLines, type ShippingZoneInput, type CouponInput } from './pricing';
import { hasPermission, expandPermissionsForRoles } from './rbac';
import { rankQuizRecommendations } from './quiz';

const SA_ZONE: ShippingZoneInput = {
  countryCode: 'SA',
  standardFeeSar: 35,
  expressFeeSar: 65,
  freeShippingThresholdSar: 600,
  vatRatePercent: 15,
  codAvailable: true,
  codFeeSar: 20,
};

const KW_ZONE: ShippingZoneInput = {
  countryCode: 'KW',
  standardFeeSar: 55,
  expressFeeSar: 95,
  freeShippingThresholdSar: 900,
  vatRatePercent: 0,
  codAvailable: true,
  codFeeSar: 25,
};

test('GCC currency conversion respects 3 decimal places for KWD/BHD/OMR and 2 for SAR', () => {
  assert.equal(convertFromSar(1000, 'SAR'), 1000);
  assert.equal(convertFromSar(1000, 'KWD'), 81.8);
  assert.equal(formatCurrency(1000, 'KWD', 'en'), 'KWD 81.800');
  assert.equal(formatCurrency(500, 'SAR', 'ar'), '500.00 ر.س');
});

test('Order pricing calculates sale price, percentage coupon, free standard shipping, and Saudi 15% VAT', () => {
  const coupon: CouponInput = {
    code: 'MAISON10',
    discountType: 'percentage',
    discountValue: 10,
    minOrderSar: 400,
    maxUses: 100,
    usedCount: 5,
    productId: null,
    startsAt: null,
    expiresAt: null,
    isActive: true,
  };

  const result = calculateOrderPricing({
    lines: [
      { productId: 1, variantId: 10, unitPriceSar: 850, salePriceSar: 750, quantity: 1, availableStock: 12 },
    ],
    zone: SA_ZONE,
    shippingMethod: 'standard',
    paymentMethod: 'online',
    currency: 'SAR',
    coupon,
  });

  // subtotal 750, 10% discount = 75 -> net 675 >= 600 threshold -> free shipping (0) -> 15% VAT = 101.25 -> total 776.25
  assert.equal(result.subtotalSar, 750);
  assert.equal(result.discountSar, 75);
  assert.equal(result.shippingSar, 0);
  assert.equal(result.taxSar, 101.25);
  assert.equal(result.totalSar, 776.25);
  assert.equal(result.appliedCouponCode, 'MAISON10');
});

test('Kuwait COD order applies 0% VAT, COD fee, standard shipping below threshold, and KWD conversion', () => {
  const result = calculateOrderPricing({
    lines: [
      { productId: 2, variantId: 20, unitPriceSar: 500, salePriceSar: null, quantity: 1, availableStock: 4 },
    ],
    zone: KW_ZONE,
    shippingMethod: 'standard',
    paymentMethod: 'cod',
    currency: 'KWD',
    coupon: null,
  });

  // subtotal 500, shipping 55 + COD 25 = 80, VAT 0% = 0, total 580 SAR
  assert.equal(result.subtotalSar, 500);
  assert.equal(result.codFeeSar, 25);
  assert.equal(result.shippingSar, 80);
  assert.equal(result.taxSar, 0);
  assert.equal(result.totalSar, 580);
  assert.equal(result.totalCurrency, convertFromSar(580, 'KWD'));
});

test('Stock validation blocks overselling and invalid quantities', () => {
  assert.equal(
    validateStockLines([
      { productId: 1, variantId: 1, unitPriceSar: 300, salePriceSar: null, quantity: 5, availableStock: 3 },
    ]).ok,
    false,
  );
  assert.equal(
    validateStockLines([
      { productId: 1, variantId: 1, unitPriceSar: 300, salePriceSar: null, quantity: 2, availableStock: 3 },
    ]).ok,
    true,
  );
});

test('RBAC permission check enforces least privilege', () => {
  const pmPerms = expandPermissionsForRoles(['product_manager']);
  assert.equal(hasPermission(pmPerms, 'products:write'), true);
  assert.equal(hasPermission(pmPerms, 'orders:write'), false);

  const ownerPerms = expandPermissionsForRoles(['owner']);
  assert.equal(hasPermission(ownerPerms, 'audit:read'), true);
});

test('Fragrance quiz ranks in-stock matching families and notes highest', () => {
  const ranked = rankQuizRecommendations(
    [
      {
        id: 1,
        slug: 'oud-imperial',
        familySlug: 'oud-woody',
        gender: 'unisex',
        originStyle: 'oriental',
        occasionTags: 'evening,wedding',
        noteSlugs: ['cambodian-oud', 'saffron', 'ambergris'],
        minPriceSar: 790,
        inStock: true,
      },
      {
        id: 2,
        slug: 'neroli-blanc',
        familySlug: 'citrus-neroli',
        gender: 'women',
        originStyle: 'french',
        occasionTags: 'daytime,office',
        noteSlugs: ['bergamot', 'calabrian-neroli'],
        minPriceSar: 520,
        inStock: true,
      },
      {
        id: 3,
        slug: 'sold-out-oud',
        familySlug: 'oud-woody',
        gender: 'unisex',
        originStyle: 'oriental',
        occasionTags: 'evening',
        noteSlugs: ['cambodian-oud'],
        minPriceSar: 400,
        inStock: false,
      },
    ],
    {
      familySlug: 'oud-woody',
      preferredNoteSlugs: ['cambodian-oud', 'saffron'],
      gender: 'unisex',
      occasion: 'evening',
      maxBudgetSar: 900,
      originStyle: 'oriental',
    },
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].product.slug, 'oud-imperial');
});

test('Security helpers verify scrypt passcodes, HMAC admin tokens, webhook signatures, and safe URLs', async () => {
  const {
    hashSecret,
    verifySecret,
    signAdminSessionToken,
    verifyAdminSessionToken,
    verifyHmacSignature,
    isSafeHttpUrl,
  } = await import('./security');
  const crypto = await import('node:crypto');

  const stored = hashSecret('MaisonOwner2026!');
  assert.equal(verifySecret('MaisonOwner2026!', stored), true);
  assert.equal(verifySecret('WrongPassword', stored), false);

  const token = signAdminSessionToken({ sub: 'u1', email: 'owner@al-areeq.local', roles: ['owner'] }, 120);
  const payload = verifyAdminSessionToken(token);
  assert.equal(payload?.email, 'owner@al-areeq.local');
  assert.equal(verifyAdminSessionToken(`${token}tamper`), null);

  const expired = signAdminSessionToken({ sub: 'u1', email: 'owner@al-areeq.local', roles: ['owner'] }, -10);
  assert.equal(verifyAdminSessionToken(expired), null);

  const body = JSON.stringify({ id: 'evt_1', status: 'CAPTURED' });
  const sig = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');
  assert.equal(verifyHmacSignature(body, sig, 'whsec_test'), true);
  assert.equal(verifyHmacSignature(body, sig, 'wrong_secret'), false);

  assert.equal(isSafeHttpUrl('https://cdn.maisonalareeq.com/bottle.jpg'), true);
  assert.equal(isSafeHttpUrl('/src/assets/images/hero.jpg'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('//untrusted-host.net/x.js'), false);
});

test('Expired or exhausted coupons reject discounting and populate couponError', () => {
  const exhausted: CouponInput = {
    code: 'LIMITED',
    discountType: 'fixed',
    discountValue: 50,
    minOrderSar: 100,
    maxUses: 10,
    usedCount: 10,
    productId: null,
    startsAt: null,
    expiresAt: null,
    isActive: true,
  };

  const res = calculateOrderPricing({
    lines: [{ productId: 1, variantId: 1, unitPriceSar: 500, salePriceSar: null, quantity: 1, availableStock: 5 }],
    zone: SA_ZONE,
    shippingMethod: 'standard',
    paymentMethod: 'online',
    currency: 'SAR',
    coupon: exhausted,
  });

  assert.equal(res.discountSar, 0);
  assert.equal(res.appliedCouponCode, null);
  assert.equal(res.couponError, 'Coupon usage limit reached');
});

test('Duplicate variant lines are aggregated before stock validation and CSV/string security helpers work', async () => {
  const { aggregateRequestedItems } = await import('./pricing');
  const { escapeCsvCell, safeCompareString } = await import('./security');

  const aggregated = aggregateRequestedItems([
    { variantId: 7, quantity: 3 },
    { variantId: 7, quantity: 4 },
  ]);
  assert.deepEqual(aggregated, [{ variantId: 7, quantity: 7 }]);

  assert.equal(
    validateStockLines([
      { productId: 1, variantId: 7, unitPriceSar: 400, salePriceSar: null, quantity: 4, availableStock: 6 },
      { productId: 1, variantId: 7, unitPriceSar: 400, salePriceSar: null, quantity: 4, availableStock: 6 },
    ]).ok,
    false,
  );

  assert.equal(safeCompareString('secret-pass', 'secret-pass'), true);
  assert.equal(safeCompareString('secret-pass', 'secret-fail'), false);
  assert.equal(safeCompareString('short', 'longer-secret'), false);

  assert.equal(escapeCsvCell('=cmd|calc'), '"\'=cmd|calc"');
  assert.equal(escapeCsvCell('Riyadh "Center"'), '"Riyadh ""Center"""');
});

test('Magic-byte image detector accepts JPEG/PNG/WebP and rejects SVG/script payloads', async () => {
  const { detectImageMimeFromBuffer } = await import('./security');

  const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const webpBuf = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'binary');
  const svgBuf = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');

  assert.equal(detectImageMimeFromBuffer(jpegBuf), 'image/jpeg');
  assert.equal(detectImageMimeFromBuffer(pngBuf), 'image/png');
  assert.equal(detectImageMimeFromBuffer(webpBuf), 'image/webp');
  assert.equal(detectImageMimeFromBuffer(svgBuf), null);
});

