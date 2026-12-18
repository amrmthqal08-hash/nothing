import React, { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { t } from '../../lib/i18n';
import { LuxuryButton, ProductCard, SafeImage } from '../ui/LuxuryUi';

export function HomeView() {
  const { locale, currency, bootstrap, products, navigate, addToCart } = useStore();
  const [collectionTab, setCollectionTab] = useState<'all' | 'men' | 'women' | 'unisex' | 'oriental' | 'french'>('all');

  const heroSection = bootstrap?.homepageSections.find((s) => s.slug === 'hero-primary');
  const storySection = bootstrap?.homepageSections.find((s) => s.slug === 'atelier-story');

  const heroTitle = locale === 'ar'
    ? heroSection?.titleAr || 'سيمياء العود والضوء'
    : heroSection?.titleEn || 'The Alchemy of Oud & Light';
  const heroSubtitle = locale === 'ar'
    ? heroSection?.subtitleAr || 'عطور مستخلصات نادرة مصممة لأمسيات الخليج — شحن مبرد لجميع دول مجلس التعاون.'
    : heroSection?.subtitleEn || 'Rare extraits composed for Gulf evenings — climate-protected dispatch across all six GCC nations.';
  const heroImg = heroSection?.imageUrl || '/src/assets/images/hero_luxury_perfume_1797421765411.jpg';

  const featuredProducts = (
    collectionTab === 'all'
      ? [...products].sort((a, b) => Number(b.isFeatured || b.isBestseller) - Number(a.isFeatured || a.isBestseller))
      : products.filter((p) => {
          if (collectionTab === 'men' || collectionTab === 'women' || collectionTab === 'unisex') {
            return p.gender === collectionTab;
          }
          return p.originStyle === collectionTab;
        })
  ).slice(0, 6);

  const DirArrow = locale === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <main>
      {/* 1. Cinematic Editorial Hero */}
      <section className="relative border-b border-[#24211D] bg-[#0B0B0C]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center gap-6">
            <span className="text-xs tracking-widest text-[#C9A96E]">
              {t(locale, 'heroEyebrow')}
            </span>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-medium text-[#F5F2EB] leading-[1.15] text-balance">
              {heroTitle}
            </h1>
            <p className="text-base text-[#B6AEA0] leading-relaxed max-w-xl">
              {heroSubtitle}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <LuxuryButton onClick={() => navigate({ name: 'catalog' })}>
                <span>{t(locale, 'exploreCollection')}</span>
                <DirArrow className="w-4 h-4" aria-hidden="true" />
              </LuxuryButton>
              <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'quiz' })}>
                {t(locale, 'takeQuiz')}
              </LuxuryButton>
            </div>
          </div>

          <div className="lg:col-span-7 relative aspect-[16/9] lg:aspect-auto lg:min-h-[460px] overflow-hidden border border-[#24211D] bg-[#121214]">
            <SafeImage
              src={heroImg}
              alt={heroTitle}
              fallbackTitle={heroTitle}
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0C]/60 via-transparent to-transparent" />
          </div>
        </div>
      </section>

      {/* 2. Featured Collection Grid with Interactive Segmented Filter */}
      <section className="max-w-7xl mx-auto px-4 sm:px-8 py-16 lg:py-24 space-y-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#24211D] pb-6">
          <div className="space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl text-[#F5F2EB] text-balance">
              {t(locale, 'featuredHeading')}
            </h2>
            <p className="text-sm text-[#A39A8A]">{t(locale, 'featuredSub')}</p>
          </div>

          <div
            role="tablist"
            aria-label={t(locale, 'collectionsHeading')}
            className="flex flex-wrap items-center gap-1 bg-[#121214] border border-[#24211D] p-1"
          >
            {(
              [
                ['all', t(locale, 'viewAll')],
                ['men', t(locale, 'men')],
                ['women', t(locale, 'women')],
                ['unisex', t(locale, 'unisex')],
                ['oriental', t(locale, 'oriental')],
                ['french', t(locale, 'french')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={collectionTab === key}
                onClick={() => setCollectionTab(key)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  collectionTab === key
                    ? 'bg-[#C9A96E] text-[#0B0B0C]'
                    : 'text-[#B6AEA0] hover:text-[#F5F2EB]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {featuredProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              locale={locale}
              currency={currency}
              onOpen={(slug) => navigate({ name: 'product', slug })}
              onQuickAdd={(p) => {
                const v = p.variants.find((x) => x.volumeMl === 50) || p.variants[0];
                if (v) addToCart(p, v, 1, false);
              }}
            />
          ))}
        </div>

        <div className="flex justify-center pt-2">
          <LuxuryButton variant="secondary" onClick={() => navigate({ name: 'catalog' })}>
            {t(locale, 'viewAll')}
          </LuxuryButton>
        </div>
      </section>

      {/* 3. Atelier Craftsmanship & Fragrance Families */}
      <section className="border-y border-[#24211D] bg-[#101012]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 aspect-[16/9] lg:aspect-auto overflow-hidden border border-[#24211D]">
            <SafeImage
              src={storySection?.imageUrl || '/src/assets/images/collection_atelier_craft_1797421766825.jpg'}
              alt={locale === 'ar' ? storySection?.titleAr || 'حرفية العطور' : storySection?.titleEn || 'Atelier Craft'}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="lg:col-span-6 flex flex-col justify-center gap-6">
            <h2 className="font-display text-3xl sm:text-4xl text-[#F5F2EB] text-balance">
              {locale === 'ar' ? storySection?.titleAr : storySection?.titleEn}
            </h2>
            <p className="text-sm sm:text-base text-[#B6AEA0] leading-relaxed">
              {locale === 'ar' ? storySection?.subtitleAr : storySection?.subtitleEn}
            </p>

            {/* Fragrance Families Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {(bootstrap?.families ?? []).slice(0, 4).map((fam) => (
                <button
                  key={fam.id}
                  type="button"
                  onClick={() => navigate({ name: 'catalog', filter: { family: fam.slug } })}
                  className="text-start p-4 border border-[#24211D] bg-[#141416] hover:border-[#C9A96E]/60 transition-colors"
                >
                  <div className="text-sm font-medium text-[#F5F2EB]">
                    {locale === 'ar' ? fam.nameAr : fam.nameEn}
                  </div>
                  <div className="text-xs text-[#8D8477] mt-1 line-clamp-1">
                    {locale === 'ar' ? fam.descriptionAr : fam.descriptionEn}
                  </div>
                </button>
              ))}
            </div>

            <div className="pt-2">
              <LuxuryButton onClick={() => navigate({ name: 'quiz' })}>
                {locale === 'ar' ? storySection?.ctaTextAr || 'اختبار اختيار العطر' : storySection?.ctaTextEn || 'Take Scent Discovery Quiz'}
              </LuxuryButton>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Perfumery Houses */}
      <section className="max-w-7xl mx-auto px-4 sm:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {(bootstrap?.brands ?? []).map((brand) => (
            <button
              key={brand.id}
              type="button"
              onClick={() => navigate({ name: 'catalog', filter: { brand: brand.slug } })}
              className="text-start p-6 border border-[#24211D] bg-[#121214] hover:border-[#C9A96E]/50 transition-colors space-y-2"
            >
              <div className="text-xs text-[#C9A96E]">{brand.originCountry}</div>
              <h3 className="font-display text-2xl text-[#F5F2EB]">
                {locale === 'ar' ? brand.nameAr : brand.nameEn}
              </h3>
              <p className="text-xs text-[#A39A8A] leading-relaxed">
                {locale === 'ar' ? brand.descriptionAr : brand.descriptionEn}
              </p>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
