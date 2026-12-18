import { convertFromSar, GCC_CURRENCIES, type GccCurrencyCode } from './currency';

export interface PricedLineInput {
  productId: number;
  variantId: number;
  unitPriceSar: number;
  salePriceSar: number | null;
  quantity: number;
  availableStock: number;
}

export interface CouponInput {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderSar: number;
  maxUses: number | null;
  usedCount: number;
  productId: number | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  isActive: boolean;
}

export interface ShippingZoneInput {
  countryCode: string;
  standardFeeSar: number;
  expressFeeSar: number;
  freeShippingThresholdSar: number;
  vatRatePercent: number;
  codAvailable: boolean;
  codFeeSar: number;
}

export interface OrderPricingRequest {
  lines: PricedLineInput[];
  zone: ShippingZoneInput;
  shippingMethod: 'standard' | 'express';
  paymentMethod: 'online' | 'cod';
  currency: GccCurrencyCode;
  coupon?: CouponInput | null;
  now?: Date;
}

export interface OrderPricingResult {
  subtotalSar: number;
  discountSar: number;
  shippingSar: number;
  codFeeSar: number;
  taxSar: number;
  totalSar: number;
  totalCurrency: number;
  exchangeRate: number;
  appliedCouponCode: string | null;
  couponError?: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function aggregateRequestedItems<T extends { variantId: number; quantity: number }>(
  items: T[],
  maxPerVariant = 25,
): Array<{ variantId: number; quantity: number }> {
  const totals = new Map<number, number>();
  for (const item of items) {
    if (!Number.isInteger(item.variantId) || item.variantId <= 0) {
      throw new Error('Invalid product variant.');
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error('Quantity must be a positive integer.');
    }
    const next = (totals.get(item.variantId) ?? 0) + item.quantity;
    if (next > maxPerVariant) {
      throw new Error(`Maximum ${maxPerVariant} units per fragrance size allowed.`);
    }
    totals.set(item.variantId, next);
  }
  return Array.from(totals.entries()).map(([variantId, quantity]) => ({ variantId, quantity }));
}

export function validateStockLines(lines: PricedLineInput[]): { ok: boolean; error?: string } {
  if (lines.length === 0) {
    return { ok: false, error: 'Cart is empty' };
  }
  const totalsByVariant = new Map<number, { quantity: number; availableStock: number }>();
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return { ok: false, error: 'Quantity must be a positive integer' };
    }
    const prev = totalsByVariant.get(line.variantId);
    const combinedQty = (prev?.quantity ?? 0) + line.quantity;
    const stock = prev ? Math.min(prev.availableStock, line.availableStock) : line.availableStock;
    if (combinedQty > stock) {
      return {
        ok: false,
        error: `Insufficient stock for variant ${line.variantId}: requested ${combinedQty}, available ${stock}`,
      };
    }
    totalsByVariant.set(line.variantId, { quantity: combinedQty, availableStock: stock });
  }
  return { ok: true };
}

export function evaluateCoupon(
  coupon: CouponInput,
  lines: PricedLineInput[],
  subtotalSar: number,
  now: Date = new Date(),
): { valid: boolean; discountSar: number; reason?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountSar: 0, reason: 'Coupon is inactive' };
  }
  if (coupon.startsAt && now < coupon.startsAt) {
    return { valid: false, discountSar: 0, reason: 'Coupon is not active yet' };
  }
  if (coupon.expiresAt && now > coupon.expiresAt) {
    return { valid: false, discountSar: 0, reason: 'Coupon has expired' };
  }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountSar: 0, reason: 'Coupon usage limit reached' };
  }
  if (subtotalSar < coupon.minOrderSar) {
    return {
      valid: false,
      discountSar: 0,
      reason: `Minimum order of ${coupon.minOrderSar} SAR required`,
    };
  }

  let eligibleAmountSar = subtotalSar;
  if (coupon.productId !== null) {
    eligibleAmountSar = lines
      .filter((l) => l.productId === coupon.productId)
      .reduce((sum, l) => {
        const effective = l.salePriceSar !== null ? l.salePriceSar : l.unitPriceSar;
        return sum + effective * l.quantity;
      }, 0);

    if (eligibleAmountSar <= 0) {
      return { valid: false, discountSar: 0, reason: 'Coupon does not apply to items in cart' };
    }
  }

  let discountSar = 0;
  if (coupon.discountType === 'percentage') {
    discountSar = round2((eligibleAmountSar * coupon.discountValue) / 100);
  } else {
    discountSar = round2(Math.min(eligibleAmountSar, coupon.discountValue));
  }

  discountSar = Math.min(discountSar, subtotalSar);
  return { valid: true, discountSar };
}

export function calculateOrderPricing(req: OrderPricingRequest): OrderPricingResult {
  const now = req.now ?? new Date();

  const subtotalSar = round2(
    req.lines.reduce((sum, l) => {
      const effective = l.salePriceSar !== null ? l.salePriceSar : l.unitPriceSar;
      return sum + effective * l.quantity;
    }, 0),
  );

  let discountSar = 0;
  let appliedCouponCode: string | null = null;
  let couponError: string | undefined;

  if (req.coupon) {
    const evalResult = evaluateCoupon(req.coupon, req.lines, subtotalSar, now);
    if (evalResult.valid) {
      discountSar = evalResult.discountSar;
      appliedCouponCode = req.coupon.code;
    } else {
      couponError = evalResult.reason;
    }
  }

  const netMerchandiseSar = round2(Math.max(0, subtotalSar - discountSar));

  let baseShippingSar =
    req.shippingMethod === 'express' ? req.zone.expressFeeSar : req.zone.standardFeeSar;
  if (
    req.shippingMethod === 'standard' &&
    req.zone.freeShippingThresholdSar > 0 &&
    netMerchandiseSar >= req.zone.freeShippingThresholdSar
  ) {
    baseShippingSar = 0;
  }

  const codFeeSar =
    req.paymentMethod === 'cod' && req.zone.codAvailable ? round2(req.zone.codFeeSar) : 0;

  const shippingSar = round2(baseShippingSar + codFeeSar);
  const taxableBaseSar = round2(netMerchandiseSar + shippingSar);
  const taxSar = round2((taxableBaseSar * req.zone.vatRatePercent) / 100);
  const totalSar = round2(taxableBaseSar + taxSar);

  const exchangeRate = GCC_CURRENCIES[req.currency].rateFromSar;
  const totalCurrency = convertFromSar(totalSar, req.currency);

  return {
    subtotalSar,
    discountSar,
    shippingSar,
    codFeeSar,
    taxSar,
    totalSar,
    totalCurrency,
    exchangeRate,
    appliedCouponCode,
    couponError,
  };
}
