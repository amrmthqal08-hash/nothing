import React, { useEffect, useMemo, useState } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatCurrency } from '../../lib/currency';
import { t } from '../../lib/i18n';
import { EmptyState, ProductCard } from '../ui/LuxuryUi';

const PAGE_SIZE = 9;

export function CatalogView({
  initialFilter,
}: {
  initialFilter?: { category?: string; brand?: string; family?: string; gender?: string; originStyle?: string; q?: string };
}) {
  const { locale, currency, bootstrap, products, navigate, addToCart } = useStore();

  const [query, setQuery] = useState(initialFilter?.q ?? '');
  const [category, setCategory] = useState(initialFilter?.category ?? '');
  const [brand, setBrand] = useState(initialFilter?.brand ?? '');
  const [family, setFamily] = useState(initialFilter?.family ?? '');
  const [gender, setGender] = useState(initialFilter?.gender ?? '');
  const [originStyle, setOriginStyle] = useState(initialFilter?.originStyle ?? '');
  const [concentration, setConcentration] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [onSaleOnly, setOnSaleOnly] = useState(false);
  const [maxPriceSar, setMaxPriceSar] = useState<number>(1500);
  const [sort, setSort] = useState<'featured' | 'price_asc' | 'price_desc' | 'newest' | 'bestseller'>('featured');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setQuery(initialFilter?.q ?? '');
    setCategory(initialFilter?.category ?? '');
    setBrand(initialFilter?.brand ?? '');
    setFamily(initialFilter?.family ?? '');
    setGender(initialFilter?.gender ?? '');
    setOriginStyle(initialFilter?.originStyle ?? '');
    setPage(1);
  }, [
    initialFilter?.q,
    initialFilter?.category,
    initialFilter?.brand,
    initialFilter?.family,
    initialFilter?.gender,
    initialFilter?.originStyle,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = products.filter((p) => {
      if (category && p.category.slug !== category) return false;
      if (brand && p.brand.slug !== brand) return false;
      if (family && p.family.slug !== family) return false;
      if (gender && p.gender !== gender) return false;
      if (originStyle && p.originStyle !== originStyle) return false;
      if (concentration && p.concentration !== concentration) return false;

      const totalStock = p.variants.reduce((s, v) => s + v.availableStock, 0);
      if (inStockOnly && totalStock <= 0) return false;

      if (onSaleOnly && !p.variants.some((v) => v.salePriceSar !== null)) return false;

      const minVar =
        p.variants.length > 0
          ? p.variants.reduce((m, v) => Math.min(m, v.salePriceSar ?? v.priceSar), Infinity)
          : 0;
      if (minVar > maxPriceSar) return false;

      if (q) {
        const hay = [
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
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const minP = (p: (typeof list)[number]) =>
      p.variants.length > 0 ? Math.min(...p.variants.map((v) => v.salePriceSar ?? v.priceSar)) : 0;

    if (sort === 'price_asc') list = [...list].sort((a, b) => minP(a) - minP(b));
    else if (sort === 'price_desc') list = [...list].sort((a, b) => minP(b) - minP(a));
    else if (sort === 'newest') list = [...list].sort((a, b) => Number(b.isNewArrival) - Number(a.isNewArrival));
    else if (sort === 'bestseller') list = [...list].sort((a, b) => Number(b.isBestseller) - Number(a.isBestseller));

    return list;
  }, [products, query, category, brand, family, gender, originStyle, concentration, inStockOnly, onSaleOnly, maxPriceSar, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );

  function resetFilters() {
    setQuery('');
    setCategory('');
    setBrand('');
    setFamily('');
    setGender('');
    setOriginStyle('');
    setConcentration('');
    setInStockOnly(false);
    setOnSaleOnly(false);
    setMaxPriceSar(1500);
    setSort('featured');
    setPage(1);
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#24211D] pb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
            {t(locale, 'navCatalog')}
          </h1>
          <p className="text-sm text-[#A39A8A] mt-1 tabular-nums">
            {locale === 'ar' ? `عرض ${filtered.length} عطر` : `Showing ${filtered.length} fragrances`}
          </p>
        </div>

        {/* Instant Search */}
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-[#8D8477] absolute top-3 start-3.5 pointer-events-none" />
          <label htmlFor="catalog-search" className="sr-only">
            {t(locale, 'searchPlaceholder')}
          </label>
          <input
            id="catalog-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t(locale, 'searchPlaceholder')}
            className="w-full bg-[#121214] border border-[#2C2822] ps-10 pe-4 py-2.5 text-sm text-[#F5F2EB] placeholder:text-[#7D7568] focus:outline-none focus:border-[#C9A96E]"
          />
        </div>
      </div>

      {/* Filters Toolbar */}
      <section aria-label="Catalog Filters" className="bg-[#121214] border border-[#24211D] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-[#C9A96E]">
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{locale === 'ar' ? 'تصفية المجموعة' : 'Filter Collection'}</span>
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs text-[#A39A8A] hover:text-[#F5F2EB] underline"
          >
            {locale === 'ar' ? 'إعادة ضبط' : 'Reset'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <select
            aria-label="Category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'كل التصنيفات' : 'All Categories'}</option>
            {(bootstrap?.categories ?? []).map((c) => (
              <option key={c.id} value={c.slug}>{locale === 'ar' ? c.nameAr : c.nameEn}</option>
            ))}
          </select>

          <select
            aria-label="Brand"
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'كل الدور' : 'All Houses'}</option>
            {(bootstrap?.brands ?? []).map((b) => (
              <option key={b.id} value={b.slug}>{locale === 'ar' ? b.nameAr : b.nameEn}</option>
            ))}
          </select>

          <select
            aria-label="Family"
            value={family}
            onChange={(e) => {
              setFamily(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'العائلة العطرية' : 'Fragrance Family'}</option>
            {(bootstrap?.families ?? []).map((f) => (
              <option key={f.id} value={f.slug}>{locale === 'ar' ? f.nameAr : f.nameEn}</option>
            ))}
          </select>

          <select
            aria-label="Gender"
            value={gender}
            onChange={(e) => {
              setGender(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'الجنس' : 'All Genders'}</option>
            <option value="men">{t(locale, 'men')}</option>
            <option value="women">{t(locale, 'women')}</option>
            <option value="unisex">{t(locale, 'unisex')}</option>
          </select>

          <select
            aria-label="Origin Style"
            value={originStyle}
            onChange={(e) => {
              setOriginStyle(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'الطابع العطري' : 'All Styles'}</option>
            <option value="oriental">{t(locale, 'oriental')}</option>
            <option value="french">{t(locale, 'french')}</option>
            <option value="fusion">{locale === 'ar' ? 'شرقي فرنسي' : 'Fusion'}</option>
          </select>

          <select
            aria-label="Concentration"
            value={concentration}
            onChange={(e) => {
              setConcentration(e.target.value);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="">{locale === 'ar' ? 'التركيز' : 'All Concentrations'}</option>
            <option value="extrait">Extrait de Parfum</option>
            <option value="edp">Eau de Parfum</option>
            <option value="edt">Eau de Toilette</option>
            <option value="oil">Pure Perfume Oil</option>
          </select>

          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as typeof sort);
              setPage(1);
            }}
            className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
          >
            <option value="featured">{locale === 'ar' ? 'المختارة أولاً' : 'Featured'}</option>
            <option value="bestseller">{locale === 'ar' ? 'الأكثر مبيعاً' : 'Bestsellers'}</option>
            <option value="newest">{locale === 'ar' ? 'وصل حديثاً' : 'Newest'}</option>
            <option value="price_asc">{locale === 'ar' ? 'السعر: الأقل للأعلى' : 'Price: Low to High'}</option>
            <option value="price_desc">{locale === 'ar' ? 'السعر: الأعلى للأقل' : 'Price: High to Low'}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#1E1C19] text-xs text-[#D0C8B8]">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  setInStockOnly(e.target.checked);
                  setPage(1);
                }}
                className="accent-[#C9A96E]"
              />
              <span>{locale === 'ar' ? 'المتوفر فقط' : 'In Stock Only'}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onSaleOnly}
                onChange={(e) => {
                  setOnSaleOnly(e.target.checked);
                  setPage(1);
                }}
                className="accent-[#C9A96E]"
              />
              <span>{locale === 'ar' ? 'العروض الخاصة' : 'On Sale'}</span>
            </label>
          </div>

          <label className="flex items-center gap-3 tabular-nums">
            <span>
              {locale === 'ar'
                ? `الحد الأقصى للسعر: ${formatCurrency(maxPriceSar, currency, locale)}`
                : `Max price: ${formatCurrency(maxPriceSar, currency, locale)}`}
            </span>
            <input
              type="range"
              min={300}
              max={1500}
              step={50}
              value={maxPriceSar}
              onChange={(e) => {
                setMaxPriceSar(Number(e.target.value));
                setPage(1);
              }}
              className="accent-[#C9A96E]"
            />
          </label>
        </div>
      </section>

      {filtered.length === 0 ? (
        <EmptyState
          title={locale === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching fragrances'}
          description={
            locale === 'ar'
              ? 'جرّب تعديل خيارات التصفية أو مسح البحث لعرض جميع العطور.'
              : 'Try adjusting your filters or clearing your search query.'
          }
          actionLabel={locale === 'ar' ? 'عرض جميع العطور' : 'Reset Filters'}
          onAction={resetFilters}
        />
      ) : (
        <div className="space-y-10">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {paginated.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                locale={locale}
                currency={currency}
                onOpen={(slug) => navigate({ name: 'product', slug })}
                onQuickAdd={(p) => {
                  const v = p.variants.find((x) => x.isActive && x.volumeMl === 50) || p.variants.find((x) => x.isActive) || p.variants[0];
                  if (v) addToCart(p, v, 1, false);
                }}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav aria-label="Catalog pagination" className="flex items-center justify-center gap-4 pt-4 border-t border-[#24211D]">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-4 py-2 text-xs border border-[#2C2822] text-[#D0C8B8] hover:border-[#C9A96E] disabled:opacity-40"
              >
                {locale === 'ar' ? 'السابق' : 'Previous'}
              </button>
              <span className="text-xs text-[#A39A8A] tabular-nums">
                {locale === 'ar' ? `صفحة ${safePage} من ${totalPages}` : `Page ${safePage} of ${totalPages}`}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-4 py-2 text-xs border border-[#2C2822] text-[#D0C8B8] hover:border-[#C9A96E] disabled:opacity-40"
              >
                {locale === 'ar' ? 'التالي' : 'Next'}
              </button>
            </nav>
          )}
        </div>
      )}
    </main>
  );
}
