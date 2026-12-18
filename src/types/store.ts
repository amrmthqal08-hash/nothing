import type { GccCountryCode, GccCurrencyCode } from '../lib/currency';
import type { PaymentMethodCapability, PaymentProviderCode, RefundStatus } from '../lib/payments/types';

export interface ProductVariantDTO {
  id: number;
  sku: string;
  volumeMl: number;
  labelAr: string;
  labelEn: string;
  priceSar: number;
  salePriceSar: number | null;
  availableStock: number;
  lowStockThreshold: number;
  isActive: boolean;
}

export interface ProductNoteDTO {
  noteId: number;
  slug: string;
  nameAr: string;
  nameEn: string;
  pyramidLevel: 'top' | 'heart' | 'base';
}

export interface ProductDTO {
  id: number;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  subtitleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  gender: string;
  originStyle: string;
  concentration: string;
  longevityTextAr: string;
  longevityTextEn: string;
  sillageTextAr: string;
  sillageTextEn: string;
  occasionTags: string;
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  isExclusive: boolean;
  isPublished: boolean;
  brand: { id: number; slug: string; nameAr: string; nameEn: string; originCountry: string };
  category: { id: number; slug: string; nameAr: string; nameEn: string };
  family: { id: number; slug: string; nameAr: string; nameEn: string; accentHex: string };
  images: Array<{ id: number; url: string; altAr: string; altEn: string; isPrimary: boolean; sortOrder: number }>;
  variants: ProductVariantDTO[];
  notes: ProductNoteDTO[];
  ratingAvg: number | null;
  reviewCount: number;
}

export interface ShippingZoneDTO {
  id: number;
  countryCode: GccCountryCode;
  countryNameAr: string;
  countryNameEn: string;
  cities: string[];
  standardFeeSar: number;
  expressFeeSar: number;
  freeShippingThresholdSar: number;
  vatRatePercent: number;
  estimatedStandardDays: string;
  estimatedExpressDays: string;
  codAvailable: boolean;
  codFeeSar: number;
  carrierCode: string;
}

export interface PaymentProviderDTO {
  code: PaymentProviderCode;
  priority: number;
  nameEn: string;
  nameAr: string;
  merchantCountry: string;
  supportedCountries: string[];
  supportedCurrencies: string[];
  enabledMethods: PaymentMethodCapability[];
  configured: boolean;
  environment: 'sandbox' | 'live' | 'unconfigured';
  requiredEnvVars: string[];
  supportsRefunds: boolean;
  supportsPartialRefunds: boolean;
  hostedCheckoutOnly: boolean;
  noteAr: string;
  noteEn: string;
}

export interface OrderRefundSummaryDTO {
  refundNumber: string;
  refundType: 'full' | 'partial' | string;
  status: RefundStatus;
  requestedAmountCurrency: number;
  approvedAmountCurrency: number | null;
  refundedAmountCurrency: number;
  currency: string;
  reason: string;
  externalRefundRef: string;
  createdAt: string;
  confirmedAt: string | null;
}

export interface OrderPaymentSummaryDTO {
  provider: string;
  status: string;
  transactionReference: string;
  amountCurrency: number;
  refundedAmountCurrency: number;
  refundableRemaining: number;
  availableAfterPending: number;
  currency: string;
  method: string;
  paymentMethodDetail?: string;
  canRequestRefund: boolean;
}

export interface CmsPageDTO {
  id: number;
  slug: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
}

export interface BrandSettingDTO {
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  taglineEn: string;
  supportEmail: string;
  supportPhone: string;
}

export interface StoreBootstrapDTO {
  settings: {
    store_brand?: BrandSettingDTO;
    promo_banner?: { enabled: boolean; textAr: string; textEn: string };
  };
  shippingZones: ShippingZoneDTO[];
  categories: Array<{ id: number; slug: string; nameAr: string; nameEn: string; imageUrl: string }>;
  brands: Array<{ id: number; slug: string; nameAr: string; nameEn: string; originCountry: string; descriptionAr: string; descriptionEn: string }>;
  families: Array<{ id: number; slug: string; nameAr: string; nameEn: string; descriptionAr: string; descriptionEn: string }>;
  notes: Array<{ id: number; slug: string; nameAr: string; nameEn: string; familyId: number | null }>;
  homepageSections: Array<{
    id: number;
    slug: string;
    type: string;
    titleAr: string;
    titleEn: string;
    subtitleAr: string;
    subtitleEn: string;
    ctaTextAr: string;
    ctaTextEn: string;
    ctaHref: string;
    imageUrl: string;
  }>;
  cmsPages: CmsPageDTO[];
  paymentProviders: PaymentProviderDTO[];
}

export interface CartItemLocal {
  productId: number;
  productSlug: string;
  variantId: number;
  sku: string;
  nameAr: string;
  nameEn: string;
  volumeMl: number;
  priceSar: number;
  salePriceSar: number | null;
  imageUrl: string;
  quantity: number;
  maxStock: number;
}

export type AppRoute =
  | { name: 'home' }
  | { name: 'catalog'; filter?: { category?: string; brand?: string; family?: string; gender?: string; originStyle?: string; q?: string } }
  | { name: 'product'; slug: string }
  | { name: 'quiz' }
  | { name: 'checkout' }
  | { name: 'checkoutConfirm'; orderNumber?: string; provider?: string; token?: string }
  | { name: 'track' }
  | { name: 'account' }
  | { name: 'page'; slug: string }
  | { name: 'admin' };

export interface StoreStatePreferences {
  locale: 'ar' | 'en';
  currency: GccCurrencyCode;
}
