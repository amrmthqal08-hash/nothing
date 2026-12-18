import React, { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { formatCurrency, type AppLocale, type GccCurrencyCode } from '../../lib/currency';
import { t } from '../../lib/i18n';
import type { ProductDTO } from '../../types/store';

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1A1816] via-[#121110] to-[#0B0B0C] text-[#C9A96E]/80 p-6 text-center ${className}`}
      >
        <Sparkles className="w-6 h-6 mb-2 opacity-70" aria-hidden="true" />
        <span className="font-display text-sm tracking-wide text-[#E5DEC9]">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LuxuryButton({
  children,
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 py-2.5 px-5 text-sm font-medium transition-colors duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A96E] disabled:opacity-50 disabled:cursor-not-allowed';

  const styles =
    variant === 'primary'
      ? 'bg-[#C9A96E] text-[#0B0B0C] hover:bg-[#D8BA82]'
      : variant === 'secondary'
      ? 'border border-[#C9A96E]/40 text-[#F5F2EB] bg-transparent hover:border-[#C9A96E] hover:bg-[#C9A96E]/10'
      : 'text-[#D8D0C1] hover:text-[#F5F2EB] bg-transparent';

  return (
    <button className={`${base} ${styles} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function ProductCard({
  product,
  locale,
  currency,
  onOpen,
  onQuickAdd,
}: {
  product: ProductDTO;
  locale: AppLocale;
  currency: GccCurrencyCode;
  onOpen: (slug: string) => void;
  onQuickAdd: (product: ProductDTO) => void;
}) {
  const primaryImage = product.images.find((i) => i.isPrimary)?.url || product.images[0]?.url || '';
  const defaultVariant =
    product.variants.find((v) => v.volumeMl === 50) || product.variants[0];
  const effectiveSar = defaultVariant?.salePriceSar ?? defaultVariant?.priceSar ?? 0;
  const hasSale = defaultVariant?.salePriceSar !== null;
  const totalStock = product.variants.reduce((s, v) => s + v.availableStock, 0);

  const name = locale === 'ar' ? product.nameAr : product.nameEn;
  const brandName = locale === 'ar' ? product.brand.nameAr : product.brand.nameEn;
  const concentrationLabel = product.concentration.toUpperCase();

  return (
    <article className="group flex flex-col bg-[#121214] border border-[#24211D] transition-transform duration-200 hover:-translate-y-0.5">
      <button
        type="button"
        onClick={() => onOpen(product.slug)}
        aria-label={name}
        className="relative aspect-[4/3] w-full overflow-hidden bg-[#171614] text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A96E]"
      >
        <SafeImage
          src={primaryImage}
          alt={name}
          fallbackTitle={name}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      </button>

      <div className="flex flex-1 flex-col justify-between p-5 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#A39A8A]">
            <span className="truncate">{brandName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{concentrationLabel}</span>
            {totalStock <= 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D4847A]">{t(locale, 'outOfStock')}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpen(product.slug)}
            className="block text-start text-base font-semibold text-[#F5F2EB] hover:text-[#C9A96E] transition-colors"
          >
            {name}
          </button>

          <p className="text-xs text-[#B6AEA0] line-clamp-1">
            {locale === 'ar' ? product.subtitleAr : product.subtitleEn}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#221F1B]">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-sm font-medium text-[#F5F2EB]">
              {formatCurrency(effectiveSar, currency, locale)}
            </span>
            {hasSale && defaultVariant && (
              <span className="text-xs text-[#7D7568] line-through">
                {formatCurrency(defaultVariant.priceSar, currency, locale)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={totalStock <= 0}
            onClick={() => onQuickAdd(product)}
            className="px-3 py-1.5 text-xs font-medium border border-[#C9A96E]/50 text-[#C9A96E] hover:bg-[#C9A96E] hover:text-[#0B0B0C] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {t(locale, 'addToBag')}
          </button>
        </div>
      </div>
    </article>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="py-20 text-center text-sm text-[#A39A8A]" role="status">
      {label}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="border border-[#24211D] bg-[#121214] p-10 text-center max-w-lg mx-auto my-8 space-y-3">
      <h3 className="font-display text-xl text-[#F5F2EB]">{title}</h3>
      <p className="text-sm text-[#A39A8A] leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <div className="pt-2">
          <LuxuryButton onClick={onAction}>{actionLabel}</LuxuryButton>
        </div>
      )}
    </div>
  );
}

export function ToastRegion({
  toasts,
  onDismiss,
}: {
  toasts: Array<{ id: string; text: string; type: 'info' | 'success' | 'error' }>;
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-5 end-5 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center justify-between gap-3 px-4 py-3 text-sm border shadow-lg ${
            toast.type === 'error'
              ? 'bg-[#211314] border-[#8D413D] text-[#F4D5D2]'
              : toast.type === 'success'
              ? 'bg-[#161914] border-[#5D7250] text-[#E6EEDB]'
              : 'bg-[#161514] border-[#C9A96E]/40 text-[#F5F2EB]'
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === 'success' && <Check className="w-4 h-4 text-[#C9A96E] shrink-0" />}
            <span>{toast.text}</span>
          </span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="text-[#A39A8A] hover:text-[#F5F2EB] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
