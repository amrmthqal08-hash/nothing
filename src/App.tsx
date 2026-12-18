import React, { useEffect, useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { HomeView } from './components/storefront/HomeView';
import { CatalogView } from './components/storefront/CatalogView';
import { ProductDetailView } from './components/storefront/ProductDetailView';
import { QuizView } from './components/storefront/QuizView';
import { CartDrawer } from './components/storefront/CartDrawer';
import { CheckoutView } from './components/storefront/CheckoutView';
import { TrackOrderView } from './components/storefront/TrackOrderView';
import { CmsPageView } from './components/storefront/CmsPageView';
import { AccountView } from './components/account/AccountView';
import { AdminView } from './components/admin/AdminView';
import { EmptyState, LoadingBlock, ToastRegion } from './components/ui/LuxuryUi';

function AppShell() {
  const { locale, route, loadingStore, storeError, reloadStore, toasts, dismissToast } = useStore();
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0B0C] text-[#F5F2EB]">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <Navbar />

      <div className="flex-1">
        {loadingStore ? (
          <LoadingBlock label={locale === 'ar' ? 'جاري تهيئة الدار...' : 'Loading Haute Parfumerie...'} />
        ) : storeError ? (
          <EmptyState
            title={locale === 'ar' ? 'تعذر الاتصال بالمتجر' : 'Unable to connect to store'}
            description={storeError}
            actionLabel={locale === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            onAction={() => void reloadStore()}
          />
        ) : (
          <>
            {route.name === 'home' && <HomeView />}
            {route.name === 'catalog' && <CatalogView initialFilter={route.filter} />}
            {route.name === 'product' && <ProductDetailView slug={route.slug} />}
            {route.name === 'quiz' && <QuizView />}
            {route.name === 'checkout' && <CheckoutView />}
            {route.name === 'checkoutConfirm' && (
              <CheckoutView
                mode="confirm"
                confirmOrderNumber={route.orderNumber}
                confirmProvider={route.provider}
                confirmToken={route.token}
              />
            )}
            {route.name === 'track' && <TrackOrderView />}
            {route.name === 'account' && <AccountView />}
            {route.name === 'page' && <CmsPageView slug={route.slug} />}
            {route.name === 'admin' && <AdminView />}
          </>
        )}
      </div>

      <Footer />
      <CartDrawer />
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  );
}
