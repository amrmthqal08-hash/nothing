import React, { useState } from 'react';
import { useStore } from '../../context/StoreContext';
import type { ProductDTO } from '../../types/store';
import { LuxuryButton, ProductCard } from '../ui/LuxuryUi';

export function QuizView() {
  const { locale, currency, bootstrap, navigate, addToCart, pushToast } = useStore();

  const [familySlug, setFamilySlug] = useState<string>('oud-woody');
  const [selectedNotes, setSelectedNotes] = useState<string[]>(['cambodian-oud', 'saffron']);
  const [gender, setGender] = useState<'any' | 'men' | 'women' | 'unisex'>('any');
  const [occasion, setOccasion] = useState<string>('evening');
  const [originStyle, setOriginStyle] = useState<'any' | 'oriental' | 'french' | 'fusion'>('any');
  const [maxBudgetSar, setMaxBudgetSar] = useState<number>(1000);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Array<{ product: ProductDTO; score: number }> | null>(null);

  function toggleNote(slug: string) {
    setSelectedNotes((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug].slice(0, 4),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          familySlug: familySlug || undefined,
          preferredNoteSlugs: selectedNotes,
          gender,
          occasion,
          originStyle,
          maxBudgetSar,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Quiz failed');
      setResults(json.recommendations);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Quiz error', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-8 py-12 space-y-12">
      <header className="space-y-2 border-b border-[#24211D] pb-6">
        <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
          {locale === 'ar' ? 'استشارة اختيار العطر' : 'Fragrance Discovery Consultation'}
        </h1>
        <p className="text-sm text-[#A39A8A]">
          {locale === 'ar'
            ? 'حدد تفضيلاتك العطرية لنرشح لك أفضل الإصدارات المتوفرة فعلياً في الدار.'
            : 'Select your olfactory preferences to receive tailored recommendations from our live catalog.'}
        </p>
      </header>

      <form onSubmit={handleSubmit} className="space-y-8 bg-[#121214] border border-[#24211D] p-6 sm:p-8">
        {/* Step 1: Family */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[#C9A96E]">
            {locale === 'ar' ? '1. العائلة العطرية المفضلة' : '1. Preferred Fragrance Family'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(bootstrap?.families ?? []).map((fam) => (
              <button
                key={fam.id}
                type="button"
                onClick={() => setFamilySlug(fam.slug)}
                className={`p-3 border text-start text-sm transition-colors ${
                  familySlug === fam.slug
                    ? 'border-[#C9A96E] bg-[#C9A96E]/10 text-[#F5F2EB]'
                    : 'border-[#2C2822] bg-[#0B0B0C] text-[#A39A8A]'
                }`}
              >
                {locale === 'ar' ? fam.nameAr : fam.nameEn}
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Notes */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[#C9A96E]">
            {locale === 'ar' ? '2. المكونات المفضلة (حتى 4 نوتات)' : '2. Preferred Notes (up to 4)'}
          </h2>
          <div className="flex flex-wrap gap-2">
            {(bootstrap?.notes ?? []).slice(0, 12).map((note) => {
              const active = selectedNotes.includes(note.slug);
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => toggleNote(note.slug)}
                  className={`px-3 py-1.5 text-xs border transition-colors ${
                    active
                      ? 'border-[#C9A96E] bg-[#C9A96E] text-[#0B0B0C] font-medium'
                      : 'border-[#2C2822] bg-[#0B0B0C] text-[#D0C8B8]'
                  }`}
                >
                  {locale === 'ar' ? note.nameAr : note.nameEn}
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Gender, Style, Occasion, Budget */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5 text-xs text-[#A39A8A]">
            <span>{locale === 'ar' ? 'التصنيف' : 'Preference'}</span>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as typeof gender)}
              className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
            >
              <option value="any">{locale === 'ar' ? 'الجميع' : 'Any'}</option>
              <option value="men">{locale === 'ar' ? 'رجالي' : 'Men'}</option>
              <option value="women">{locale === 'ar' ? 'نسائي' : 'Women'}</option>
              <option value="unisex">{locale === 'ar' ? 'للجنسين' : 'Unisex'}</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs text-[#A39A8A]">
            <span>{locale === 'ar' ? 'الطابع العطري' : 'Fragrance Style'}</span>
            <select
              value={originStyle}
              onChange={(e) => setOriginStyle(e.target.value as typeof originStyle)}
              className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
            >
              <option value="any">{locale === 'ar' ? 'شرقي وفرنسي' : 'All Styles'}</option>
              <option value="oriental">{locale === 'ar' ? 'شرقي عربي' : 'Oriental'}</option>
              <option value="french">{locale === 'ar' ? 'فرنسي كلاسيكي' : 'French'}</option>
              <option value="fusion">{locale === 'ar' ? 'مزيج عصري' : 'Fusion'}</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs text-[#A39A8A]">
            <span>{locale === 'ar' ? 'المناسبة' : 'Occasion'}</span>
            <select
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]"
            >
              <option value="evening">{locale === 'ar' ? 'سهرات ومناسبات' : 'Evening & Events'}</option>
              <option value="wedding">{locale === 'ar' ? 'أعراس ومجالس' : 'Weddings & Majlis'}</option>
              <option value="daytime">{locale === 'ar' ? 'يومي ونهاري' : 'Daytime'}</option>
              <option value="formal">{locale === 'ar' ? 'رسمي' : 'Formal'}</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs text-[#A39A8A]">
            <span>{locale === 'ar' ? `الميزانية حتى ${maxBudgetSar} ر.س` : `Budget up to ${maxBudgetSar} SAR`}</span>
            <input
              type="range"
              min={400}
              max={1400}
              step={100}
              value={maxBudgetSar}
              onChange={(e) => setMaxBudgetSar(Number(e.target.value))}
              className="w-full mt-2 accent-[#C9A96E]"
            />
          </label>
        </div>

        <LuxuryButton type="submit" disabled={loading}>
          {loading
            ? locale === 'ar' ? 'جاري التحليل...' : 'Matching Fragrances...'
            : locale === 'ar' ? 'اعرض الترشيحات المناسبة' : 'Reveal Matched Fragrances'}
        </LuxuryButton>
      </form>

      {results && (
        <section className="space-y-6">
          <h2 className="font-display text-2xl sm:text-3xl text-[#F5F2EB]">
            {locale === 'ar' ? 'الترشيحات المطابقة لذوقك' : 'Your Curated Matches'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {results.map((rec) => (
              <ProductCard
                key={rec.product.id}
                product={rec.product}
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
        </section>
      )}
    </main>
  );
}
