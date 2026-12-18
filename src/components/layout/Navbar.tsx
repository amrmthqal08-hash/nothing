import React, { useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { GCC_CURRENCIES, type GccCurrencyCode } from '../../lib/currency';
import { t } from '../../lib/i18n';

export function Navbar() {
  const {
    locale,
    setLocale,
    currency,
    setCurrency,
    bootstrap,
    route,
    navigate,
    cart,
    setCartOpen,
    account,
    adminSessionEmail,
  } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const canAccessAdmin = Boolean(adminSessionEmail) || Boolean(account?.isAdmin);

  const brandName =
    locale === 'ar'
      ? bootstrap?.settings?.store_brand?.nameAr || 'دار العريق للعطور'
      : bootstrap?.settings?.store_brand?.nameEn || 'Maison Al-Areeq';

  const bagCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const navItems: Array<{ label: string; target: () => void; active: boolean }> = [
    { label: t(locale, 'navHome'), target: () => navigate({ name: 'home' }), active: route.name === 'home' },
    { label: t(locale, 'navCatalog'), target: () => navigate({ name: 'catalog' }), active: route.name === 'catalog' || route.name === 'product' },
    { label: t(locale, 'navQuiz'), target: () => navigate({ name: 'quiz' }), active: route.name === 'quiz' },
    { label: t(locale, 'navTrack'), target: () => navigate({ name: 'track' }), active: route.name === 'track' },
    { label: t(locale, 'navAccount'), target: () => navigate({ name: 'account' }), active: route.name === 'account' },
  ];

  return (
    <div className="sticky top-0 z-40 bg-[#0B0B0C]/95 backdrop-blur-md border-b border-[#24211D]">
      {/* Slim Utility Strip (<= 34px) */}
      <div className="border-b border-[#1D1B18] bg-[#101012]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-8 flex items-center justify-between text-xs text-[#A39A8A]">
          <p className="truncate hidden sm:block">
            {locale === 'ar'
              ? bootstrap?.settings?.promo_banner?.textAr || 'شحن مبرد لجميع دول مجلس التعاون الخليجي'
              : bootstrap?.settings?.promo_banner?.textEn || 'Climate-controlled dispatch across all 6 GCC nations'}
          </p>

          <div className="flex items-center gap-4 ms-auto">
            <label className="flex items-center gap-1.5">
              <span className="sr-only">Currency</span>
              <select
                aria-label={locale === 'ar' ? 'اختر العملة الخليجية' : 'Select GCC Currency'}
                value={currency}
                onChange={(e) => setCurrency(e.target.value as GccCurrencyCode)}
                className="bg-transparent text-xs text-[#E5DEC9] focus:outline-none cursor-pointer font-mono-tabular"
              >
                {Object.keys(GCC_CURRENCIES).map((code) => (
                  <option key={code} value={code} className="bg-[#121214] text-[#F5F2EB]">
                    {code}
                  </option>
                ))}
              </select>
            </label>

            <span className="text-[#34302A]" aria-hidden="true">|</span>

            <button
              type="button"
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              className="text-xs text-[#E5DEC9] hover:text-[#C9A96E] transition-colors whitespace-nowrap shrink-0"
            >
              {locale === 'ar' ? 'English' : 'العربية'}
            </button>

            {canAccessAdmin && (
              <>
                <span className="text-[#34302A]" aria-hidden="true">|</span>

                <button
                  type="button"
                  onClick={() => navigate({ name: 'admin' })}
                  className="text-xs text-[#A39A8A] hover:text-[#C9A96E] transition-colors whitespace-nowrap shrink-0"
                >
                  {t(locale, 'navAdmin')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate({ name: 'home' });
          }}
          className="font-display text-xl sm:text-2xl font-semibold tracking-wide text-[#F5F2EB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A96E]"
        >
          {brandName}
        </a>

        {/* Zone 2: 4-5 Concise Single-Line Navigation Links */}
        <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.target}
              className={`text-sm transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b ${
                item.active
                  ? 'text-[#C9A96E] border-[#C9A96E]'
                  : 'text-[#D0C8B8] border-transparent hover:text-[#F5F2EB] hover:border-[#C9A96E]/50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary Action + Mobile Menu Trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={locale === 'ar' ? `حقيبة التسوق (${bagCount})` : `Shopping bag (${bagCount})`}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#C9A96E] text-[#0B0B0C] hover:bg-[#D8BA82] transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>{t(locale, 'bag')}</span>
            <span className="font-mono-tabular">({bagCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label={locale === 'ar' ? 'القائمة' : 'Toggle menu'}
            className="md:hidden p-2 text-[#F5F2EB] hover:text-[#C9A96E]"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden border-t border-[#24211D] bg-[#101012] px-4 py-4 flex flex-col gap-3"
        >
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                item.target();
                setMobileOpen(false);
              }}
              className={`text-start py-2 text-sm ${
                item.active ? 'text-[#C9A96E] font-medium' : 'text-[#D0C8B8]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
