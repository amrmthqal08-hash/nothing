import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, authFetch, getInMemoryAdminToken, setInMemoryAdminToken, signInWithGoogle, logOut } from '../lib/firebase';
import { type AppLocale, type GccCurrencyCode } from '../lib/currency';
import type {
  AppRoute,
  CartItemLocal,
  ProductDTO,
  ProductVariantDTO,
  StoreBootstrapDTO,
} from '../types/store';

interface ToastMessage {
  id: string;
  text: string;
  type: 'info' | 'success' | 'error';
}

interface AccountSummary {
  profile: {
    id: number;
    email: string;
    fullName: string;
    phone: string;
    preferredLanguage: string;
    preferredCurrency: string;
  };
  roles: string[];
  permissions: string[];
  isAdmin: boolean;
  loyalty: { pointsBalance: number; lifetimePoints: number; tier: string };
}

interface StoreContextValue {
  locale: AppLocale;
  setLocale: (l: AppLocale) => void;
  currency: GccCurrencyCode;
  setCurrency: (c: GccCurrencyCode) => void;
  bootstrap: StoreBootstrapDTO | null;
  products: ProductDTO[];
  loadingStore: boolean;
  storeError: string | null;
  reloadStore: (silent?: boolean) => Promise<void>;
  route: AppRoute;
  navigate: (r: AppRoute) => void;
  cart: CartItemLocal[];
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  addToCart: (product: ProductDTO, variant: ProductVariantDTO, quantity?: number, openDrawer?: boolean) => void;
  updateCartQuantity: (variantId: number, quantity: number) => void;
  removeFromCart: (variantId: number) => void;
  clearCart: () => void;
  firebaseUser: User | null;
  account: AccountSummary | null;
  refreshAccount: () => Promise<void>;
  adminSessionEmail: string | null;
  setAdminSession: (token: string | null, email: string | null) => void;
  signInCustomer: () => Promise<void>;
  signOutCustomer: () => Promise<void>;
  wishlistIds: number[];
  toggleWishlist: (productId: number) => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (text: string, type?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const CART_STORAGE_KEY = 'al_areeq_cart_v1';
const PREFS_STORAGE_KEY = 'al_areeq_prefs_v1';

function parseRouteFromLocation(): AppRoute {
  const path = window.location.pathname;
  if (path === '/catalog') {
    const params = new URLSearchParams(window.location.search);
    const filter: NonNullable<Extract<AppRoute, { name: 'catalog' }>['filter']> = {};
    const category = params.get('category');
    const brand = params.get('brand');
    const family = params.get('family');
    const gender = params.get('gender');
    const originStyle = params.get('originStyle');
    const q = params.get('q');
    if (category) filter.category = category;
    if (brand) filter.brand = brand;
    if (family) filter.family = family;
    if (gender) filter.gender = gender;
    if (originStyle) filter.originStyle = originStyle;
    if (q) filter.q = q;
    return Object.keys(filter).length > 0 ? { name: 'catalog', filter } : { name: 'catalog' };
  }
  if (path === '/quiz') return { name: 'quiz' };
  if (path === '/checkout') return { name: 'checkout' };
  if (path === '/checkout/confirm') {
    const params = new URLSearchParams(window.location.search);
    return {
      name: 'checkoutConfirm',
      orderNumber: params.get('order') || undefined,
      provider: params.get('provider') || undefined,
      token: params.get('token') || undefined,
    };
  }
  if (path === '/track') return { name: 'track' };
  if (path === '/account') return { name: 'account' };
  if (path === '/admin') return { name: 'admin' };
  if (path.startsWith('/product/')) return { name: 'product', slug: path.slice('/product/'.length) };
  if (path.startsWith('/pages/')) return { name: 'page', slug: path.slice('/pages/'.length) };
  return { name: 'home' };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => {
    try {
      const saved = localStorage.getItem(PREFS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { locale?: AppLocale };
        if (parsed.locale === 'en' || parsed.locale === 'ar') return parsed.locale;
      }
    } catch {
      // ignore storage errors
    }
    return 'ar';
  });

  const [currency, setCurrencyState] = useState<GccCurrencyCode>(() => {
    try {
      const saved = localStorage.getItem(PREFS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { currency?: GccCurrencyCode };
        if (parsed.currency) return parsed.currency;
      }
    } catch {
      // ignore
    }
    return 'SAR';
  });

  const [bootstrap, setBootstrap] = useState<StoreBootstrapDTO | null>(null);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loadingStore, setLoadingStore] = useState(true);
  const [storeError, setStoreError] = useState<string | null>(null);

  const [route, setRoute] = useState<AppRoute>(() => parseRouteFromLocation());

