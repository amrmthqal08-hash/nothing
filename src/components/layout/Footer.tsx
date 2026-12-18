import React, { useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { t } from '../../lib/i18n';
import { LuxuryButton } from '../ui/LuxuryUi';

export function Footer() {
  const { locale, bootstrap, navigate, pushToast } = useStore();
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const brand = bootstrap?.settings?.store_brand;
  const brandName = locale === 'ar' ? brand?.nameAr || 'دار العريق للعطور' : brand?.nameEn || 'Maison Al-Areeq';
  const tagline = locale === 'ar' ? brand?.taglineAr : brand?.taglineEn;

  const cmsLinks = bootstrap?.cmsPages ?? [];

  async function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), language: locale, consentGiven: consent }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Subscription failed');
      setEmail('');
      pushToast(t(locale, 'subscribedOk'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Subscription error', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <footer className="border-t border-[#24211D] bg-[#0B0B0C] text-[#D0C8B8] mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-16 grid grid-cols-1 md:grid-cols-12 gap-12">
        <div className="md:col-span-5 space-y-4">
          <h2 className="font-display text-2xl text-[#F5F2EB]">{brandName}</h2>
          <p className="text-sm text-[#9A9183] leading-relaxed max-w-md">{tagline}</p>
          <p className="text-xs text-[#7D7568]">
            {locale === 'ar'
              ? 'نخدم مصر، المملكة العربية السعودية، الإمارات، الكويت، قطر، البحرين، وعُمان.'
              : 'Serving Egypt, Saudi Arabia, UAE, Kuwait, Qatar, Bahrain, and Oman.'}
          </p>
        </div>

        <div className="md:col-span-3 space-y-3">
          <h3 className="text-xs font-semibold tracking-wider text-[#C9A96E]">
            {locale === 'ar' ? 'معلومات الدار والسياسات' : 'House & Policies'}
          </h3>
          <ul className="space-y-2 text-sm">
            {cmsLinks.map((p) => (
              <li key={p.slug}>
                <button
                  type="button"
                  onClick={() => navigate({ name: 'page', slug: p.slug })}
                  className="hover:text-[#F5F2EB] transition-colors text-start"
                >
                  {locale === 'ar' ? p.titleAr : p.titleEn}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="md:col-span-4 space-y-4">
          <h3 className="text-xs font-semibold tracking-wider text-[#C9A96E]">
            {t(locale, 'newsletterTitle')}
          </h3>
          <p className="text-xs text-[#9A9183] leading-relaxed">
            {t(locale, 'newsletterSub')}
          </p>
          <form onSubmit={handleSubscribe} className="space-y-3">
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="newsletter-email">Email</label>
              <input
                id="newsletter-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="flex-1 min-w-0 bg-[#121214] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB] placeholder:text-[#6E675C] focus:outline-none focus:border-[#C9A96E]"
              />
              <LuxuryButton type="submit" disabled={submitting || !consent}>
                {t(locale, 'subscribe')}
              </LuxuryButton>
            </div>
            <label className="flex items-start gap-2 text-xs text-[#8D8477] cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-[#C9A96E]"
              />
              <span>{t(locale, 'newsletterConsent')}</span>
            </label>
          </form>
        </div>
      </div>

      <div className="border-t border-[#1D1B18]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#7D7568]">
          <span>
            © {new Date().getFullYear()} {brandName}
          </span>
          <span className="font-mono-tabular">EGP · SAR · AED · KWD · QAR · BHD · OMR</span>
        </div>
      </div>
    </footer>
  );
}
