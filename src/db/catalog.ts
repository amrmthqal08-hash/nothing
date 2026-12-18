import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  brands,
  categories,
  cmsPages,
  fragranceFamilies,
  fragranceNotes,
  homepageSections,
  inventory,
  productImages,
  productNotes,
  productVariants,
  products,
  reviews,
  shippingZones,
  siteSettings,
} from './schema.ts';
import { ensureSeedData } from './seed.ts';

export interface CatalogProductDTO {
  id: number;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  subtitleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  gender: string;
  originStyle: string;
  concentration: string;
  longevityTextAr: string;
  longevityTextEn: string;
  sillageTextAr: string;
  sillageTextEn: string;
  occasionTags: string;
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  isExclusive: boolean;
  isPublished: boolean;
  brand: { id: number; slug: string; nameAr: string; nameEn: string; originCountry: string };
  category: { id: number; slug: string; nameAr: string; nameEn: string };
  family: { id: number; slug: string; nameAr: string; nameEn: string; accentHex: string };
  images: Array<{ id: number; url: string; altAr: string; altEn: string; isPrimary: boolean; sortOrder: number }>;
  variants: Array<{
    id: number;
    sku: string;
    volumeMl: number;
    labelAr: string;
    labelEn: string;
    priceSar: number;
    salePriceSar: number | null;
    availableStock: number;
    lowStockThreshold: number;
    isActive: boolean;
  }>;
  notes: Array<{
    noteId: number;
    slug: string;
    nameAr: string;
    nameEn: string;
    pyramidLevel: 'top' | 'heart' | 'base';
  }>;
  ratingAvg: number | null;
  reviewCount: number;
}

export async function getStorefrontBootstrap() {
  await ensureSeedData();
  const [settingsRows, zonesRows, catsRows, brandsRows, familiesRows, notesRows, sectionsRows, cmsRows] =
    await Promise.all([
      db.select().from(siteSettings),
      db.select().from(shippingZones).where(eq(shippingZones.isActive, true)).orderBy(asc(shippingZones.id)),
      db.select().from(categories).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder)),
      db.select().from(brands).where(eq(brands.isActive, true)).orderBy(asc(brands.id)),
      db.select().from(fragranceFamilies).orderBy(asc(fragranceFamilies.id)),
      db.select().from(fragranceNotes).orderBy(asc(fragranceNotes.id)),
      db.select().from(homepageSections).where(eq(homepageSections.isActive, true)).orderBy(asc(homepageSections.sortOrder)),
      db.select().from(cmsPages).orderBy(asc(cmsPages.id)),
    ]);

  const settings: Record<string, unknown> = {};
  for (const row of settingsRows) {
    if (row.key !== 'admin_passcode_hash') {
      settings[row.key] = row.valueJson;
    }
  }

  return {
    settings,
    shippingZones: zonesRows.map((z) => ({
      ...z,
      standardFeeSar: Number(z.standardFeeSar),
      expressFeeSar: Number(z.expressFeeSar),
      freeShippingThresholdSar: Number(z.freeShippingThresholdSar),
      vatRatePercent: Number(z.vatRatePercent),
      codFeeSar: Number(z.codFeeSar),
      cities: Array.isArray(z.citiesJson) ? (z.citiesJson as string[]) : [],
    })),
    categories: catsRows,
    brands: brandsRows,
    families: familiesRows,
    notes: notesRows,
    homepageSections: sectionsRows,
    cmsPages: cmsRows,
  };
}

