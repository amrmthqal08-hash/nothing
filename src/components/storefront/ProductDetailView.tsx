import React, { useEffect, useState } from 'react';
import { Heart, Minus, Plus, Star } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatCurrency } from '../../lib/currency';
import { t } from '../../lib/i18n';
import { authFetch } from '../../lib/firebase';
import type { ProductDTO } from '../../types/store';
import { LoadingBlock, LuxuryButton, ProductCard, SafeImage } from '../ui/LuxuryUi';

interface ReviewRow {
  id: number;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export function ProductDetailView({ slug }: { slug: string }) {
  const {
    locale,
    currency,
    navigate,
    addToCart,
    wishlistIds,
    toggleWishlist,
    firebaseUser,
    pushToast,
  } = useStore();

  const [product, setProduct] = useState<ProductDTO | null>(null);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [related, setRelated] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedVariantId, setSelectedVariantId] = useState<number>(0);
  const [quantity, setQuantity] = useState<number>(1);
  const [activeImgIdx, setActiveImgIdx] = useState(0);

  const [revRating, setRevRating] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/products/${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Not found'))))
      .then((data: { product: ProductDTO; reviews: ReviewRow[]; related: ProductDTO[] }) => {
        if (cancelled) return;
        setProduct(data.product);
        setReviews(data.reviews);
        setRelated(data.related);
        const activeVars = data.product.variants.filter((v) => v.isActive);
        const pool = activeVars.length > 0 ? activeVars : data.product.variants;
        const defVar = pool.find((v) => v.volumeMl === 50) || pool[0];
        setSelectedVariantId(defVar?.id ?? 0);
        setQuantity(1);
        setActiveImgIdx(0);
      })
      .catch(() => {
        if (!cancelled) setProduct(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) return <LoadingBlock label={t(locale, 'loading')} />;
  if (!product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-3xl text-[#F5F2EB]">
          {locale === 'ar' ? 'العطر غير موجود' : 'Fragrance not found'}
        </h1>
        <LuxuryButton onClick={() => navigate({ name: 'catalog' })}>
          {t(locale, 'browseScents')}
        </LuxuryButton>
      </div>
    );
  }

  const activeVariants = product.variants.filter((v) => v.isActive);
  const variants = activeVariants.length > 0 ? activeVariants : product.variants;
  const selectedVariant =
    variants.find((v) => v.id === selectedVariantId) || variants[0] || null;
  const isWished = wishlistIds.includes(product.id);
  const effectiveSar = selectedVariant ? (selectedVariant.salePriceSar ?? selectedVariant.priceSar) : 0;
  const maxSelectableQty = selectedVariant ? Math.max(1, Math.min(selectedVariant.availableStock, 25)) : 1;
  const safeQty = Math.min(quantity, maxSelectableQty);
  const activeImage = product.images[activeImgIdx] || product.images[0];

  const topNotes = product.notes.filter((n) => n.pyramidLevel === 'top');
  const heartNotes = product.notes.filter((n) => n.pyramidLevel === 'heart');
  const baseNotes = product.notes.filter((n) => n.pyramidLevel === 'base');

  async function handleReviewSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!product || !revTitle.trim() || !revComment.trim()) return;
    setSubmittingReview(true);
    try {
      const res = await authFetch('/api/account/reviews', {
        method: 'POST',
        body: JSON.stringify({
          productId: product.id,
          rating: revRating,
          title: revTitle.trim(),
          comment: revComment.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not submit review');
      setReviews((prev) => [json.review, ...prev]);
      setRevTitle('');
      setRevComment('');
      pushToast(locale === 'ar' ? 'شكراً لمشاركة تقييمك' : 'Review submitted', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Review error', 'error');
    } finally {
      setSubmittingReview(false);
    }
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-20">
      {/* Main Contiguous Purchase Module */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        {/* Left: Sticky Gallery */}
        <div className="lg:col-span-7 space-y-4 lg:sticky lg:top-28">
          <div className="aspect-[4/3] w-full overflow-hidden border border-[#24211D] bg-[#121214]">
            <SafeImage
              src={activeImage?.url || ''}
              alt={locale === 'ar' ? product.nameAr : product.nameEn}
              className="w-full h-full object-cover"
            />
          </div>
          {product.images.length > 1 && (
            <div className="flex gap-3">
              {product.images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setActiveImgIdx(idx)}
                  className={`w-24 aspect-[4/3] overflow-hidden border transition-colors ${
                    idx === activeImgIdx ? 'border-[#C9A96E]' : 'border-[#24211D] opacity-70 hover:opacity-100'
                  }`}
                >
                  <SafeImage src={img.url} alt={img.altEn} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Contiguous Purchase Details */}
        <div className="lg:col-span-5 space-y-6 bg-[#121214] border border-[#24211D] p-6 sm:p-8">
          <div className="space-y-2 border-b border-[#24211D] pb-5">
            <div className="flex items-center gap-2 text-xs text-[#C9A96E]">
              <span>{locale === 'ar' ? product.brand.nameAr : product.brand.nameEn}</span>
              <span aria-hidden="true">·</span>
              <span>{locale === 'ar' ? product.family.nameAr : product.family.nameEn}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{product.concentration.toUpperCase()}</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
              {locale === 'ar' ? product.nameAr : product.nameEn}
            </h1>
            <p className="text-sm text-[#B6AEA0]">
              {locale === 'ar' ? product.subtitleAr : product.subtitleEn}
            </p>
          </div>

          {!selectedVariant ? (
            <div className="py-4 border-y border-[#24211D] text-sm text-[#A39A8A]">
              {locale === 'ar' ? 'لا توجد مقاسات متاحة حالياً لهذا الإصدار.' : 'No variants are currently available for this creation.'}
            </div>
          ) : (
            <>
              {/* Variant Selector (30ml, 50ml, 100ml) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[#A39A8A]">
                  <span>{locale === 'ar' ? 'اختر السعة' : 'Select Volume'}</span>
                  <span className="font-mono-tabular">SKU: {selectedVariant.sku}</span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {variants.map((v) => {
                    const active = v.id === selectedVariant.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setQuantity(1);
                        }}
                        className={`p-3 border text-center transition-colors ${
                          active
                            ? 'border-[#C9A96E] bg-[#C9A96E]/10 text-[#F5F2EB]'
                            : 'border-[#2C2822] bg-[#0B0B0C] text-[#A39A8A] hover:border-[#6E675C]'
                        }`}
                      >
                        <div className="text-sm font-medium font-mono-tabular">{v.volumeMl} ml</div>
                        <div className="text-xs mt-1 tabular-nums">
                          {formatCurrency(v.salePriceSar ?? v.priceSar, currency, locale)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Price & Availability */}
              <div className="flex items-center justify-between py-3 border-y border-[#24211D]">
                <div className="flex items-baseline gap-3 tabular-nums">
                  <span className="text-2xl font-semibold text-[#F5F2EB]">
                    {formatCurrency(effectiveSar, currency, locale)}
                  </span>
                  {selectedVariant.salePriceSar !== null && (
                    <span className="text-sm text-[#7D7568] line-through">
                      {formatCurrency(selectedVariant.priceSar, currency, locale)}
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#B6AEA0] tabular-nums">
                  {selectedVariant.availableStock <= 0
                    ? t(locale, 'outOfStock')
                    : selectedVariant.availableStock <= selectedVariant.lowStockThreshold
                    ? `${t(locale, 'lowStock')} (${selectedVariant.availableStock})`
                    : `${t(locale, 'inStock')} (${selectedVariant.availableStock})`}
                </span>
              </div>

              {/* Primary Actions & Quantity */}
              <div className="flex flex-wrap items-stretch gap-3">
                <div className="inline-flex items-center border border-[#2C2822] bg-[#0B0B0C]">
                  <button
                    type="button"
                    aria-label={locale === 'ar' ? 'إنقاص الكمية' : 'Decrease quantity'}
                    disabled={safeQty <= 1 || selectedVariant.availableStock <= 0}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="px-3 py-2.5 text-[#D0C8B8] hover:text-[#F5F2EB] disabled:opacity-40"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-3 text-xs font-mono-tabular text-[#F5F2EB] tabular-nums">{safeQty}</span>
                  <button
                    type="button"
                    aria-label={locale === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
                    disabled={safeQty >= maxSelectableQty || selectedVariant.availableStock <= 0}
                    onClick={() => setQuantity((q) => Math.min(maxSelectableQty, q + 1))}
                    className="px-3 py-2.5 text-[#D0C8B8] hover:text-[#F5F2EB] disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <LuxuryButton
                  className="flex-1 min-w-[140px]"
                  disabled={selectedVariant.availableStock <= 0}
                  onClick={() => addToCart(product, selectedVariant, safeQty, false)}
                >
                  {t(locale, 'addToBag')}
                </LuxuryButton>
                <LuxuryButton
                  variant="secondary"
                  disabled={selectedVariant.availableStock <= 0}
                  onClick={() => {
                    addToCart(product, selectedVariant, safeQty, false);
                    navigate({ name: 'checkout' });
                  }}
                >
                  {t(locale, 'buyNow')}
                </LuxuryButton>
                <button
                  type="button"
                  aria-label={locale === 'ar' ? 'إضافة للمفضلة' : 'Toggle wishlist'}
                  onClick={() => toggleWishlist(product.id)}
                  className={`p-3 border transition-colors ${
                    isWished
                      ? 'border-[#C9A96E] text-[#C9A96E]'
                      : 'border-[#2C2822] text-[#A39A8A] hover:text-[#F5F2EB]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isWished ? 'fill-current' : ''}`} />
                </button>
              </div>
            </>
          )}

          {/* Description */}
          <p className="text-sm text-[#D0C8B8] leading-relaxed">
            {locale === 'ar' ? product.descriptionAr : product.descriptionEn}
          </p>

          {/* Olfactory Pyramid */}
          <div className="space-y-3 pt-4 border-t border-[#24211D]">
            <h2 className="text-xs font-semibold tracking-wider text-[#C9A96E]">
              {locale === 'ar' ? 'الهرم العطري' : 'Olfactory Pyramid'}
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[#8D8477] shrink-0">{t(locale, 'topNotes')}</dt>
                <dd className="text-[#F5F2EB] text-end">
                  {topNotes.map((n) => (locale === 'ar' ? n.nameAr : n.nameEn)).join(' · ')}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8D8477] shrink-0">{t(locale, 'heartNotes')}</dt>
                <dd className="text-[#F5F2EB] text-end">
                  {heartNotes.map((n) => (locale === 'ar' ? n.nameAr : n.nameEn)).join(' · ')}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8D8477] shrink-0">{t(locale, 'baseNotes')}</dt>
                <dd className="text-[#F5F2EB] text-end">
                  {baseNotes.map((n) => (locale === 'ar' ? n.nameAr : n.nameEn)).join(' · ')}
                </dd>
              </div>
            </dl>
          </div>

          {/* Specifications */}
          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-[#24211D] text-xs">
            <div>
              <div className="text-[#8D8477]">{t(locale, 'longevity')}</div>
              <div className="text-[#F5F2EB] mt-1">
                {locale === 'ar' ? product.longevityTextAr : product.longevityTextEn}
              </div>
            </div>
            <div>
              <div className="text-[#8D8477]">{t(locale, 'sillage')}</div>
              <div className="text-[#F5F2EB] mt-1">
                {locale === 'ar' ? product.sillageTextAr : product.sillageTextEn}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Verified Client Reviews */}
      <section className="border-t border-[#24211D] pt-12 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-6">
          <h2 className="font-display text-2xl sm:text-3xl text-[#F5F2EB]">
            {t(locale, 'reviews')}
          </h2>

          {reviews.length === 0 ? (
            <p className="text-sm text-[#8D8477]">{t(locale, 'noReviewsYet')}</p>
          ) : (
            <div className="space-y-4">
              {reviews.map((rev) => (
                <div key={rev.id} className="border border-[#24211D] bg-[#121214] p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#A39A8A]">
                    <span>
                      {rev.authorName}
                      {rev.isVerifiedPurchase && (
                        <> · <span className="text-[#C9A96E]">{locale === 'ar' ? 'شراء موثق' : 'Verified Purchase'}</span></>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#C9A96E] font-mono-tabular">
                      <Star className="w-3.5 h-3.5 fill-current" />
                      {rev.rating}/5
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#F5F2EB]">{rev.title}</h3>
                  <p className="text-sm text-[#B6AEA0] leading-relaxed">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#121214] border border-[#24211D] p-6 space-y-4">
          <h3 className="font-display text-xl text-[#F5F2EB]">
            {locale === 'ar' ? 'أضف تقييمك' : 'Write a Review'}
          </h3>
          {!firebaseUser ? (
            <p className="text-xs text-[#A39A8A]">
              {locale === 'ar'
                ? 'سجّل الدخول بحسابك لإضافة تقييم موثق.'
                : 'Sign in with your account to post a review.'}
            </p>
          ) : (
            <form onSubmit={handleReviewSubmit} className="space-y-3">
              <div className="flex items-center gap-3 text-xs">
                <label htmlFor="rev-rating">{locale === 'ar' ? 'التقييم' : 'Rating'}</label>
                <select
                  id="rev-rating"
                  value={revRating}
                  onChange={(e) => setRevRating(Number(e.target.value))}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-2 py-1 text-[#F5F2EB]"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>{n} / 5</option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                required
                value={revTitle}
                onChange={(e) => setRevTitle(e.target.value)}
                placeholder={locale === 'ar' ? 'عنوان التقييم' : 'Review headline'}
                className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
              />
              <textarea
                required
                rows={3}
                value={revComment}
                onChange={(e) => setRevComment(e.target.value)}
                placeholder={locale === 'ar' ? 'انطباعك عن الثبات والفوحان...' : 'Share your experience...'}
                className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
              />
              <LuxuryButton type="submit" disabled={submittingReview}>
                {locale === 'ar' ? 'إرسال التقييم' : 'Submit Review'}
              </LuxuryButton>
            </form>
          )}
        </div>
      </section>

      {/* Related Scents */}
      {related.length > 0 && (
        <section className="border-t border-[#24211D] pt-12 space-y-8">
          <h2 className="font-display text-2xl sm:text-3xl text-[#F5F2EB]">
            {locale === 'ar' ? 'إصدارات مشابهة' : 'Related Fragrances'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {related.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                locale={locale}
                currency={currency}
                onOpen={(s) => navigate({ name: 'product', slug: s })}
                onQuickAdd={(item) => {
                  const v = item.variants.find((x) => x.volumeMl === 50) || item.variants[0];
                  if (v) addToCart(item, v, 1, false);
                }}
              />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
