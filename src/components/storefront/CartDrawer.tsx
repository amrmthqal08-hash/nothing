import React from 'react';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatCurrency } from '../../lib/currency';
import { t } from '../../lib/i18n';
import { LuxuryButton, SafeImage } from '../ui/LuxuryUi';

export function CartDrawer() {
  const {
    locale,
    currency,
    cart,
    cartOpen,
    setCartOpen,
    updateCartQuantity,
    removeFromCart,
    navigate,
  } = useStore();

  if (!cartOpen) return null;

  const subtotalSar = cart.reduce(
    (sum, item) => sum + (item.salePriceSar ?? item.priceSar) * item.quantity,
    0,
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70" role="dialog" aria-modal="true" aria-label="Shopping Bag">
      <div className="w-full max-w-md bg-[#101012] border-s border-[#24211D] h-full flex flex-col">
        <div className="px-6 py-5 border-b border-[#24211D] flex items-center justify-between">
          <h2 className="font-display text-2xl text-[#F5F2EB]">{t(locale, 'bag')}</h2>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close bag"
            className="p-2 text-[#A39A8A] hover:text-[#F5F2EB]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {cart.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <p className="text-sm text-[#A39A8A]">{t(locale, 'emptyBag')}</p>
              <LuxuryButton
                variant="secondary"
                onClick={() => {
                  setCartOpen(false);
                  navigate({ name: 'catalog' });
                }}
              >
                {t(locale, 'browseScents')}
              </LuxuryButton>
            </div>
          ) : (
            cart.map((item) => {
              const unitSar = item.salePriceSar ?? item.priceSar;
              return (
                <div
                  key={item.variantId}
                  className="flex gap-4 pb-4 border-b border-[#1E1C19]"
                >
                  <div className="w-20 h-20 shrink-0 border border-[#24211D] overflow-hidden bg-[#161513]">
                    <SafeImage
                      src={item.imageUrl}
                      alt={locale === 'ar' ? item.nameAr : item.nameEn}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCartOpen(false);
                          navigate({ name: 'product', slug: item.productSlug });
                        }}
                        className="text-sm font-medium text-[#F5F2EB] hover:text-[#C9A96E] text-start truncate"
                      >
                        {locale === 'ar' ? item.nameAr : item.nameEn}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${item.nameEn}`}
                        onClick={() => removeFromCart(item.variantId)}
                        className="text-[#7D7568] hover:text-[#D4847A] shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-xs text-[#8D8477] font-mono-tabular">
                      {item.volumeMl} ml · {item.sku}
                    </div>
                    <div className="flex items-center justify-between pt-2">
                      <div className="inline-flex items-center border border-[#2C2822]">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() => updateCartQuantity(item.variantId, item.quantity - 1)}
                          className="p-1.5 text-[#D0C8B8] hover:text-[#F5F2EB]"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-3 text-xs font-mono-tabular">{item.quantity}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => updateCartQuantity(item.variantId, item.quantity + 1)}
                          className="p-1.5 text-[#D0C8B8] hover:text-[#F5F2EB]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="text-sm font-medium text-[#F5F2EB] tabular-nums">
                        {formatCurrency(unitSar * item.quantity, currency, locale)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {cart.length > 0 && (
          <div className="p-6 border-t border-[#24211D] bg-[#0B0B0C] space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#A39A8A]">{t(locale, 'subtotal')}</span>
              <span className="text-base font-semibold text-[#F5F2EB] tabular-nums">
                {formatCurrency(subtotalSar, currency, locale)}
              </span>
            </div>
            <p className="text-xs text-[#7D7568]">
              {locale === 'ar'
                ? 'يتم احتساب الشحن والضرائب والخصومات بدقة عند إتمام الطلب.'
                : 'Shipping, VAT, and promo codes are calculated on the server at checkout.'}
            </p>
            <LuxuryButton
              className="w-full"
              onClick={() => {
                setCartOpen(false);
                navigate({ name: 'checkout' });
              }}
            >
              {t(locale, 'proceedCheckout')}
            </LuxuryButton>
          </div>
        )}
      </div>
    </div>
  );
}
