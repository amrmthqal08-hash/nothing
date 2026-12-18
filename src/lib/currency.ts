export type SupportedCurrencyCode = 'EGP' | 'SAR' | 'AED' | 'KWD' | 'QAR' | 'BHD' | 'OMR';
export type SupportedCountryCode = 'EG' | 'SA' | 'AE' | 'KW' | 'QA' | 'BH' | 'OM';
export type GccCurrencyCode = SupportedCurrencyCode;
export type GccCountryCode = SupportedCountryCode;
export type AppLocale = 'ar' | 'en';

export interface CurrencyConfig {
  code: SupportedCurrencyCode;
  rateFromSar: number;
  decimals: number;
  symbolEn: string;
  symbolAr: string;
  countryCode: SupportedCountryCode;
  countryNameEn: string;
  countryNameAr: string;
}

export const GCC_CURRENCIES: Record<SupportedCurrencyCode, CurrencyConfig> = {
  EGP: {
    code: 'EGP',
    rateFromSar: 13.2,
    decimals: 2,
    symbolEn: 'EGP',
    symbolAr: 'ج.م',
    countryCode: 'EG',
    countryNameEn: 'Egypt',
    countryNameAr: 'مصر',
  },
  SAR: {
    code: 'SAR',
    rateFromSar: 1.0,
    decimals: 2,
    symbolEn: 'SAR',
    symbolAr: 'ر.س',
    countryCode: 'SA',
    countryNameEn: 'Saudi Arabia',
    countryNameAr: 'المملكة العربية السعودية',
  },
  AED: {
    code: 'AED',
    rateFromSar: 0.9793,
    decimals: 2,
    symbolEn: 'AED',
    symbolAr: 'د.إ',
    countryCode: 'AE',
    countryNameEn: 'United Arab Emirates',
    countryNameAr: 'الإمارات العربية المتحدة',
  },
  KWD: {
    code: 'KWD',
    rateFromSar: 0.0818,
    decimals: 3,
    symbolEn: 'KWD',
    symbolAr: 'د.ك',
    countryCode: 'KW',
    countryNameEn: 'Kuwait',
    countryNameAr: 'الكويت',
  },
  QAR: {
    code: 'QAR',
    rateFromSar: 0.9707,
    decimals: 2,
    symbolEn: 'QAR',
    symbolAr: 'ر.ق',
    countryCode: 'QA',
    countryNameEn: 'Qatar',
    countryNameAr: 'قطر',
  },
  BHD: {
    code: 'BHD',
    rateFromSar: 0.1005,
    decimals: 3,
    symbolEn: 'BHD',
    symbolAr: 'د.ب',
    countryCode: 'BH',
    countryNameEn: 'Bahrain',
    countryNameAr: 'البحرين',
  },
  OMR: {
    code: 'OMR',
    rateFromSar: 0.1026,
    decimals: 3,
    symbolEn: 'OMR',
    symbolAr: 'ر.ع',
    countryCode: 'OM',
    countryNameEn: 'Oman',
    countryNameAr: 'عُمان',
  },
};

export function isSupportedCurrency(code: string): code is SupportedCurrencyCode {
  return Object.prototype.hasOwnProperty.call(GCC_CURRENCIES, code);
}

export function isSupportedCountry(code: string): code is SupportedCountryCode {
  return ['EG', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM'].includes(code);
}

export function roundCurrencyAmount(amount: number, currency: SupportedCurrencyCode): number {
  const decimals = GCC_CURRENCIES[currency].decimals;
  const factor = Math.pow(10, decimals);
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

export function convertFromSar(amountSar: number, currency: SupportedCurrencyCode): number {
  const cfg = GCC_CURRENCIES[currency];
  return roundCurrencyAmount(amountSar * cfg.rateFromSar, currency);
}

export function formatCurrency(
  amountSar: number,
  currency: SupportedCurrencyCode,
  locale: AppLocale,
): string {
  const cfg = GCC_CURRENCIES[currency];
  const converted = convertFromSar(amountSar, currency);
  const formattedNumber = converted.toLocaleString('en-US', {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });
  return locale === 'ar' ? `${formattedNumber} ${cfg.symbolAr}` : `${cfg.symbolEn} ${formattedNumber}`;
}

export function formatExactCurrency(
  amountCurrency: number,
  currency: SupportedCurrencyCode,
  locale: AppLocale,
): string {
  const cfg = GCC_CURRENCIES[currency] ?? GCC_CURRENCIES.SAR;
  const rounded = roundCurrencyAmount(amountCurrency, cfg.code);
  const formattedNumber = rounded.toLocaleString('en-US', {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });
  return locale === 'ar' ? `${formattedNumber} ${cfg.symbolAr}` : `${cfg.symbolEn} ${formattedNumber}`;
}