  const [cart, setCart] = useState<CartItemLocal[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as CartItemLocal[];
    } catch {
      // ignore
    }
    return [];
  });
  const [cartOpen, setCartOpen] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [adminSessionEmail, setAdminSessionEmail] = useState<string | null>(null);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ locale, currency }));
    } catch {
      // ignore
    }
  }, [locale, currency]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  const setLocale = useCallback((l: AppLocale) => setLocaleState(l), []);
  const setCurrency = useCallback((c: GccCurrencyCode) => setCurrencyState(c), []);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    let url = '/';
    if (next.name === 'catalog') {
      const params = new URLSearchParams();
      if (next.filter?.category) params.set('category', next.filter.category);
      if (next.filter?.brand) params.set('brand', next.filter.brand);
      if (next.filter?.family) params.set('family', next.filter.family);
      if (next.filter?.gender) params.set('gender', next.filter.gender);
      if (next.filter?.originStyle) params.set('originStyle', next.filter.originStyle);
      if (next.filter?.q) params.set('q', next.filter.q);
      const qs = params.toString();
      url = qs ? `/catalog?${qs}` : '/catalog';
    } else if (next.name === 'quiz') url = '/quiz';
    else if (next.name === 'checkout') url = '/checkout';
    else if (next.name === 'checkoutConfirm') {
      const params = new URLSearchParams();
      if (next.orderNumber) params.set('order', next.orderNumber);
      if (next.provider) params.set('provider', next.provider);
      if (next.token) params.set('token', next.token);
      const qs = params.toString();
      url = qs ? `/checkout/confirm?${qs}` : '/checkout/confirm';
    }
    else if (next.name === 'track') url = '/track';
    else if (next.name === 'account') url = '/account';
    else if (next.name === 'admin') url = '/admin';
    else if (next.name === 'product') url = `/product/${next.slug}`;
    else if (next.name === 'page') url = `/pages/${next.slug}`;
    window.history.pushState({}, '', url);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const reloadStore = useCallback(async (silent = false) => {
    if (!silent) setLoadingStore(true);
    setStoreError(null);
    try {
      const [bootRes, prodRes] = await Promise.all([
        fetch('/api/bootstrap'),
        fetch('/api/products'),
      ]);
      if (!bootRes.ok || !prodRes.ok) {
        throw new Error('Failed to load storefront data.');
      }
      const bootJson = (await bootRes.json()) as StoreBootstrapDTO;
      const prodJson = (await prodRes.json()) as { products: ProductDTO[] };
      setBootstrap(bootJson);
      setProducts(prodJson.products);
      if (prodJson.products.length > 0) {
        setCart((prevCart) => {
          if (prevCart.length === 0) return prevCart;
          const variantLookup = new Map<number, { product: ProductDTO; variant: ProductVariantDTO }>();
          for (const p of prodJson.products) {
            for (const v of p.variants) {
              variantLookup.set(v.id, { product: p, variant: v });
            }
          }
          let changed = false;
          const synced: CartItemLocal[] = [];
          for (const item of prevCart) {
            const match = variantLookup.get(item.variantId);
            if (!match || !match.variant.isActive || match.variant.availableStock <= 0) {
              changed = true;
              continue;
            }
            const { product, variant } = match;
            const clampedQty = Math.min(item.quantity, variant.availableStock, 25);
            const primaryImg = product.images.find((i) => i.isPrimary)?.url || product.images[0]?.url || item.imageUrl;
            if (
              item.priceSar !== variant.priceSar ||
              item.salePriceSar !== variant.salePriceSar ||
              item.maxStock !== variant.availableStock ||
              item.quantity !== clampedQty ||
              item.nameAr !== product.nameAr ||
              item.nameEn !== product.nameEn
            ) {
              changed = true;
            }
            synced.push({
              ...item,
              nameAr: product.nameAr,
              nameEn: product.nameEn,
              priceSar: variant.priceSar,
              salePriceSar: variant.salePriceSar,
              imageUrl: primaryImg,
              quantity: clampedQty,
              maxStock: variant.availableStock,
            });
          }
          return changed ? synced : prevCart;
        });
      }
    } catch (err) {
      if (!silent) {
        setStoreError(err instanceof Error ? err.message : 'Network error');
      }
    } finally {
      if (!silent) setLoadingStore(false);
    }
  }, []);

  useEffect(() => {
    void reloadStore();
  }, [reloadStore]);

  const loadAccountData = useCallback(async () => {
    try {
      const [meRes, wlRes] = await Promise.all([
        authFetch('/api/account/me'),
        authFetch('/api/account/wishlist'),
      ]);
      if (meRes.ok) {
        const meData = (await meRes.json()) as AccountSummary;
        setAccount(meData);
      }
      if (wlRes.ok) {
        const wlData = (await wlRes.json()) as { productIds: number[] };
        setWishlistIds(wlData.productIds);
      }
    } catch {
      // ignore if not signed in
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        void loadAccountData();
      } else if (!getInMemoryAdminToken()) {
        setAccount(null);
        setWishlistIds([]);
      }
    });
    return () => unsub();
  }, [loadAccountData]);

  const setAdminSession = useCallback((token: string | null, email: string | null) => {
    setInMemoryAdminToken(token);
    setAdminSessionEmail(email);
  }, []);

  const signInCustomer = useCallback(async () => {
    try {
      await signInWithGoogle();
      await loadAccountData();
      pushToast(locale === 'ar' ? 'تم تسجيل الدخول بنجاح' : 'Signed in successfully', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sign-in cancelled', 'error');
    }
  }, [loadAccountData, locale, pushToast]);

  const signOutCustomer = useCallback(async () => {
    await logOut();
    setInMemoryAdminToken(null);
    setAdminSessionEmail(null);
    setAccount(null);
    setWishlistIds([]);
    pushToast(locale === 'ar' ? 'تم تسجيل الخروج' : 'Signed out', 'info');
  }, [locale, pushToast]);

  const addToCart = useCallback(
    (product: ProductDTO, variant: ProductVariantDTO, quantity = 1, openDrawer = false) => {
      if (variant.availableStock <= 0) {
        pushToast(locale === 'ar' ? 'نفدت الكمية لهذا المقاس' : 'This volume is out of stock', 'error');
        return;
      }
      const primaryImg = product.images.find((i) => i.isPrimary)?.url || product.images[0]?.url || '';
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.variantId === variant.id);
        if (idx >= 0) {
          const next = [...prev];
          const existing = next[idx];
          next[idx] = {
            ...existing,
            quantity: Math.min(variant.availableStock, 25, existing.quantity + quantity),
            maxStock: variant.availableStock,
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            productSlug: product.slug,
            variantId: variant.id,
            sku: variant.sku,
            nameAr: product.nameAr,
            nameEn: product.nameEn,
            volumeMl: variant.volumeMl,
            priceSar: variant.priceSar,
            salePriceSar: variant.salePriceSar,
            imageUrl: primaryImg,
            quantity: Math.min(variant.availableStock, 25, quantity),
            maxStock: variant.availableStock,
          },
        ];
      });
      if (openDrawer) setCartOpen(true);
      pushToast(
        locale === 'ar' ? `تمت إضافة ${product.nameAr} إلى الحقيبة` : `Added ${product.nameEn} to bag`,
        'success',
      );
    },
    [locale, pushToast],
  );

  const updateCartQuantity = useCallback((variantId: number, quantity: number) => {
    if (quantity <= 0) {
      setCart((prev) => prev.filter((i) => i.variantId !== variantId));
      return;
    }
    setCart((prev) =>
      prev.map((i) =>
        i.variantId === variantId ? { ...i, quantity: Math.min(i.maxStock, 25, quantity) } : i,
      ),
    );
  }, []);

  const removeFromCart = useCallback((variantId: number) => {
    setCart((prev) => prev.filter((i) => i.variantId !== variantId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const toggleWishlist = useCallback(
    async (productId: number) => {
      if (!firebaseUser) {
        pushToast(
          locale === 'ar' ? 'سجّل الدخول لحفظ العطور في المفضلة' : 'Sign in to save fragrances to your wishlist',
          'info',
        );
        return;
      }
      try {
        const res = await authFetch(`/api/account/wishlist/${productId}`, { method: 'POST' });
        if (!res.ok) throw new Error('Wishlist update failed');
        const data = (await res.json()) as { wished: boolean };
        setWishlistIds((prev) =>
          data.wished ? Array.from(new Set([...prev, productId])) : prev.filter((id) => id !== productId),
        );
      } catch {
        pushToast('Unable to update wishlist', 'error');
      }
    },
    [firebaseUser, locale, pushToast],
  );

  return (
    <StoreContext.Provider
      value={{
        locale,
        setLocale,
        currency,
        setCurrency,
        bootstrap,
        products,
        loadingStore,
        storeError,
        reloadStore,
        route,
        navigate,
        cart,
        cartOpen,
        setCartOpen,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        firebaseUser,
        account,
        refreshAccount: loadAccountData,
        adminSessionEmail,
        setAdminSession,
        signInCustomer,
        signOutCustomer,
        wishlistIds,
        toggleWishlist,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
