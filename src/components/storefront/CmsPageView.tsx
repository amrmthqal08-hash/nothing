import React from 'react';
import { useStore } from '../../context/StoreContext';
import { LuxuryButton } from '../ui/LuxuryUi';

export function CmsPageView({ slug }: { slug: string }) {
  const { locale, bootstrap, navigate } = useStore();
  const page = bootstrap?.cmsPages.find((p) => p.slug === slug);

  if (!page) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-3xl text-[#F5F2EB]">
          {locale === 'ar' ? 'الصفحة غير موجودة' : 'Page not found'}
        </h1>
        <LuxuryButton onClick={() => navigate({ name: 'home' })}>
          {locale === 'ar' ? 'العودة للرئيسية' : 'Return Home'}
        </LuxuryButton>
      </main>
    );
  }

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-8 py-14 space-y-6">
      <header className="border-b border-[#24211D] pb-5">
        <h1 className="font-display text-3xl sm:text-4xl text-[#F5F2EB]">
          {locale === 'ar' ? page.titleAr : page.titleEn}
        </h1>
      </header>
      <article className="bg-[#121214] border border-[#24211D] p-6 sm:p-8 text-sm sm:text-base text-[#D0C8B8] leading-loose whitespace-pre-line">
        {locale === 'ar' ? page.bodyAr : page.bodyEn}
      </article>
    </main>
  );
}