export async function getCatalogProducts(includeUnpublished = false): Promise<CatalogProductDTO[]> {
  await ensureSeedData();

  const [
    prodRows,
    brandRows,
    catRows,
    famRows,
    imgRows,
    varRows,
    invRows,
    prodNoteRows,
    noteRows,
    revRows,
  ] = await Promise.all([
    includeUnpublished
      ? db.select().from(products).orderBy(desc(products.isFeatured), asc(products.id))
      : db.select().from(products).where(eq(products.isPublished, true)).orderBy(desc(products.isFeatured), asc(products.id)),
    db.select().from(brands),
    db.select().from(categories),
    db.select().from(fragranceFamilies),
    db.select().from(productImages).orderBy(asc(productImages.sortOrder)),
    db.select().from(productVariants).orderBy(asc(productVariants.volumeMl)),
    db.select().from(inventory),
    db.select().from(productNotes),
    db.select().from(fragranceNotes),
    db.select().from(reviews).where(eq(reviews.isApproved, true)),
  ]);

  const brandMap = new Map(brandRows.map((b) => [b.id, b]));
  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const famMap = new Map(famRows.map((f) => [f.id, f]));
  const invMap = new Map(invRows.map((i) => [i.variantId, i]));
  const noteMap = new Map(noteRows.map((n) => [n.id, n]));

  return prodRows.map((p) => {
    const brand = brandMap.get(p.brandId)!;
    const category = catMap.get(p.categoryId)!;
    const family = famMap.get(p.familyId)!;

    const images = imgRows.filter((i) => i.productId === p.id);
    const variants = varRows
      .filter((v) => v.productId === p.id)
      .map((v) => {
        const inv = invMap.get(v.id);
        const available = Math.max(0, (inv?.quantityOnHand ?? 0) - (inv?.reservedQuantity ?? 0));
        return {
          id: v.id,
          sku: v.sku,
          volumeMl: v.volumeMl,
          labelAr: v.labelAr,
          labelEn: v.labelEn,
          priceSar: Number(v.priceSar),
          salePriceSar: v.salePriceSar !== null ? Number(v.salePriceSar) : null,
          availableStock: available,
          lowStockThreshold: inv?.lowStockThreshold ?? 5,
          isActive: v.isActive,
        };
      });

    const notes = prodNoteRows
      .filter((pn) => pn.productId === p.id)
      .map((pn) => {
        const n = noteMap.get(pn.noteId);
        return {
          noteId: pn.noteId,
          slug: n?.slug ?? '',
          nameAr: n?.nameAr ?? '',
          nameEn: n?.nameEn ?? '',
          pyramidLevel: pn.pyramidLevel as 'top' | 'heart' | 'base',
        };
      })
      .filter((n) => n.slug);

    const productReviews = revRows.filter((r) => r.productId === p.id);
    const reviewCount = productReviews.length;
    const ratingAvg =
      reviewCount > 0
        ? Math.round((productReviews.reduce((s, r) => s + r.rating, 0) / reviewCount) * 10) / 10
        : null;

    return {
      id: p.id,
      slug: p.slug,
      nameAr: p.nameAr,
      nameEn: p.nameEn,
      subtitleAr: p.subtitleAr,
      subtitleEn: p.subtitleEn,
      descriptionAr: p.descriptionAr,
      descriptionEn: p.descriptionEn,
      gender: p.gender,
      originStyle: p.originStyle,
      concentration: p.concentration,
      longevityTextAr: p.longevityTextAr,
      longevityTextEn: p.longevityTextEn,
      sillageTextAr: p.sillageTextAr,
      sillageTextEn: p.sillageTextEn,
      occasionTags: p.occasionTags,
      isFeatured: p.isFeatured,
      isBestseller: p.isBestseller,
      isNewArrival: p.isNewArrival,
      isExclusive: p.isExclusive,
      isPublished: p.isPublished,
      brand: {
        id: brand.id,
        slug: brand.slug,
        nameAr: brand.nameAr,
        nameEn: brand.nameEn,
        originCountry: brand.originCountry,
      },
      category: {
        id: category.id,
        slug: category.slug,
        nameAr: category.nameAr,
        nameEn: category.nameEn,
      },
      family: {
        id: family.id,
        slug: family.slug,
        nameAr: family.nameAr,
        nameEn: family.nameEn,
        accentHex: family.accentHex,
      },
      images,
      variants,
      notes,
      ratingAvg,
      reviewCount,
    };
  });
}

export async function getProductReviews(productId: number) {
  await ensureSeedData();
  return db
    .select({
      id: reviews.id,
      authorName: reviews.authorName,
      rating: reviews.rating,
      title: reviews.title,
      comment: reviews.comment,
      isVerifiedPurchase: reviews.isVerifiedPurchase,
      createdAt: reviews.createdAt,
    })
    .from(reviews)
    .where(and(eq(reviews.productId, productId), eq(reviews.isApproved, true)))
    .orderBy(desc(reviews.createdAt));
}
