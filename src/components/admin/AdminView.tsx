import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, RefreshCw, ShieldCheck, UploadCloud, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { authFetch } from '../../lib/firebase';
import { formatCurrency, formatExactCurrency, type GccCurrencyCode } from '../../lib/currency';
import { PAYMENT_STATUS_META, REFUND_STATUS_META } from '../../lib/paymentDisplay';
import { hasPermission } from '../../lib/rbac';
import type { RefundStatus } from '../../lib/payments/types';
import { LuxuryButton } from '../ui/LuxuryUi';

type AdminTab =
  | 'overview'
  | 'products'
  | 'inventory'
  | 'orders'
  | 'customers'
  | 'coupons'
  | 'shipping'
  | 'payments'
  | 'cms'
  | 'users'
  | 'reports'
  | 'audit';

export function AdminView() {
  const { locale, currency, bootstrap, setAdminSession, signInCustomer, reloadStore, pushToast } = useStore();

  const [authStatus, setAuthStatus] = useState<{
    authenticated: boolean;
    envConfigured: boolean;
    claimed: boolean;
    email: string | null;
    roles: string[];
    permissions?: string[];
  } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [adminProducts, setAdminProducts] = useState<any[]>([]);
  const [invData, setInvData] = useState<{ inventory: any[]; movements: any[] }>({ inventory: [], movements: [] });
  const [ordersData, setOrdersData] = useState<any[]>([]);
  const [trackingEdits, setTrackingEdits] = useState<Record<number, string>>({});
  const [customersData, setCustomersData] = useState<any[]>([]);
  const [couponsData, setCouponsData] = useState<any[]>([]);
  const [shippingData, setShippingData] = useState<{ zones: any[]; carriers: any[] }>({ zones: [], carriers: [] });
  const [paymentsData, setPaymentsData] = useState<{
    providers: any[];
    transactions: any[];
    ledger: any[];
    refunds: any[];
    webhookEvents: any[];
    reconciliationRuns: any[];
  }>({
    providers: [],
    transactions: [],
    ledger: [],
    refunds: [],
    webhookEvents: [],
    reconciliationRuns: [],
  });
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [refundFilter, setRefundFilter] = useState<'all' | RefundStatus>('all');
  const [refundReviewEdits, setRefundReviewEdits] = useState<Record<number, { approvedAmount: string; adminNote: string }>>({});
  const [refundBusyId, setRefundBusyId] = useState<number | null>(null);
  const [adminNewRefundOrder, setAdminNewRefundOrder] = useState('');
  const [adminNewRefundAmount, setAdminNewRefundAmount] = useState('');
  const [adminNewRefundReason, setAdminNewRefundReason] = useState('');
  const [creatingRefund, setCreatingRefund] = useState(false);
  const [cmsData, setCmsData] = useState<{ pages: any[]; newsletters: any[]; brandSetting: any }>({
    pages: [],
    newsletters: [],
    brandSetting: null,
  });
  const [usersData, setUsersData] = useState<{ users: any[]; availableRoles: any[] }>({ users: [], availableRoles: [] });
  const [auditData, setAuditData] = useState<any[]>([]);

  // New Product form (only nameAr, priceSar, gender are required)
  const [newProdNameAr, setNewProdNameAr] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdGender, setNewProdGender] = useState<'men' | 'women' | 'unisex'>('unisex');
  const [newProdVolumeMl, setNewProdVolumeMl] = useState('');
  const [newProdNameEn, setNewProdNameEn] = useState('');
  const [newProdSlug, setNewProdSlug] = useState('');
  const [newProdBrandId, setNewProdBrandId] = useState<number>(0);
  const [newProdCategoryId, setNewProdCategoryId] = useState<number>(0);
  const [newProdFamilyId, setNewProdFamilyId] = useState<number>(0);
  const [newProdOriginStyle, setNewProdOriginStyle] = useState<'oriental' | 'french' | 'fusion'>('oriental');
  const [newProdConcentration, setNewProdConcentration] = useState<'extrait' | 'edp' | 'edt' | 'oil'>('extrait');
  const [newProdDescriptionAr, setNewProdDescriptionAr] = useState('');
  const [newProdImageUrl, setNewProdImageUrl] = useState('');
  const [newProdImageName, setNewProdImageName] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dragOverImage, setDragOverImage] = useState(false);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const [newProdSku, setNewProdSku] = useState('');
  const [newProdStock, setNewProdStock] = useState('');

  // Inline product edit state
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
  const [editProdNameAr, setEditProdNameAr] = useState('');
  const [editProdNameEn, setEditProdNameEn] = useState('');
  const [editProdFeatured, setEditProdFeatured] = useState(false);
  const [editProdVariantId, setEditProdVariantId] = useState<number>(0);
  const [editProdPrice, setEditProdPrice] = useState('');
  const [editProdSalePrice, setEditProdSalePrice] = useState('');

  // New Coupon form
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percentage' | 'fixed'>('percentage');
  const [couponValue, setCouponValue] = useState('15');
  const [couponMinOrder, setCouponMinOrder] = useState('300');

  // Brand edit state
  const [brandNameAr, setBrandNameAr] = useState('');
  const [brandNameEn, setBrandNameEn] = useState('');
  const [brandTagAr, setBrandTagAr] = useState('');
  const [brandTagEn, setBrandTagEn] = useState('');
  const [brandEmail, setBrandEmail] = useState('');
  const [brandPhone, setBrandPhone] = useState('');

  // CMS Page editor state
  const [selectedCmsSlug, setSelectedCmsSlug] = useState('');
  const selectedCmsSlugRef = useRef('');
  selectedCmsSlugRef.current = selectedCmsSlug;
  const [cmsTitleAr, setCmsTitleAr] = useState('');
  const [cmsTitleEn, setCmsTitleEn] = useState('');
  const [cmsBodyAr, setCmsBodyAr] = useState('');
  const [cmsBodyEn, setCmsBodyEn] = useState('');

  // Category & Brand quick creation
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatAr, setNewCatAr] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newBrandSlug, setNewBrandSlug] = useState('');
  const [newBrandAr, setNewBrandAr] = useState('');
  const [newBrandEn, setNewBrandEn] = useState('');

  // Shipping zone inline edits
  const [shippingEdits, setShippingEdits] = useState<Record<number, { standardFeeSar: string; expressFeeSar: string; freeShippingThresholdSar: string; codAvailable: boolean }>>({});

  const checkAdminStatus = useCallback(async () => {
    const res = await authFetch('/api/admin/auth/status');
    if (res.ok) {
      const data = await res.json();
      setAuthStatus(data);
    }
  }, []);

  useEffect(() => {
    void checkAdminStatus();
  }, [checkAdminStatus]);

  const loadTabData = useCallback(async (targetTab: AdminTab) => {
    try {
      if (targetTab === 'overview') {
        const r = await authFetch('/api/admin/overview');
        if (r.ok) setOverview(await r.json());
      } else if (targetTab === 'products') {
        const r = await authFetch('/api/admin/products');
        if (r.ok) setAdminProducts((await r.json()).products);
      } else if (targetTab === 'inventory') {
        const r = await authFetch('/api/admin/inventory');
        if (r.ok) setInvData(await r.json());
      } else if (targetTab === 'orders') {
        const r = await authFetch('/api/admin/orders');
        if (r.ok) {
          const d = await r.json();
          setOrdersData(d.orders);
          const edits: Record<number, string> = {};
          for (const ord of d.orders) {
            edits[ord.id] = ord.shipment?.trackingNumber || '';
          }
          setTrackingEdits(edits);
        }
      } else if (targetTab === 'customers') {
        const r = await authFetch('/api/admin/customers');
        if (r.ok) setCustomersData((await r.json()).customers);
      } else if (targetTab === 'coupons') {
        const r = await authFetch('/api/admin/coupons');
        if (r.ok) setCouponsData((await r.json()).coupons);
      } else if (targetTab === 'shipping') {
        const r = await authFetch('/api/admin/shipping');
        if (r.ok) {
          const d = await r.json();
          setShippingData(d);
          const edits: Record<number, { standardFeeSar: string; expressFeeSar: string; freeShippingThresholdSar: string; codAvailable: boolean }> = {};
          for (const z of d.zones) {
            edits[z.id] = {
              standardFeeSar: String(z.standardFeeSar),
              expressFeeSar: String(z.expressFeeSar),
              freeShippingThresholdSar: String(z.freeShippingThresholdSar),
              codAvailable: Boolean(z.codAvailable),
            };
          }
          setShippingEdits(edits);
        }
      } else if (targetTab === 'payments') {
        const r = await authFetch('/api/admin/payments');
        if (r.ok) {
          const d = await r.json();
          setPaymentsData({
            providers: d.providers ?? [],
            transactions: d.transactions ?? d.ledger ?? [],
            ledger: d.ledger ?? d.transactions ?? [],
            refunds: d.refunds ?? [],
            webhookEvents: d.webhookEvents ?? [],
            reconciliationRuns: d.reconciliationRuns ?? [],
          });
        }
      } else if (targetTab === 'cms') {
        const r = await authFetch('/api/admin/cms');
        if (r.ok) {
          const d = await r.json();
          setCmsData(d);
          if (d.brandSetting) {
            setBrandNameAr(d.brandSetting.nameAr || '');
            setBrandNameEn(d.brandSetting.nameEn || '');
            setBrandTagAr(d.brandSetting.taglineAr || '');
            setBrandTagEn(d.brandSetting.taglineEn || '');
            setBrandEmail(d.brandSetting.supportEmail || '');
            setBrandPhone(d.brandSetting.supportPhone || '');
          }
          if (d.pages?.length > 0) {
            const first = d.pages.find((p: any) => p.slug === selectedCmsSlugRef.current) || d.pages[0];
            setSelectedCmsSlug(first.slug);
            setCmsTitleAr(first.titleAr || '');
            setCmsTitleEn(first.titleEn || '');
            setCmsBodyAr(first.bodyAr || '');
            setCmsBodyEn(first.bodyEn || '');
          }
        }
      } else if (targetTab === 'users') {
        const r = await authFetch('/api/admin/users');
        if (r.ok) setUsersData(await r.json());
      } else if (targetTab === 'audit') {
        const r = await authFetch('/api/admin/audit-logs');
        if (r.ok) setAuditData((await r.json()).logs);
      } else if (targetTab === 'reports') {
        const r = await authFetch('/api/admin/overview');
        if (r.ok) setOverview(await r.json());
      }
    } catch {
      pushToast('Permission restricted or load failed', 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    if (bootstrap?.brands[0] && !newProdBrandId) setNewProdBrandId(bootstrap.brands[0].id);
    if (bootstrap?.categories[0] && !newProdCategoryId) setNewProdCategoryId(bootstrap.categories[0].id);
    if (bootstrap?.families[0] && !newProdFamilyId) setNewProdFamilyId(bootstrap.families[0].id);
  }, [bootstrap, newProdBrandId, newProdCategoryId, newProdFamilyId]);

  const allTabs: Array<[AdminTab, string, string]> = useMemo(
    () => [
      ['overview', locale === 'ar' ? 'نظرة عامة' : 'Overview', 'dashboard:read'],
      ['products', locale === 'ar' ? 'المنتجات' : 'Products', 'products:read'],
      ['inventory', locale === 'ar' ? 'المخزون' : 'Inventory', 'products:read'],
      ['orders', locale === 'ar' ? 'الطلبات' : 'Orders', 'orders:read'],
      ['customers', locale === 'ar' ? 'العملاء' : 'Customers', 'customers:read'],
      ['coupons', locale === 'ar' ? 'الكوبونات' : 'Coupons', 'coupons:write'],
      ['shipping', locale === 'ar' ? 'الشحن الخليجي' : 'GCC Shipping', 'shipping:write'],
      ['payments', locale === 'ar' ? 'المدفوعات' : 'Payments', 'payments:read'],
      ['cms', locale === 'ar' ? 'المحتوى والهوية' : 'CMS & Brand', 'cms:write'],
      ['users', locale === 'ar' ? 'الصلاحيات' : 'Users & RBAC', 'users:read'],
      ['reports', locale === 'ar' ? 'التقارير' : 'Reports', 'reports:export'],
      ['audit', locale === 'ar' ? 'سجل التدقيق' : 'Audit Logs', 'audit:read'],
    ],
    [locale],
  );

  const visibleTabs = useMemo(() => {
    const perms = authStatus?.permissions ?? [];
    if (perms.length === 0) return allTabs;
    return allTabs.filter(([, , perm]) => hasPermission(perms, perm));
  }, [allTabs, authStatus?.permissions]);

  useEffect(() => {
    if (!authStatus?.authenticated || visibleTabs.length === 0) return;
    if (!visibleTabs.some(([k]) => k === tab)) {
      setTab(visibleTabs[0][0]);
      return;
    }
    void loadTabData(tab);
  }, [authStatus?.authenticated, visibleTabs, tab, loadTabData]);

  async function handleClaimOrLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const endpoint =
        authStatus && !authStatus.claimed && !authStatus.envConfigured
          ? '/api/admin/auth/claim'
          : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode,
          ...(adminEmailInput.trim() ? { email: adminEmailInput.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Authentication failed');
      setAdminSession(json.token, json.email);
      setPasscode('');
      await checkAdminStatus();
      pushToast(locale === 'ar' ? 'تم فتح لوحة الإدارة' : 'Admin console unlocked', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Admin auth error', 'error');
    } finally {
      setAuthLoading(false);
    }
  }

  if (!authStatus?.authenticated) {
    const isFirstRunClaim = authStatus && !authStatus.claimed && !authStatus.envConfigured;
    return (
      <main className="max-w-md mx-auto px-4 py-16">
        <div className="bg-[#121214] border border-[#24211D] p-8 space-y-6">
          <div className="flex items-center gap-2 text-[#C9A96E] text-xs">
            <ShieldCheck className="w-4 h-4" />
            <span>{locale === 'ar' ? 'وصول إداري محمي' : 'Protected Administration Console'}</span>
          </div>

          <h1 className="font-display text-3xl text-[#F5F2EB]">
            {isFirstRunClaim
              ? locale === 'ar' ? 'إعداد كلمة مرور المالك الأولية' : 'Claim Initial Owner Access'
              : locale === 'ar' ? 'تسجيل دخول الإدارة' : 'Administrator Sign-In'}
          </h1>

          <p className="text-xs text-[#A39A8A] leading-relaxed">
            {isFirstRunClaim
              ? locale === 'ar'
                ? 'لم يتم تعيين رمز الإدارة بعد. عيّن كلمة مرور قوية (8 أحرف فأكثر) لقفل لوحة الإدارة باسم المالك.'
                : 'No admin passcode is configured yet. Set a strong owner passcode (min 8 chars) to lock and claim administration access.'
              : locale === 'ar'
              ? 'أدخل رمز الإدارة أو سجّل الدخول بحساب Google المصرح له.'
              : 'Enter the administrator passcode or sign in with an authorized Google Owner/Staff account.'}
          </p>

          <form onSubmit={handleClaimOrLogin} className="space-y-4">
            {isFirstRunClaim && (
              <input
                type="email"
                value={adminEmailInput}
                onChange={(e) => setAdminEmailInput(e.target.value)}
                placeholder="owner@store.com"
                className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
              />
            )}
            <input
              type="password"
              required
              minLength={8}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={locale === 'ar' ? 'رمز الإدارة (8+ أحرف)' : 'Admin passcode (8+ characters)'}
              className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
            />
            <LuxuryButton type="submit" className="w-full" disabled={authLoading}>
              {isFirstRunClaim
                ? locale === 'ar' ? 'اعتماد كلمة المرور وفتح اللوحة' : 'Claim Owner Access'
                : locale === 'ar' ? 'دخول الإدارة' : 'Unlock Admin Console'}
            </LuxuryButton>
          </form>

          <div className="border-t border-[#24211D] pt-4 text-center">
            <LuxuryButton variant="secondary" className="w-full" onClick={signInCustomer}>
              {locale === 'ar' ? 'الدخول بحساب Google المصرح' : 'Sign in with Authorized Google Account'}
            </LuxuryButton>
          </div>
        </div>
      </main>
    );
  }

  async function prepareImageDataUrl(file: File): Promise<string> {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });

    // Optimize oversized mobile camera photos cleanly to <= 1200px JPEG
    return new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        if (scale === 1 && file.size <= 900_000 && /^data:image\/(jpeg|png|webp);base64,/i.test(rawDataUrl)) {
          resolve(rawDataUrl);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        resolve(canvas.toDataURL(outputMime, 0.86));
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    });
  }

  async function handleImageFileSelected(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast(locale === 'ar' ? 'يرجى اختيار ملف صورة صالح (JPG / PNG / WebP)' : 'Please choose a valid image file', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await prepareImageDataUrl(file);
      const res = await authFetch('/api/admin/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Image upload failed');
      }
      setNewProdImageUrl(json.url);
      setNewProdImageName(file.name);
      pushToast(locale === 'ar' ? 'تم رفع الصورة بنجاح' : 'Image uploaded', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to upload image', 'error');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    const parsedPrice = Number(newProdPrice);
    if (!newProdNameAr.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      pushToast(
        locale === 'ar' ? 'يرجى إدخال اسم العطر والسعر والنوع' : 'Please enter perfume name, price, and type',
        'error',
      );
      return;
    }

    const parsedVolume = Number(newProdVolumeMl);
    const parsedStock = Number(newProdStock);
    const payload: Record<string, unknown> = {
      nameAr: newProdNameAr.trim(),
      priceSar: parsedPrice,
      gender: newProdGender,
      originStyle: newProdOriginStyle,
      concentration: newProdConcentration,
      isPublished: true,
    };

    if (newProdBrandId) payload['brandId'] = newProdBrandId;
    if (newProdCategoryId) payload['categoryId'] = newProdCategoryId;
    if (newProdFamilyId) payload['familyId'] = newProdFamilyId;
    if (newProdNameEn.trim()) payload['nameEn'] = newProdNameEn.trim();
    if (newProdSlug.trim()) payload['slug'] = newProdSlug.trim().toLowerCase();
    if (newProdSku.trim()) payload['sku'] = newProdSku.trim().toUpperCase();
    if (newProdDescriptionAr.trim()) payload['descriptionAr'] = newProdDescriptionAr.trim();
    if (newProdVolumeMl.trim() && Number.isInteger(parsedVolume) && parsedVolume > 0) payload['volumeMl'] = parsedVolume;
    if (newProdStock.trim() && Number.isInteger(parsedStock) && parsedStock >= 0) payload['initialStock'] = parsedStock;
    if (newProdImageUrl) payload['imageUrl'] = newProdImageUrl;

    const res = await authFetch('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (res.ok) {
      setNewProdNameAr('');
      setNewProdPrice('');
      setNewProdVolumeMl('');
      setNewProdNameEn('');
      setNewProdSlug('');
      setNewProdDescriptionAr('');
      setNewProdImageUrl('');
      setNewProdImageName('');
      setNewProdSku('');
      setNewProdStock('');
      await loadTabData('products');
      await reloadStore(true);
      pushToast(locale === 'ar' ? 'تمت إضافة العطر بنجاح' : 'Product created', 'success');
    } else {
      pushToast(json.error || 'Failed to create product', 'error');
    }
  }

  function startEditProduct(p: any) {
    if (editingProdId === p.id) {
      setEditingProdId(null);
      return;
    }
    const firstVar = p.variants[0];
    setEditingProdId(p.id);
    setEditProdNameAr(p.nameAr || '');
    setEditProdNameEn(p.nameEn || '');
    setEditProdFeatured(Boolean(p.isFeatured));
    setEditProdVariantId(firstVar?.id ?? 0);
    setEditProdPrice(firstVar ? String(firstVar.priceSar) : '');
    setEditProdSalePrice(firstVar && firstVar.salePriceSar !== null ? String(firstVar.salePriceSar) : '');
  }

  async function handleSaveProductEdit(e: React.FormEvent, productId: number) {
    e.preventDefault();
    const res = await authFetch(`/api/admin/products/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        nameAr: editProdNameAr.trim(),
        nameEn: editProdNameEn.trim(),
        isFeatured: editProdFeatured,
        ...(editProdVariantId && Number(editProdPrice) > 0
          ? {
              variantId: editProdVariantId,
              priceSar: Number(editProdPrice),
              salePriceSar: editProdSalePrice.trim() ? Number(editProdSalePrice) : null,
            }
          : {}),
      }),
    });
    if (res.ok) {
      setEditingProdId(null);
      await loadTabData('products');
      await reloadStore(true);
      pushToast(locale === 'ar' ? 'تم تحديث العطر' : 'Product updated', 'success');
    } else {
      const json = await res.json().catch(() => ({}));
      pushToast(json.error || 'Update failed', 'error');
    }
  }

  async function toggleProductPublish(id: number, current: boolean) {
    const res = await authFetch(`/api/admin/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: !current }),
    });
    if (res.ok) {
      await loadTabData('products');
      await reloadStore(true);
    }
  }

  async function deleteOrArchiveProduct(id: number) {
    const res = await authFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      await loadTabData('products');
      await reloadStore(true);
      pushToast(data.archived ? 'Product archived (referenced by orders)' : 'Product deleted', 'info');
    } else {
      pushToast('Could not remove product', 'error');
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ slug: newCatSlug.trim().toLowerCase(), nameAr: newCatAr.trim(), nameEn: newCatEn.trim() }),
    });
    if (res.ok) {
      setNewCatSlug('');
      setNewCatAr('');
      setNewCatEn('');
      await reloadStore(true);
      pushToast('Category added', 'success');
    } else {
      pushToast('Category creation failed', 'error');
    }
  }

  async function handleCreateBrand(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/admin/brands', {
      method: 'POST',
      body: JSON.stringify({ slug: newBrandSlug.trim().toLowerCase(), nameAr: newBrandAr.trim(), nameEn: newBrandEn.trim(), originCountry: 'GCC' }),
    });
    if (res.ok) {
      setNewBrandSlug('');
      setNewBrandAr('');
      setNewBrandEn('');
      await reloadStore(true);
      pushToast('Brand added', 'success');
    } else {
      pushToast('Brand creation failed', 'error');
    }
  }

  async function adjustInventory(variantId: number, delta: number) {
    const res = await authFetch('/api/admin/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify({ variantId, delta, reason: 'Manual admin stock adjustment' }),
    });
    if (res.ok) {
      await loadTabData('inventory');
      await reloadStore(true);
      pushToast('Inventory updated', 'success');
    }
  }

  async function updateOrder(orderId: number, patch: Record<string, unknown>) {
    const res = await authFetch(`/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await loadTabData('orders');
      pushToast('Order updated', 'success');
    } else {
      const errJson = await res.json().catch(() => ({}));
      pushToast(errJson.error || 'Order update failed', 'error');
    }
  }

  async function handleRunReconciliation(provider: string = 'all') {
    setReconcileBusy(true);
    try {
      const res = await authFetch('/api/admin/payments/reconcile', {
        method: 'POST',
        body: JSON.stringify({ provider }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reconciliation failed');
      await loadTabData('payments');
      const run = json.run;
      pushToast(
        locale === 'ar'
          ? `اكتملت المطابقة: فحص ${run.checkedCount} · متطابق ${run.matchedCount} · تعارض ${run.mismatchCount}`
          : `Reconciliation complete: ${run.checkedCount} checked, ${run.matchedCount} matched, ${run.mismatchCount} mismatched`,
        run.mismatchCount > 0 ? 'error' : 'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reconciliation error', 'error');
    } finally {
      setReconcileBusy(false);
    }
  }

  async function handleAdminCreateRefund(e: React.FormEvent) {
    e.preventDefault();
    setCreatingRefund(true);
    try {
      const amt = adminNewRefundAmount.trim() ? Number(adminNewRefundAmount) : undefined;
      const res = await authFetch('/api/admin/refunds', {
        method: 'POST',
        body: JSON.stringify({
          orderNumber: adminNewRefundOrder.trim(),
          ...(amt !== undefined && Number.isFinite(amt) && amt > 0 ? { requestedAmountCurrency: amt } : {}),
          reason: adminNewRefundReason.trim(),
          idempotencyKey: `adm_${adminNewRefundOrder.trim()}_${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create refund request');
      setAdminNewRefundOrder('');
      setAdminNewRefundAmount('');
      setAdminNewRefundReason('');
      await loadTabData('payments');
      pushToast(locale === 'ar' ? 'تم إنشاء طلب الاسترداد بنجاح' : 'Refund request created', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refund creation error', 'error');
    } finally {
      setCreatingRefund(false);
    }
  }

  async function handleReviewRefund(refundId: number, decision: 'under_review' | 'approve' | 'reject') {
    setRefundBusyId(refundId);
    try {
      const edit = refundReviewEdits[refundId];
      const parsedAmt = edit?.approvedAmount?.trim() ? Number(edit.approvedAmount) : undefined;
      const res = await authFetch(`/api/admin/refunds/${refundId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          ...(decision === 'approve' && parsedAmt && Number.isFinite(parsedAmt) ? { approvedAmountCurrency: parsedAmt } : {}),
          ...(edit?.adminNote?.trim() ? { adminNote: edit.adminNote.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Review action failed');
      await loadTabData('payments');
      pushToast(
        locale === 'ar' ? 'تم تحديث حالة طلب الاسترداد' : 'Refund review status updated',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Review failed', 'error');
    } finally {
      setRefundBusyId(null);
    }
  }

  async function handleExecuteRefund(refundId: number) {
    setRefundBusyId(refundId);
    try {
      const res = await authFetch(`/api/admin/refunds/${refundId}/execute`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Refund execution failed');
      await loadTabData('payments');
      await reloadStore(true);
      pushToast(
        locale === 'ar'
          ? `حالة التنفيذ عبر البوابة: ${json.refund?.status}`
          : `Gateway execution outcome: ${json.refund?.status}`,
        json.refund?.status === 'refund_succeeded' ? 'success' : 'info',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Execution failed', 'error');
    } finally {
      setRefundBusyId(null);
    }
  }

  async function handleCreateCoupon(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code: couponCode.trim().toUpperCase(),
        discountType: couponType,
        discountValue: Number(couponValue),
        minOrderSar: Number(couponMinOrder),
      }),
    });
    if (res.ok) {
      setCouponCode('');
      await loadTabData('coupons');
      pushToast('Coupon created', 'success');
    } else {
      pushToast('Could not create coupon', 'error');
    }
  }

  async function toggleCoupon(id: number, current: boolean) {
    const res = await authFetch(`/api/admin/coupons/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !current }),
    });
    if (res.ok) {
      await loadTabData('coupons');
      pushToast('Coupon status updated', 'success');
    }
  }

  async function saveShippingZone(zoneId: number) {
    const edit = shippingEdits[zoneId];
    if (!edit) return;
    const res = await authFetch(`/api/admin/shipping/${zoneId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        standardFeeSar: Number(edit.standardFeeSar),
        expressFeeSar: Number(edit.expressFeeSar),
        freeShippingThresholdSar: Number(edit.freeShippingThresholdSar),
        codAvailable: edit.codAvailable,
      }),
    });
    if (res.ok) {
      await loadTabData('shipping');
      await reloadStore(true);
      pushToast('GCC shipping zone saved', 'success');
    } else {
      pushToast('Shipping update failed', 'error');
    }
  }

  async function handleSaveBrand(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/admin/cms/brand', {
      method: 'PATCH',
      body: JSON.stringify({
        nameAr: brandNameAr,
        nameEn: brandNameEn,
        taglineAr: brandTagAr,
        taglineEn: brandTagEn,
        supportEmail: brandEmail.trim() || 'concierge@maisonalareeq.com',
        supportPhone: brandPhone.trim() || '+966 11 000 0000',
      }),
    });
    if (res.ok) {
      await reloadStore(true);
      pushToast('Store brand updated', 'success');
    } else {
      pushToast('Failed to update brand identity', 'error');
    }
  }

  async function handleSaveCmsPage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCmsSlug) return;
    const res = await authFetch(`/api/admin/cms/pages/${selectedCmsSlug}`, {
      method: 'PATCH',
      body: JSON.stringify({
        titleAr: cmsTitleAr,
        titleEn: cmsTitleEn,
        bodyAr: cmsBodyAr,
        bodyEn: cmsBodyEn,
      }),
    });
    if (res.ok) {
      await loadTabData('cms');
      await reloadStore(true);
      pushToast('CMS page saved', 'success');
    } else {
      pushToast('Failed to save CMS page', 'error');
    }
  }

  async function downloadCsvReport() {
    const res = await authFetch('/api/admin/reports?format=csv');
    if (!res.ok) return;
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gcc-sales-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-8 py-10 space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#24211D] pb-5">
        <div>
          <h1 className="font-display text-3xl text-[#F5F2EB]">
            {locale === 'ar' ? 'لوحة إدارة المنصة' : 'Platform Administration'}
          </h1>
          <p className="text-xs text-[#A39A8A] mt-1">
            {authStatus.email} · {authStatus.roles.join(', ')}
          </p>
        </div>
        <LuxuryButton
          variant="secondary"
          onClick={() => {
            setAdminSession(null, null);
            void checkAdminStatus();
          }}
        >
          {locale === 'ar' ? 'قفل اللوحة' : 'Lock Console'}
        </LuxuryButton>
      </header>

      {/* Admin Module Tabs */}
      <nav aria-label="Admin Modules" className="flex flex-wrap gap-1.5">
        {visibleTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              tab === key
                ? 'bg-[#C9A96E] text-[#0B0B0C]'
                : 'bg-[#121214] text-[#D0C8B8] border border-[#24211D] hover:border-[#C9A96E]/50'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* 1. Overview */}
      {tab === 'overview' && overview && (
        <section className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 tabular-nums">
            {[
              [locale === 'ar' ? 'إجمالي الإيرادات' : 'Revenue', formatCurrency(overview.kpis.totalRevenueSar, currency, locale)],
              [locale === 'ar' ? 'إجمالي الطلبات' : 'Total Orders', String(overview.kpis.totalOrders)],
              [locale === 'ar' ? 'متوسط الطلب' : 'Avg Order', formatCurrency(overview.kpis.averageOrderValueSar, currency, locale)],
              [locale === 'ar' ? 'العملاء' : 'Customers', String(overview.kpis.totalCustomers)],
              [locale === 'ar' ? 'طلبات معلقة' : 'Pending', String(overview.kpis.pendingOrders)],
              [locale === 'ar' ? 'تنبيهات المخزون' : 'Low Stock', String(overview.kpis.lowStockCount)],
            ].map(([label, val]) => (
              <div key={label} className="bg-[#121214] border border-[#24211D] p-4 space-y-1">
                <div className="text-xs text-[#8D8477]">{label}</div>
                <div className="text-lg font-semibold text-[#F5F2EB]">{val}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#121214] border border-[#24211D] p-5 space-y-3">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'أحدث الطلبات' : 'Recent Orders'}
              </h2>
              <div className="space-y-2 text-xs">
                {overview.recentOrders.map((o: any) => (
                  <div key={o.id} className="flex justify-between py-2 border-b border-[#1E1C19] tabular-nums">
                    <span className="font-mono-tabular text-[#C9A96E]">{o.orderNumber} · {o.countryCode}</span>
                    <span>{o.orderStatus} · {formatCurrency(Number(o.totalSar), currency, locale)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#121214] border border-[#24211D] p-5 space-y-3">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'تنبيهات انخفاض المخزون' : 'Low Stock Alerts'}
              </h2>
              {overview.lowStockAlerts.length === 0 ? (
                <p className="text-xs text-[#8D8477]">
                  {locale === 'ar' ? 'جميع المقاسات متوفرة بكميات آمنة.' : 'All SKUs are above low-stock thresholds.'}
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {overview.lowStockAlerts.map((item: any) => (
                    <div key={item.variantId} className="flex justify-between py-1.5 border-b border-[#1E1C19]">
                      <span>{locale === 'ar' ? item.productNameAr : item.productNameEn} ({item.sku})</span>
                      <span className="text-[#D4847A] font-mono-tabular">{item.quantityOnHand} left</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 2. Products */}
      {tab === 'products' && (
        <section className="space-y-6">
          <form onSubmit={handleCreateProduct} className="bg-[#121214] border border-[#24211D] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24211D] pb-3">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'إضافة عطر جديد' : 'Add New Fragrance'}
              </h2>
              <span className="text-xs text-[#9A9183]">
                {locale === 'ar' ? 'الحقول الأساسية المطلوبة: الاسم، السعر، النوع' : 'Required fields: Name, Price, Type'}
              </span>
            </div>

            {/* Required Fields: Name, Price, Type */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="block space-y-1.5 text-xs">
                <span className="text-[#E5DEC9]">
                  {locale === 'ar' ? 'اسم العطر *' : 'Perfume Name *'}
                </span>
                <input
                  required
                  value={newProdNameAr}
                  onChange={(e) => setNewProdNameAr(e.target.value)}
                  placeholder={locale === 'ar' ? 'مثال: عود ملكي خاص' : 'e.g. Royal Oud Reserve'}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="text-[#E5DEC9]">
                  {locale === 'ar' ? 'السعر (ر.س) *' : 'Price (SAR) *'}
                </span>
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder={locale === 'ar' ? 'مثال: 680' : 'e.g. 680'}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB] font-mono-tabular"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="text-[#E5DEC9]">
                  {locale === 'ar' ? 'النوع *' : 'Type *'}
                </span>
                <select
                  required
                  aria-label={locale === 'ar' ? 'النوع' : 'Type'}
                  value={newProdGender}
                  onChange={(e) => setNewProdGender(e.target.value as typeof newProdGender)}
                  className="w-full bg-[#0B0B0C] border border-[#2C2822] px-3 py-2.5 text-sm text-[#F5F2EB]"
                >
                  <option value="unisex">{locale === 'ar' ? 'للجنسين' : 'Unisex'}</option>
                  <option value="men">{locale === 'ar' ? 'رجالي' : 'Men'}</option>
                  <option value="women">{locale === 'ar' ? 'نسائي' : 'Women'}</option>
                </select>
              </label>
            </div>

            {/* Drag & Drop + Mobile Image Upload Box */}
            <div className="space-y-2">
              <span className="block text-xs text-[#A39A8A]">
                {locale === 'ar' ? 'صورة العطر (اختياري — اسحب وأفلت أو اختر من الجهاز / الجوال)' : 'Fragrance Image (Optional — Drag & Drop or Upload from Device)'}
              </span>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverImage(true);
                }}
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragOverImage(true);
                }}
                onDragLeave={() => setDragOverImage(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverImage(false);
                  const droppedFile = e.dataTransfer.files?.[0];
                  void handleImageFileSelected(droppedFile);
                }}
                onClick={() => imageFileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    imageFileInputRef.current?.click();
                  }
                }}
                className={`border-2 border-dashed p-5 transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-4 ${
                  dragOverImage
                    ? 'border-[#C9A96E] bg-[#1D1913]'
                    : 'border-[#2C2822] bg-[#0B0B0C] hover:border-[#C9A96E]/70'
                }`}
              >
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/*"
                  aria-label={locale === 'ar' ? 'رفع صورة العطر من الجهاز' : 'Upload perfume image from device'}
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    void handleImageFileSelected(picked);
                    e.currentTarget.value = '';
                  }}
                />

                {newProdImageUrl ? (
                  <div className="flex items-center gap-4 w-full justify-between">
                    <div className="flex items-center gap-4">
                      <img
                        src={newProdImageUrl}
                        alt={newProdImageName || newProdNameAr || 'Uploaded'}
                        className="w-16 h-20 object-cover border border-[#2C2822] shrink-0"
                      />
                      <div className="space-y-1 text-xs">
                        <p className="text-[#F5F2EB] font-medium">
                          {newProdImageName || (locale === 'ar' ? 'تم رفع الصورة' : 'Image uploaded')}
                        </p>
                        <p className="text-[#7EAB87]">
                          {locale === 'ar' ? 'جاهزة للحفظ مع العطر' : 'Ready to attach'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          imageFileInputRef.current?.click();
                        }}
                        className="px-3 py-1.5 border border-[#2C2822] text-xs text-[#E5DEC9] hover:border-[#C9A96E]"
                      >
                        {locale === 'ar' ? 'تغيير' : 'Replace'}
                      </button>
                      <button
                        type="button"
                        aria-label={locale === 'ar' ? 'إزالة الصورة' : 'Remove image'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setNewProdImageUrl('');
                          setNewProdImageName('');
                        }}
                        className="p-1.5 border border-[#3E2422] text-[#D4847A] hover:bg-[#211314]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
                    <div className="flex items-center gap-3 text-center sm:text-start">
                      <div className="w-11 h-11 border border-[#2C2822] bg-[#121214] flex items-center justify-center text-[#C9A96E] shrink-0">
                        <UploadCloud className="w-5 h-5" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-xs sm:text-sm text-[#F5F2EB]">
                          {uploadingImage
                            ? locale === 'ar'
                              ? 'جاري رفع الصورة ومعالجتها...'
                              : 'Uploading & optimizing image...'
                            : locale === 'ar'
                            ? 'اسحب وأفلت صورة العطر هنا'
                            : 'Drag and drop perfume photo here'}
                        </p>
                        <p className="text-[11px] text-[#8D8477]">
                          {locale === 'ar'
                            ? 'أو اضغط لاختيار صورة من الاستوديو / الكاميرا في الجوال أو الكمبيوتر'
                            : 'Or tap to upload from mobile gallery, camera, or computer'}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-2 px-4 py-2 border border-[#C9A96E]/60 text-xs text-[#C9A96E] shrink-0">
                      <ImagePlus className="w-4 h-4" />
                      {locale === 'ar' ? 'اختيار صورة' : 'Choose Image'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Details */}
            <div className="space-y-3 border-t border-[#24211D] pt-4">
              <p className="text-xs text-[#9A9183]">
                {locale === 'ar' ? 'حقول إضافية (جميعها اختيارية)' : 'Additional Details (All Optional)'}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                <input
                  type="number"
                  min="1"
                  value={newProdVolumeMl}
                  onChange={(e) => setNewProdVolumeMl(e.target.value)}
                  placeholder={locale === 'ar' ? 'حجم العبوة مل (اختياري)' : 'Volume ml (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                />
                <input
                  value={newProdNameEn}
                  onChange={(e) => setNewProdNameEn(e.target.value)}
                  placeholder={locale === 'ar' ? 'الاسم بالإنجليزية (اختياري)' : 'English Name (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                />
                <input
                  type="number"
                  min="0"
                  value={newProdStock}
                  onChange={(e) => setNewProdStock(e.target.value)}
                  placeholder={locale === 'ar' ? 'الكمية بالمخزون (اختياري)' : 'Stock (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                />
                <input
                  value={newProdSku}
                  onChange={(e) => setNewProdSku(e.target.value)}
                  placeholder={locale === 'ar' ? 'رمز SKU (اختياري)' : 'SKU (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB] font-mono-tabular"
                />
                <input
                  value={newProdSlug}
                  onChange={(e) => setNewProdSlug(e.target.value)}
                  placeholder={locale === 'ar' ? 'الرابط المختصر (اختياري)' : 'Slug URL (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <select aria-label="Brand" value={newProdBrandId} onChange={(e) => setNewProdBrandId(Number(e.target.value))} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  {(bootstrap?.brands ?? []).map((b) => (
                    <option key={b.id} value={b.id}>{locale === 'ar' ? b.nameAr : b.nameEn}</option>
                  ))}
                </select>
                <select aria-label="Category" value={newProdCategoryId} onChange={(e) => setNewProdCategoryId(Number(e.target.value))} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  {(bootstrap?.categories ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{locale === 'ar' ? c.nameAr : c.nameEn}</option>
                  ))}
                </select>
                <select aria-label="Family" value={newProdFamilyId} onChange={(e) => setNewProdFamilyId(Number(e.target.value))} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  {(bootstrap?.families ?? []).map((f) => (
                    <option key={f.id} value={f.id}>{locale === 'ar' ? f.nameAr : f.nameEn}</option>
                  ))}
                </select>
                <select aria-label="Origin Style" value={newProdOriginStyle} onChange={(e) => setNewProdOriginStyle(e.target.value as typeof newProdOriginStyle)} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  <option value="oriental">{locale === 'ar' ? 'شرقي' : 'Oriental'}</option>
                  <option value="french">{locale === 'ar' ? 'فرنسي' : 'French'}</option>
                  <option value="fusion">{locale === 'ar' ? 'شرقي فرنسي' : 'Fusion'}</option>
                </select>
                <select aria-label="Concentration" value={newProdConcentration} onChange={(e) => setNewProdConcentration(e.target.value as typeof newProdConcentration)} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
                  <option value="extrait">Extrait</option>
                  <option value="edp">EDP</option>
                  <option value="edt">EDT</option>
                  <option value="oil">Oil</option>
                </select>
                <input
                  value={newProdDescriptionAr}
                  onChange={(e) => setNewProdDescriptionAr(e.target.value)}
                  placeholder={locale === 'ar' ? 'وصف مختصر (اختياري)' : 'Description (opt)'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <LuxuryButton type="submit" disabled={uploadingImage}>
                {uploadingImage
                  ? locale === 'ar' ? 'جاري رفع الصورة...' : 'Uploading image...'
                  : locale === 'ar' ? 'إضافة عطر' : 'Add Product'}
              </LuxuryButton>
            </div>
          </form>

          <div className="bg-[#121214] border border-[#24211D] overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="border-b border-[#24211D] text-[#A39A8A]">
                <tr>
                  <th className="p-3 text-start">Name</th>
                  <th className="p-3 text-start">Brand</th>
                  <th className="p-3 text-start">Variants / SKUs</th>
                  <th className="p-3 text-start">Status</th>
                  <th className="p-3 text-start">Action</th>
                </tr>
              </thead>
              <tbody>
                {adminProducts.map((p) => (
                  <React.Fragment key={p.id}>
                    <tr className="border-b border-[#1E1C19]">
                      <td className="p-3 text-[#F5F2EB]">{locale === 'ar' ? p.nameAr : p.nameEn}</td>
                      <td className="p-3 text-[#A39A8A]">{locale === 'ar' ? p.brand.nameAr : p.brand.nameEn}</td>
                      <td className="p-3 font-mono-tabular text-[#D0C8B8]">
                        {p.variants.map((v: any) => `${v.volumeMl}ml:${v.availableStock}`).join(' · ')}
                      </td>
                      <td className="p-3">{p.isPublished ? 'Published' : 'Unpublished'}</td>
                      <td className="p-3 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => startEditProduct(p)}
                          className="text-[#F5F2EB] hover:text-[#C9A96E]"
                        >
                          {editingProdId === p.id
                            ? locale === 'ar' ? 'إغلاق' : 'Close'
                            : locale === 'ar' ? 'تعديل' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProductPublish(p.id, p.isPublished)}
                          className="text-[#C9A96E] hover:underline"
                        >
                          {p.isPublished ? 'Unpublish' : 'Publish'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteOrArchiveProduct(p.id)}
                          className="text-[#D4847A] hover:underline"
                        >
                          {locale === 'ar' ? 'حذف/أرشفة' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                    {editingProdId === p.id && (
                      <tr className="border-b border-[#24211D] bg-[#0B0B0C]">
                        <td colSpan={5} className="p-4">
                          <form onSubmit={(e) => handleSaveProductEdit(e, p.id)} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-center">
                            <input required value={editProdNameAr} onChange={(e) => setEditProdNameAr(e.target.value)} placeholder="الاسم بالعربية" className="bg-[#121214] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]" />
                            <input required value={editProdNameEn} onChange={(e) => setEditProdNameEn(e.target.value)} placeholder="English Name" className="bg-[#121214] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]" />
                            <select
                              aria-label="Variant"
                              value={editProdVariantId}
                              onChange={(e) => {
                                const vId = Number(e.target.value);
                                const v = p.variants.find((x: any) => x.id === vId);
                                setEditProdVariantId(vId);
                                if (v) {
                                  setEditProdPrice(String(v.priceSar));
                                  setEditProdSalePrice(v.salePriceSar !== null ? String(v.salePriceSar) : '');
                                }
                              }}
                              className="bg-[#121214] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]"
                            >
                              {p.variants.map((v: any) => (
                                <option key={v.id} value={v.id}>{v.volumeMl}ml ({v.sku})</option>
                              ))}
                            </select>
                            <input type="number" step="0.01" value={editProdPrice} onChange={(e) => setEditProdPrice(e.target.value)} placeholder="Price SAR" className="bg-[#121214] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]" />
                            <input type="number" step="0.01" value={editProdSalePrice} onChange={(e) => setEditProdSalePrice(e.target.value)} placeholder="Sale Price (opt)" className="bg-[#121214] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]" />
                            <div className="flex items-center justify-between gap-3">
                              <label className="inline-flex items-center gap-1.5 text-xs text-[#D0C8B8]">
                                <input type="checkbox" checked={editProdFeatured} onChange={(e) => setEditProdFeatured(e.target.checked)} className="accent-[#C9A96E]" />
                                <span>{locale === 'ar' ? 'مميز' : 'Featured'}</span>
                              </label>
                              <button type="submit" className="px-3 py-1.5 bg-[#C9A96E] text-[#0B0B0C] font-medium">
                                {locale === 'ar' ? 'حفظ' : 'Save'}
                              </button>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleCreateCategory} className="bg-[#121214] border border-[#24211D] p-5 space-y-3">
              <h3 className="font-display text-lg text-[#F5F2EB]">{locale === 'ar' ? 'إضافة تصنيف جديد' : 'Add Category'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required value={newCatSlug} onChange={(e) => setNewCatSlug(e.target.value)} placeholder="slug" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={newCatAr} onChange={(e) => setNewCatAr(e.target.value)} placeholder="الاسم بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={newCatEn} onChange={(e) => setNewCatEn(e.target.value)} placeholder="English Name" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
              </div>
              <LuxuryButton type="submit" variant="secondary">{locale === 'ar' ? 'حفظ التصنيف' : 'Save Category'}</LuxuryButton>
            </form>

            <form onSubmit={handleCreateBrand} className="bg-[#121214] border border-[#24211D] p-5 space-y-3">
              <h3 className="font-display text-lg text-[#F5F2EB]">{locale === 'ar' ? 'إضافة دار عطور' : 'Add Perfume Brand'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required value={newBrandSlug} onChange={(e) => setNewBrandSlug(e.target.value)} placeholder="brand-slug" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={newBrandAr} onChange={(e) => setNewBrandAr(e.target.value)} placeholder="الاسم بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
                <input required value={newBrandEn} onChange={(e) => setNewBrandEn(e.target.value)} placeholder="English Name" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
              </div>
              <LuxuryButton type="submit" variant="secondary">{locale === 'ar' ? 'حفظ الدار' : 'Save Brand'}</LuxuryButton>
            </form>
          </div>
        </section>
      )}

      {/* 3. Inventory */}
      {tab === 'inventory' && (
        <section className="space-y-6">
          <div className="bg-[#121214] border border-[#24211D] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-[#24211D] text-[#A39A8A]">
                <tr>
                  <th className="p-3 text-start">SKU</th>
                  <th className="p-3 text-start">Product</th>
                  <th className="p-3 text-start">On Hand</th>
                  <th className="p-3 text-start">Adjust</th>
                </tr>
              </thead>
              <tbody>
                {invData.inventory.map((row) => (
                  <tr key={row.variantId} className="border-b border-[#1E1C19]">
                    <td className="p-3 font-mono-tabular text-[#C9A96E]">{row.sku}</td>
                    <td className="p-3">{locale === 'ar' ? row.productNameAr : row.productNameEn} ({row.volumeMl} ml)</td>
                    <td className="p-3 font-mono-tabular">{row.quantityOnHand}</td>
                    <td className="p-3 flex gap-2">
                      <button type="button" onClick={() => adjustInventory(row.variantId, 5)} className="px-2 py-1 border border-[#2C2822] hover:border-[#C9A96E]">+5</button>
                      <button type="button" onClick={() => adjustInventory(row.variantId, -1)} className="px-2 py-1 border border-[#2C2822] hover:border-[#C9A96E]">-1</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 4. Orders */}
      {tab === 'orders' && (
        <section className="space-y-4">
          {ordersData.map((ord) => (
            <div key={ord.id} className="bg-[#121214] border border-[#24211D] p-5 space-y-3">
              <div className="flex flex-wrap justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-mono-tabular text-sm text-[#C9A96E]">{ord.orderNumber}</div>
                  <div className="text-xs text-[#A39A8A]">
                    {ord.customerName} ({ord.guestEmail}) · {ord.city}, {ord.countryCode}
                    {ord.deliveryLat && ord.deliveryLng && (
                      <>
                        {' · '}
                        <a
                          href={`https://www.google.com/maps?q=${encodeURIComponent(`${ord.deliveryLat},${ord.deliveryLng}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#C9A96E] underline"
                        >
                          {locale === 'ar' ? 'موقع الخريطة' : 'Map Pin'}
                        </a>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-xs text-end tabular-nums">
                  <div className="text-sm font-semibold text-[#F5F2EB]">
                    {formatCurrency(Number(ord.totalSar), currency, locale)}
                  </div>
                  <div className="text-[#8D8477]">
                    {ord.paymentMethod.toUpperCase()} · {ord.paymentStatus} · {ord.orderStatus}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E1C19]">
                {ord.paymentMethod === 'cod' && ord.paymentStatus !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => updateOrder(ord.id, { orderStatus: 'confirmed', paymentStatus: 'paid' })}
                    className="px-3 py-1 text-xs border border-[#C9A96E] text-[#C9A96E] hover:bg-[#C9A96E] hover:text-[#0B0B0C]"
                  >
                    {locale === 'ar' ? 'تأكيد الدفع عند الاستلام' : 'Confirm COD Collected'}
                  </button>
                )}
                <input
                  type="text"
                  aria-label={`Tracking number for ${ord.orderNumber}`}
                  value={trackingEdits[ord.id] ?? ord.shipment?.trackingNumber ?? ''}
                  onChange={(e) => setTrackingEdits((prev) => ({ ...prev, [ord.id]: e.target.value }))}
                  placeholder={locale === 'ar' ? 'رقم التتبع' : 'Tracking #'}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-2.5 py-1 text-xs text-[#F5F2EB] font-mono-tabular w-36"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateOrder(ord.id, {
                      orderStatus: 'shipped',
                      shipmentStatus: 'dispatched',
                      trackingNumber: (trackingEdits[ord.id] ?? '').trim() || `GCC-${ord.id}8841`,
                    })
                  }
                  className="px-3 py-1 text-xs border border-[#2C2822] text-[#F5F2EB] hover:border-[#C9A96E]"
                >
                  {locale === 'ar' ? 'تحديث: تم الشحن' : 'Mark Dispatched'}
                </button>
                <button
                  type="button"
                  onClick={() => updateOrder(ord.id, { orderStatus: 'delivered', shipmentStatus: 'delivered' })}
                  className="px-3 py-1 text-xs border border-[#2C2822] text-[#F5F2EB] hover:border-[#C9A96E]"
                >
                  {locale === 'ar' ? 'تم التسليم' : 'Mark Delivered'}
                </button>
                {ord.orderStatus !== 'cancelled' &&
                  ord.orderStatus !== 'refunded' &&
                  (ord.paymentMethod === 'online' &&
                  (ord.paymentStatus === 'paid' || ord.paymentStatus === 'partially_refunded') ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminNewRefundOrder(ord.orderNumber);
                        setTab('payments');
                      }}
                      className="px-3 py-1 text-xs border border-[#C9A96E] text-[#C9A96E] hover:bg-[#C9A96E] hover:text-[#0B0B0C]"
                    >
                      {locale === 'ar' ? 'إدارة الاسترداد المالي' : 'Manage Refund'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateOrder(ord.id, { orderStatus: 'cancelled' })}
                      className="px-3 py-1 text-xs border border-[#8D413D] text-[#D4847A]"
                    >
                      {locale === 'ar' ? 'إلغاء واسترجاع المخزون' : 'Cancel & Restock'}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 5. Customers */}
      {tab === 'customers' && (
        <div className="bg-[#121214] border border-[#24211D] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-[#24211D] text-[#A39A8A]">
              <tr>
                <th className="p-3 text-start">Name</th>
                <th className="p-3 text-start">Email</th>
                <th className="p-3 text-start">Orders</th>
                <th className="p-3 text-start">Total Spend</th>
              </tr>
            </thead>
            <tbody>
              {customersData.map((c) => (
                <tr key={c.id} className="border-b border-[#1E1C19]">
                  <td className="p-3 text-[#F5F2EB]">{c.fullName}</td>
                  <td className="p-3 text-[#A39A8A]">{c.email}</td>
                  <td className="p-3 font-mono-tabular">{c.orderCount}</td>
                  <td className="p-3 tabular-nums">{formatCurrency(c.totalSpentSar, currency, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 6. Coupons */}
      {tab === 'coupons' && (
        <section className="space-y-6">
          <form onSubmit={handleCreateCoupon} className="bg-[#121214] border border-[#24211D] p-5 grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input required value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="CODE20" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB] uppercase font-mono-tabular" />
            <select value={couponType} onChange={(e) => setCouponType(e.target.value as 'percentage' | 'fixed')} className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]">
              <option value="percentage">Percentage %</option>
              <option value="fixed">Fixed SAR</option>
            </select>
            <input required type="number" value={couponValue} onChange={(e) => setCouponValue(e.target.value)} placeholder="Value" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
            <input required type="number" value={couponMinOrder} onChange={(e) => setCouponMinOrder(e.target.value)} placeholder="Min Order SAR" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
            <LuxuryButton type="submit">{locale === 'ar' ? 'إنشاء كوبون' : 'Create Coupon'}</LuxuryButton>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {couponsData.map((c) => (
              <div key={c.id} className="bg-[#121214] border border-[#24211D] p-4 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-mono-tabular text-sm text-[#C9A96E]">{c.code}</span>
                  <button
                    type="button"
                    onClick={() => toggleCoupon(c.id, c.isActive)}
                    className={`px-2 py-0.5 border ${c.isActive ? 'border-[#9EC48F] text-[#9EC48F]' : 'border-[#8D8477] text-[#8D8477]'}`}
                  >
                    {c.isActive ? 'Active' : 'Inactive'}
                  </button>
                </div>
                <div className="text-[#A39A8A]">
                  {c.discountType === 'percentage' ? `${c.discountValue}%` : `${c.discountValue} SAR`} · Min {c.minOrderSar} SAR · Used {c.usedCount}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 7. Shipping */}
      {tab === 'shipping' && (
        <div className="bg-[#121214] border border-[#24211D] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-[#24211D] text-[#A39A8A]">
              <tr>
                <th className="p-3 text-start">GCC Country</th>
                <th className="p-3 text-start">Standard (SAR)</th>
                <th className="p-3 text-start">Express (SAR)</th>
                <th className="p-3 text-start">Free Threshold</th>
                <th className="p-3 text-start">COD</th>
                <th className="p-3 text-start">VAT %</th>
                <th className="p-3 text-start">Save</th>
              </tr>
            </thead>
            <tbody>
              {shippingData.zones.map((z) => {
                const edit = shippingEdits[z.id] || {
                  standardFeeSar: String(z.standardFeeSar),
                  expressFeeSar: String(z.expressFeeSar),
                  freeShippingThresholdSar: String(z.freeShippingThresholdSar),
                  codAvailable: Boolean(z.codAvailable),
                };
                return (
                  <tr key={z.id} className="border-b border-[#1E1C19] tabular-nums">
                    <td className="p-3 text-[#F5F2EB]">{locale === 'ar' ? z.countryNameAr : z.countryNameEn} ({z.countryCode})</td>
                    <td className="p-3">
                      <input
                        type="number"
                        value={edit.standardFeeSar}
                        onChange={(e) => setShippingEdits((prev) => ({ ...prev, [z.id]: { ...edit, standardFeeSar: e.target.value } }))}
                        className="w-20 bg-[#0B0B0C] border border-[#2C2822] px-2 py-1 text-xs text-[#F5F2EB]"
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        value={edit.expressFeeSar}
                        onChange={(e) => setShippingEdits((prev) => ({ ...prev, [z.id]: { ...edit, expressFeeSar: e.target.value } }))}
                        className="w-20 bg-[#0B0B0C] border border-[#2C2822] px-2 py-1 text-xs text-[#F5F2EB]"
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        value={edit.freeShippingThresholdSar}
                        onChange={(e) => setShippingEdits((prev) => ({ ...prev, [z.id]: { ...edit, freeShippingThresholdSar: e.target.value } }))}
                        className="w-24 bg-[#0B0B0C] border border-[#2C2822] px-2 py-1 text-xs text-[#F5F2EB]"
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={edit.codAvailable}
                        onChange={(e) => setShippingEdits((prev) => ({ ...prev, [z.id]: { ...edit, codAvailable: e.target.checked } }))}
                        className="accent-[#C9A96E]"
                      />
                    </td>
                    <td className="p-3">{z.vatRatePercent}%</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => saveShippingZone(z.id)}
                        className="px-2.5 py-1 border border-[#C9A96E] text-[#C9A96E] hover:bg-[#C9A96E] hover:text-[#0B0B0C]"
                      >
                        {locale === 'ar' ? 'حفظ' : 'Save'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 8. Payments, Accounting Ledger, Refunds & Reconciliation */}
      {tab === 'payments' && (() => {
        const perms = authStatus?.permissions ?? [];
        const isOwner = authStatus?.roles?.includes('owner') ?? false;
        const canApproveRefund = isOwner || perms.length === 0 || hasPermission(perms, 'refunds:approve');
        const canExecuteRefund = isOwner || perms.length === 0 || hasPermission(perms, 'refunds:execute');
        const canReconcile = isOwner || perms.length === 0 || hasPermission(perms, 'payments:reconcile');
        const filteredRefunds =
          refundFilter === 'all'
            ? paymentsData.refunds
            : paymentsData.refunds.filter((r) => r.status === refundFilter);

        return (
          <section className="space-y-8">
            {/* Gateway Adapters Overview */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl text-[#F5F2EB]">
                  {locale === 'ar' ? 'بوابات الدفع الخارجي (مصر والخليج)' : 'Hosted Payment Gateway Adapters'}
                </h2>
                {canReconcile && (
                  <LuxuryButton onClick={() => void handleRunReconciliation('all')} disabled={reconcileBusy}>
                    <RefreshCw className={`w-3.5 h-3.5 ${reconcileBusy ? 'animate-spin' : ''}`} />
                    <span>
                      {reconcileBusy
                        ? locale === 'ar' ? 'جاري المطابقة...' : 'Reconciling...'
                        : locale === 'ar' ? 'تشغيل المطابقة المالية الآن' : 'Run Financial Reconciliation'}
                    </span>
                  </LuxuryButton>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {paymentsData.providers.map((p) => (
                  <div key={p.code} className="bg-[#121214] border border-[#24211D] p-4 space-y-2 text-xs">
                    <div className="flex justify-between items-start gap-2">
                      <span className="font-medium text-[#F5F2EB]">{locale === 'ar' ? p.nameAr : p.nameEn}</span>
                      <span
                        className={`px-2 py-0.5 border text-[10px] uppercase shrink-0 ${
                          p.configured
                            ? 'border-[#496A42] bg-[#121D12] text-[#9EC48F]'
                            : 'border-[#5B4728] text-[#D8B47C]'
                        }`}
                      >
                        {p.environment || (p.configured ? 'Configured' : 'Unconfigured')}
                      </span>
                    </div>
                    <p className="text-[#8D8477] leading-relaxed">{locale === 'ar' ? p.noteAr : p.noteEn}</p>
                    <div className="text-[11px] text-[#A39A8A]">
                      {locale === 'ar' ? 'العملات:' : 'Currencies:'} {(p.supportedCurrencies ?? []).join(', ')} ·{' '}
                      {p.supportsPartialRefunds ? (locale === 'ar' ? 'استرداد كلي وجزئي' : 'Full & Partial Refunds') : 'N/A'}
                    </div>
                    {p.requiredEnvVars?.length > 0 && (
                      <div className="font-mono-tabular text-[11px] text-[#7D7568] break-all">
                        {p.requiredEnvVars.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Latest Reconciliation Runs */}
            {paymentsData.reconciliationRuns.length > 0 && (
              <div className="bg-[#121214] border border-[#24211D] p-5 space-y-3 text-xs">
                <h3 className="font-display text-lg text-[#F5F2EB]">
                  {locale === 'ar' ? 'سجل المطابقة الدورية مع مزود الدفع' : 'Reconciliation Runs'}
                </h3>
                <div className="space-y-2">
                  {paymentsData.reconciliationRuns.slice(0, 5).map((run) => (
                    <div key={run.id} className="flex flex-wrap justify-between gap-3 py-2 border-b border-[#1E1C19] tabular-nums">
                      <div>
                        <span className="font-mono-tabular text-[#C9A96E] uppercase">{run.provider}</span>
                        <span className="text-[#8D8477] ms-3">
                          {new Date(run.createdAt).toLocaleString()} · {run.triggeredByEmail}
                        </span>
                      </div>
                      <div className="flex gap-4">
                        <span>{locale === 'ar' ? 'فحص:' : 'Checked:'} {run.checkedCount}</span>
                        <span className="text-[#9EC48F]">{locale === 'ar' ? 'متطابق:' : 'Matched:'} {run.matchedCount}</span>
                        <span className={run.mismatchCount > 0 ? 'text-[#D4847A] font-semibold' : 'text-[#8D8477]'}>
                          {locale === 'ar' ? 'تعارض:' : 'Mismatch:'} {run.mismatchCount}
                        </span>
                        <span className={run.underReviewCount > 0 ? 'text-[#D8B47C]' : 'text-[#8D8477]'}>
                          {locale === 'ar' ? 'مراجعة:' : 'Review:'} {run.underReviewCount}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Refund Management Queue */}
            <div className="bg-[#121214] border border-[#24211D] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24211D] pb-3">
                <h2 className="font-display text-xl text-[#F5F2EB]">
                  {locale === 'ar' ? 'إدارة طلبات الاسترداد المالي' : 'Refund Management Queue'} ({filteredRefunds.length})
                </h2>
                <select
                  aria-label={locale === 'ar' ? 'تصفية حالة الاسترداد' : 'Filter refund status'}
                  value={refundFilter}
                  onChange={(e) => setRefundFilter(e.target.value as 'all' | RefundStatus)}
                  className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]"
                >
                  <option value="all">{locale === 'ar' ? 'جميع الحالات' : 'All Refund Statuses'}</option>
                  {(Object.keys(REFUND_STATUS_META) as RefundStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {locale === 'ar' ? REFUND_STATUS_META[st].ar : REFUND_STATUS_META[st].en}
                    </option>
                  ))}
                </select>
              </div>

              {canApproveRefund && (
                <form onSubmit={handleAdminCreateRefund} className="bg-[#0B0B0C] border border-[#24211D] p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
                  <label className="block space-y-1 text-[#A39A8A]">
                    <span>{locale === 'ar' ? 'رقم الطلب *' : 'Order Number *'}</span>
                    <input
                      required
                      value={adminNewRefundOrder}
                      onChange={(e) => setAdminNewRefundOrder(e.target.value)}
                      placeholder="ORD-XXXXXX-XXXX"
                      className="w-full bg-[#121214] border border-[#2C2822] px-3 py-2 text-[#F5F2EB] font-mono-tabular"
                    />
                  </label>
                  <label className="block space-y-1 text-[#A39A8A]">
                    <span>{locale === 'ar' ? 'المبلغ بعملة الطلب (فارغ = كامل المتبقي)' : 'Amount (blank = full remaining)'}</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={adminNewRefundAmount}
                      onChange={(e) => setAdminNewRefundAmount(e.target.value)}
                      placeholder={locale === 'ar' ? 'استرداد كامل أو جزئي' : 'Optional partial amount'}
                      className="w-full bg-[#121214] border border-[#2C2822] px-3 py-2 text-[#F5F2EB] font-mono-tabular"
                    />
                  </label>
                  <label className="block space-y-1 text-[#A39A8A]">
                    <span>{locale === 'ar' ? 'سبب الاسترداد *' : 'Refund Reason *'}</span>
                    <input
                      required
                      minLength={5}
                      value={adminNewRefundReason}
                      onChange={(e) => setAdminNewRefundReason(e.target.value)}
                      placeholder={locale === 'ar' ? 'مثال: إلغاء قبل الشحن / فرق شحن' : 'e.g. Cancelled pre-dispatch'}
                      className="w-full bg-[#121214] border border-[#2C2822] px-3 py-2 text-[#F5F2EB]"
                    />
                  </label>
                  <LuxuryButton type="submit" disabled={creatingRefund}>
                    {creatingRefund
                      ? locale === 'ar' ? 'جاري الإنشاء...' : 'Creating...'
                      : locale === 'ar' ? 'فتح طلب استرداد' : 'Open Refund Request'}
                  </LuxuryButton>
                </form>
              )}

              {filteredRefunds.length === 0 ? (
                <p className="text-xs text-[#8D8477]">
                  {locale === 'ar' ? 'لا توجد طلبات استرداد مطابقة.' : 'No refund requests match this filter.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredRefunds.map((ref) => {
                    const meta = REFUND_STATUS_META[ref.status as RefundStatus] ?? REFUND_STATUS_META.refund_requested;
                    const rCurrency = (ref.currency || 'EGP') as GccCurrencyCode;
                    const edit = refundReviewEdits[ref.id] || {
                      approvedAmount: String(ref.approvedAmountCurrency ?? ref.requestedAmountCurrency),
                      adminNote: ref.adminNote || '',
                    };
                    const isBusy = refundBusyId === ref.id;

                    return (
                      <div key={ref.id} className="bg-[#0B0B0C] border border-[#24211D] p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap justify-between items-start gap-2">
                          <div>
                            <span className="font-mono-tabular text-sm text-[#C9A96E]">{ref.refundNumber}</span>
                            <span className="text-[#A39A8A] ms-3 font-mono-tabular">
                              {ref.orderNumber} · {ref.customerEmail}
                            </span>
                          </div>
                          <span className={`px-2.5 py-0.5 border text-[11px] ${meta.badgeClass}`}>
                            {locale === 'ar' ? meta.ar : meta.en}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums text-[#D0C8B8]">
                          <div>
                            <div className="text-[#8D8477]">{locale === 'ar' ? 'المطلوب' : 'Requested'}</div>
                            <div>{formatExactCurrency(Number(ref.requestedAmountCurrency), rCurrency, locale)}</div>
                          </div>
                          <div>
                            <div className="text-[#8D8477]">{locale === 'ar' ? 'المعتمد' : 'Approved'}</div>
                            <div>
                              {ref.approvedAmountCurrency !== null
                                ? formatExactCurrency(Number(ref.approvedAmountCurrency), rCurrency, locale)
                                : '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8D8477]">{locale === 'ar' ? 'المسترد فعلياً' : 'Refunded'}</div>
                            <div className="text-[#9EC48F]">
                              {formatExactCurrency(Number(ref.refundedAmountCurrency), rCurrency, locale)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8D8477]">{locale === 'ar' ? 'مرجع المعاملة' : 'Orig Tx Ref'}</div>
                            <div className="font-mono-tabular truncate">{ref.originalTransactionRef || '—'}</div>
                          </div>
                          <div>
                            <div className="text-[#8D8477]">{locale === 'ar' ? 'مرجع الاسترداد' : 'Ext Refund Ref'}</div>
                            <div className="font-mono-tabular text-[#C9A96E] truncate">{ref.externalRefundRef || '—'}</div>
                          </div>
                        </div>

                        <div className="text-[#B6AEA0]">
                          <span className="text-[#8D8477]">{locale === 'ar' ? 'السبب:' : 'Reason:'}</span> {ref.reason}
                          {ref.reviewedByEmail && (
                            <span className="text-[#8D8477] ms-3">
                              {locale === 'ar' ? 'اعتمد بواسطة:' : 'Reviewed by:'} {ref.reviewedByEmail}
                            </span>
                          )}
                          {ref.executedByEmail && (
                            <span className="text-[#8D8477] ms-3">
                              {locale === 'ar' ? 'نُفّذ بواسطة:' : 'Executed by:'} {ref.executedByEmail}
                            </span>
                          )}
                        </div>

                        {ref.failureReason && (
                          <div className="text-[#D4847A] bg-[#211314] border border-[#8D413D] px-3 py-2">
                            {ref.failureReason}
                          </div>
                        )}

                        {ref.status !== 'refund_succeeded' && ref.status !== 'refund_rejected' && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E1C19]">
                            {(ref.status === 'refund_requested' || ref.status === 'refund_under_review') && canApproveRefund && (
                              <>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={edit.approvedAmount}
                                  onChange={(e) =>
                                    setRefundReviewEdits((prev) => ({
                                      ...prev,
                                      [ref.id]: { ...edit, approvedAmount: e.target.value },
                                    }))
                                  }
                                  aria-label={`Approved amount for ${ref.refundNumber}`}
                                  className="w-28 bg-[#121214] border border-[#2C2822] px-2.5 py-1 text-xs text-[#F5F2EB] font-mono-tabular"
                                />
                                <input
                                  type="text"
                                  value={edit.adminNote}
                                  onChange={(e) =>
                                    setRefundReviewEdits((prev) => ({
                                      ...prev,
                                      [ref.id]: { ...edit, adminNote: e.target.value },
                                    }))
                                  }
                                  placeholder={locale === 'ar' ? 'ملاحظة إدارية (اختياري)' : 'Admin note (opt)'}
                                  className="w-44 bg-[#121214] border border-[#2C2822] px-2.5 py-1 text-xs text-[#F5F2EB]"
                                />
                                {ref.status === 'refund_requested' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleReviewRefund(ref.id, 'under_review')}
                                    className="px-3 py-1 border border-[#5B4728] text-[#D8B47C] hover:bg-[#1D1812]"
                                  >
                                    {locale === 'ar' ? 'قيد المراجعة' : 'Mark Under Review'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleReviewRefund(ref.id, 'approve')}
                                  className="px-3 py-1 border border-[#496A42] bg-[#121D12] text-[#9EC48F] hover:bg-[#1B2B1B]"
                                >
                                  {locale === 'ar' ? 'اعتماد الاسترداد' : 'Approve Refund'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleReviewRefund(ref.id, 'reject')}
                                  className="px-3 py-1 border border-[#8D413D] text-[#D4847A] hover:bg-[#211314]"
                                >
                                  {locale === 'ar' ? 'رفض' : 'Reject'}
                                </button>
                              </>
                            )}

                            {(ref.status === 'refund_approved' || ref.status === 'refund_failed') && canExecuteRefund && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleExecuteRefund(ref.id)}
                                className="px-3 py-1.5 bg-[#C9A96E] text-[#0B0B0C] font-medium hover:bg-[#D8BA82]"
                              >
                                {isBusy
                                  ? locale === 'ar' ? 'جاري التنفيذ...' : 'Executing...'
                                  : ref.status === 'refund_failed'
                                  ? locale === 'ar' ? 'إعادة تنفيذ الاسترداد عبر البوابة' : 'Retry Gateway Refund'
                                  : locale === 'ar' ? 'تنفيذ الاسترداد عبر البوابة' : 'Execute Gateway Refund'}
                              </button>
                            )}

                            {ref.status === 'refund_failed' && canApproveRefund && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewRefund(ref.id, 'reject')}
                                className="px-3 py-1 border border-[#8D413D] text-[#D4847A]"
                              >
                                {locale === 'ar' ? 'رفض نهائي' : 'Reject'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Independent Accounting Ledger Table */}
            <div className="bg-[#121214] border border-[#24211D] p-5 space-y-4">
              <h2 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'السجل المحاسبي للمدفوعات والاستردادات' : 'Independent Payments & Refunds Ledger'} ({paymentsData.ledger.length})
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="border-b border-[#24211D] text-[#A39A8A]">
                    <tr>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'الطلب' : 'Order'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'البوابة' : 'Provider'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'المرجع الخارجي' : 'Transaction Ref'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'الأصلي' : 'Original'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'المسترد' : 'Refunded'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'المتبقي' : 'Remaining'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'الرسوم' : 'Fee'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'الحالة' : 'Status'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'المطابقة' : 'Recon'}</th>
                      <th className="p-2.5 text-start">{locale === 'ar' ? 'تاريخ التأكيد' : 'Confirmed At'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentsData.ledger.map((tx) => {
                      const txCurr = (tx.currency || 'EGP') as GccCurrencyCode;
                      const stMeta = PAYMENT_STATUS_META[tx.status] ?? { ar: tx.status, en: tx.status, badgeClass: '' };
                      return (
                        <tr key={tx.id} className="border-b border-[#1E1C19] tabular-nums">
                          <td className="p-2.5 font-mono-tabular text-[#C9A96E]">{tx.orderNumber}</td>
                          <td className="p-2.5 uppercase font-mono-tabular">{tx.provider}</td>
                          <td className="p-2.5 font-mono-tabular text-[#B6AEA0]">
                            {tx.transactionReference || tx.providerSessionId || '—'}
                          </td>
                          <td className="p-2.5">{formatExactCurrency(Number(tx.originalAmount ?? tx.amountCurrency), txCurr, locale)}</td>
                          <td className="p-2.5 text-[#9EC48F]">{formatExactCurrency(Number(tx.refundedAmount ?? tx.refundedAmountCurrency ?? 0), txCurr, locale)}</td>
                          <td className="p-2.5 text-[#E5DEC9]">{formatExactCurrency(Number(tx.remainingRefundable ?? 0), txCurr, locale)}</td>
                          <td className="p-2.5 text-[#8D8477]">{formatExactCurrency(Number(tx.gatewayFeeCurrency ?? 0), txCurr, locale)}</td>
                          <td className="p-2.5">
                            <span className={`px-2 py-0.5 border text-[10px] ${stMeta.badgeClass}`}>
                              {locale === 'ar' ? stMeta.ar : stMeta.en}
                            </span>
                          </td>
                          <td className="p-2.5 font-mono-tabular">
                            <span
                              className={
                                tx.reconciliationStatus === 'matched'
                                  ? 'text-[#9EC48F]'
                                  : tx.reconciliationStatus === 'mismatch'
                                  ? 'text-[#D4847A]'
                                  : 'text-[#D8B47C]'
                              }
                            >
                              {tx.reconciliationStatus || 'unverified'}
                            </span>
                          </td>
                          <td className="p-2.5 text-[#8D8477] font-mono-tabular">
                            {tx.confirmedAt ? new Date(tx.confirmedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Webhook Events Audit Stream */}
            {paymentsData.webhookEvents.length > 0 && (
              <div className="bg-[#121214] border border-[#24211D] p-5 space-y-2 text-xs">
                <h3 className="font-display text-lg text-[#F5F2EB]">
                  {locale === 'ar' ? 'إشعارات Webhook الموقّعة' : 'Verified Webhook Events'} ({paymentsData.webhookEvents.length})
                </h3>
                {paymentsData.webhookEvents.slice(0, 15).map((ev) => (
                  <div key={ev.id} className="flex flex-wrap justify-between gap-2 py-1.5 border-b border-[#1E1C19] font-mono-tabular">
                    <span>
                      <span className="text-[#C9A96E] uppercase">{ev.provider}</span> · {ev.eventType} · {ev.externalEventId}
                    </span>
                    <span className={ev.signatureVerified ? 'text-[#9EC48F]' : 'text-[#D4847A]'}>
                      {ev.signatureVerified ? 'SIG VERIFIED' : 'SIG FAILED'} · {new Date(ev.processedAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* 9. CMS & Brand */}
      {tab === 'cms' && (
        <section className="space-y-8">
          <form onSubmit={handleSaveBrand} className="bg-[#121214] border border-[#24211D] p-6 space-y-4">
            <h2 className="font-display text-xl text-[#F5F2EB]">
              {locale === 'ar' ? 'تخصيص اسم وهوية المتجر' : 'Configurable Store Brand Identity'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input value={brandNameAr} onChange={(e) => setBrandNameAr(e.target.value)} placeholder="الاسم بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input value={brandNameEn} onChange={(e) => setBrandNameEn(e.target.value)} placeholder="English Brand Name" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input value={brandTagAr} onChange={(e) => setBrandTagAr(e.target.value)} placeholder="الوصف المختصر بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input value={brandTagEn} onChange={(e) => setBrandTagEn(e.target.value)} placeholder="English Tagline" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input type="email" value={brandEmail} onChange={(e) => setBrandEmail(e.target.value)} placeholder="Support Email" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input type="tel" value={brandPhone} onChange={(e) => setBrandPhone(e.target.value)} placeholder="Support Phone (+966...)" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
            </div>
            <LuxuryButton type="submit">{locale === 'ar' ? 'حفظ هوية المتجر' : 'Save Brand Identity'}</LuxuryButton>
          </form>

          <form onSubmit={handleSaveCmsPage} className="bg-[#121214] border border-[#24211D] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-xl text-[#F5F2EB]">
                {locale === 'ar' ? 'تحرير صفحات السياسات والمحتوى' : 'CMS Static & Policy Pages'}
              </h3>
              <select
                value={selectedCmsSlug}
                onChange={(e) => {
                  const p = cmsData.pages.find((x: any) => x.slug === e.target.value);
                  setSelectedCmsSlug(e.target.value);
                  if (p) {
                    setCmsTitleAr(p.titleAr);
                    setCmsTitleEn(p.titleEn);
                    setCmsBodyAr(p.bodyAr);
                    setCmsBodyEn(p.bodyEn);
                  }
                }}
                className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-1.5 text-xs text-[#F5F2EB]"
              >
                {cmsData.pages.map((p: any) => (
                  <option key={p.slug} value={p.slug}>{p.slug}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input value={cmsTitleAr} onChange={(e) => setCmsTitleAr(e.target.value)} placeholder="العنوان بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <input value={cmsTitleEn} onChange={(e) => setCmsTitleEn(e.target.value)} placeholder="English Title" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-sm text-[#F5F2EB]" />
              <textarea rows={3} value={cmsBodyAr} onChange={(e) => setCmsBodyAr(e.target.value)} placeholder="المحتوى بالعربية" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
              <textarea rows={3} value={cmsBodyEn} onChange={(e) => setCmsBodyEn(e.target.value)} placeholder="English Content" className="bg-[#0B0B0C] border border-[#2C2822] px-3 py-2 text-xs text-[#F5F2EB]" />
            </div>
            <LuxuryButton type="submit">{locale === 'ar' ? 'حفظ الصفحة' : 'Save CMS Page'}</LuxuryButton>
          </form>

          <div className="bg-[#121214] border border-[#24211D] p-6 space-y-3 text-xs">
            <h3 className="font-display text-xl text-[#F5F2EB]">Newsletter Subscribers ({cmsData.newsletters.length})</h3>
            {cmsData.newsletters.map((n) => (
              <div key={n.id} className="flex justify-between py-1 border-b border-[#1E1C19]">
                <span>{n.email}</span>
                <span className="text-[#8D8477]">{n.language}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 10. Users & RBAC */}
      {tab === 'users' && (
        <div className="bg-[#121214] border border-[#24211D] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-[#24211D] text-[#A39A8A]">
              <tr>
                <th className="p-3 text-start">User</th>
                <th className="p-3 text-start">Current Role</th>
                <th className="p-3 text-start">Assign Role</th>
              </tr>
            </thead>
            <tbody>
              {usersData.users.map((u) => (
                <tr key={u.id} className="border-b border-[#1E1C19]">
                  <td className="p-3 text-[#F5F2EB]">{u.email}</td>
                  <td className="p-3 font-mono-tabular text-[#C9A96E]">{u.roles.join(', ')}</td>
                  <td className="p-3">
                    <select
                      value={u.roles[0] || 'customer'}
                      onChange={async (e) => {
                        await authFetch(`/api/admin/users/${u.id}/role`, {
                          method: 'POST',
                          body: JSON.stringify({ roleSlug: e.target.value }),
                        });
                        await loadTabData('users');
                        pushToast('Role updated', 'success');
                      }}
                      className="bg-[#0B0B0C] border border-[#2C2822] px-2 py-1 text-[#F5F2EB]"
                    >
                      {usersData.availableRoles.map((r) => (
                        <option key={r.id} value={r.slug}>{r.slug}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 11. Reports */}
      {tab === 'reports' && overview && (
        <section className="bg-[#121214] border border-[#24211D] p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl text-[#F5F2EB]">
              {locale === 'ar' ? 'تقرير المبيعات حسب دول الخليج' : 'GCC Country Sales Report'}
            </h2>
            <LuxuryButton onClick={downloadCsvReport}>
              <Download className="w-4 h-4" />
              <span>{locale === 'ar' ? 'تصدير CSV' : 'Download CSV'}</span>
            </LuxuryButton>
          </div>
          <div className="space-y-2 text-xs tabular-nums">
            {overview.salesByCountry.map((row: any) => (
              <div key={row.countryCode} className="flex justify-between py-2 border-b border-[#1E1C19]">
                <span className="font-mono-tabular">{row.countryCode}</span>
                <span>{row.orders} orders · {formatCurrency(row.revenueSar, currency, locale)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 12. Audit Logs */}
      {tab === 'audit' && (
        <div className="bg-[#121214] border border-[#24211D] p-4 space-y-2 text-xs">
          {auditData.map((log) => (
            <div key={log.id} className="flex flex-wrap justify-between gap-2 py-2 border-b border-[#1E1C19]">
              <div>
                <span className="font-mono-tabular text-[#C9A96E]">{log.action}</span>
                <span className="text-[#8D8477] ms-2">
                  {log.resourceType}:{log.resourceId} · by {log.actorEmail}
                </span>
              </div>
              <span className="text-[#7D7568] font-mono-tabular">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
