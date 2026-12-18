import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  brands,
  categories,
  cmsPages,
  coupons,
  fragranceFamilies,
  fragranceNotes,
  homepageSections,
  inventory,
  inventoryMovements,
  permissions,
  productImages,
  productNotes,
  productVariants,
  products,
  rolePermissions,
  roles,
  shippingZones,
  siteSettings,
} from './schema.ts';
import { ROLE_PERMISSION_MATRIX, type RoleSlug } from '../lib/rbac.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingProducts = await db.select({ value: count() }).from(products);
  const existingPerms = await db.select({ value: count() }).from(permissions);
  const expectedPermCount = new Set(Object.values(ROLE_PERMISSION_MATRIX).flat()).size;

  if ((existingPerms[0]?.value ?? 0) < expectedPermCount) {
    await seedRbac();
  }

  await ensureEgyptShippingZone();

  if ((existingProducts[0]?.value ?? 0) > 0) {
    return;
  }

  // Initial storefront brand configuration
  await db
    .insert(siteSettings)
    .values([
      {
        key: 'store_brand',
        valueJson: {
          nameAr: 'دار العريق للعطور',
          nameEn: 'Maison Al-Areeq',
          taglineAr: 'دار عطور فاخرة متخصصة في العود والمستخلصات الشرقية والفرنسية لدول الخليج',
          taglineEn: 'Fine Oriental & French Haute Parfumerie crafted for the Gulf region',
          supportEmail: 'concierge@maisonalareeq.com',
          supportPhone: '+966 11 000 0000',
        },
      },
      {
        key: 'promo_banner',
        valueJson: {
          enabled: true,
          textAr: 'شحن مبرد مجاني للطلبات فوق 600 ر.س داخل المملكة — استخدم رمز MAISON10 لخصم 10%',
          textEn: 'Complimentary chilled delivery over 600 SAR in KSA — Use code MAISON10 for 10% off',
        },
      },
    ])
    .onConflictDoNothing();

  // GCC Shipping Zones (all 6 GCC countries)
  await db
    .insert(shippingZones)
    .values([
      {
        countryCode: 'SA',
        countryNameAr: 'المملكة العربية السعودية',
        countryNameEn: 'Saudi Arabia',
        citiesJson: ['الرياض / Riyadh', 'جدة / Jeddah', 'الدمام / Dammam', 'الخبر / Khobar', 'مكة المكرمة / Makkah', 'المدينة المنورة / Madinah'],
        standardFeeSar: '35.00',
        expressFeeSar: '65.00',
        freeShippingThresholdSar: '600.00',
        vatRatePercent: '15.00',
        estimatedStandardDays: '2-3',
        estimatedExpressDays: '1',
        codAvailable: true,
        codFeeSar: '20.00',
        carrierCode: 'smsa',
        isActive: true,
      },
      {
        countryCode: 'AE',
        countryNameAr: 'الإمارات العربية المتحدة',
        countryNameEn: 'United Arab Emirates',
        citiesJson: ['دبي / Dubai', 'أبوظبي / Abu Dhabi', 'الشارقة / Sharjah', 'العين / Al Ain', 'عجمان / Ajman'],
        standardFeeSar: '45.00',
        expressFeeSar: '80.00',
        freeShippingThresholdSar: '750.00',
        vatRatePercent: '5.00',
        estimatedStandardDays: '2-4',
        estimatedExpressDays: '1-2',
        codAvailable: true,
        codFeeSar: '22.00',
        carrierCode: 'aramex',
        isActive: true,
      },
      {
        countryCode: 'KW',
        countryNameAr: 'الكويت',
        countryNameEn: 'Kuwait',
        citiesJson: ['مدينة الكويت / Kuwait City', 'حولي / Hawalli', 'السالمية / Salmiya', 'الأحمدي / Ahmadi'],
        standardFeeSar: '55.00',
        expressFeeSar: '95.00',
        freeShippingThresholdSar: '900.00',
        vatRatePercent: '0.00',
        estimatedStandardDays: '3-4',
        estimatedExpressDays: '1-2',
        codAvailable: true,
        codFeeSar: '25.00',
        carrierCode: 'aramex',
        isActive: true,
      },
      {
        countryCode: 'QA',
        countryNameAr: 'قطر',
        countryNameEn: 'Qatar',
        citiesJson: ['الدوحة / Doha', 'الوكرة / Al Wakrah', 'الخور / Al Khor', 'لوسيل / Lusail'],
        standardFeeSar: '55.00',
        expressFeeSar: '95.00',
        freeShippingThresholdSar: '900.00',
        vatRatePercent: '0.00',
        estimatedStandardDays: '3-4',
        estimatedExpressDays: '2',
        codAvailable: true,
        codFeeSar: '25.00',
        carrierCode: 'dhl',
        isActive: true,
      },
      {
        countryCode: 'BH',
        countryNameAr: 'البحرين',
        countryNameEn: 'Bahrain',
        citiesJson: ['المنامة / Manama', 'المحرق / Muharraq', 'الرفاع / Riffa'],
        standardFeeSar: '45.00',
        expressFeeSar: '80.00',
        freeShippingThresholdSar: '750.00',
        vatRatePercent: '10.00',
        estimatedStandardDays: '2-3',
        estimatedExpressDays: '1-2',
        codAvailable: true,
        codFeeSar: '20.00',
        carrierCode: 'aramex',
        isActive: true,
      },
      {
        countryCode: 'OM',
        countryNameAr: 'سلطنة عُمان',
        countryNameEn: 'Oman',
        citiesJson: ['مسقط / Muscat', 'صلالة / Salalah', 'صحار / Sohar', 'نزوى / Nizwa'],
        standardFeeSar: '55.00',
        expressFeeSar: '95.00',
        freeShippingThresholdSar: '900.00',
        vatRatePercent: '5.00',
        estimatedStandardDays: '3-5',
        estimatedExpressDays: '2-3',
        codAvailable: true,
        codFeeSar: '25.00',
        carrierCode: 'dhl',
        isActive: true,
      },
    ])
    .onConflictDoNothing();

  // Fragrance Families
  const insertedFamilies = await db
    .insert(fragranceFamilies)
    .values([
      {
        slug: 'oud-woody',
        nameAr: 'العود والأخشاب',
        nameEn: 'Oud & Woody',
        descriptionAr: 'توليفات عميقة من العود المعتق والأرز وخشب الصندل',
        descriptionEn: 'Deep aged agarwood, cedar, and sandalwood accords',
        accentHex: '#C9A96E',
      },
      {
        slug: 'oriental-amber',
        nameAr: 'العنبر والراتنجات الشرقية',
        nameEn: 'Oriental Amber',
        descriptionAr: 'دفء العنبر الملكي واللبان والزعفران الفاخر',
        descriptionEn: 'Warm royal ambergris, Omani frankincense, and saffron',
        accentHex: '#B8894B',
      },
      {
        slug: 'floral-rose',
        nameAr: 'الزهور والورد الطائفي',
        nameEn: 'Floral & Taif Rose',
        descriptionAr: 'بتلات الورد الطائفي والياسمين الدمشقي النقي',
        descriptionEn: 'Harvested Taif rose petals and nocturnal jasmine sambac',
        accentHex: '#D4B483',
      },
      {
        slug: 'citrus-neroli',
        nameAr: 'الحمضيات والنيرولي',
        nameEn: 'Citrus & Neroli',
        descriptionAr: 'انتعاش البرغموت وزهر البرتقال والمسك الأبيض',
        descriptionEn: 'Crisp bergamot, Calabrian neroli, and sunlit white musk',
        accentHex: '#E2D4B7',
      },
      {
        slug: 'leather-spice',
        nameAr: 'الجلود والتوابل',
        nameEn: 'Leather & Spice',
        descriptionAr: 'فخامة الجلود المدبوغة والهيل والفلفل الأسود',
        descriptionEn: 'Saffron-infused suede, green cardamom, and black pepper',
        accentHex: '#A67C52',
      },
    ])
    .returning();

  const famBySlug = new Map(insertedFamilies.map((f) => [f.slug, f.id]));

  // Fragrance Notes
  const insertedNotes = await db
    .insert(fragranceNotes)
    .values([
      { slug: 'cambodian-oud', nameAr: 'عود كمبودي معتق', nameEn: 'Aged Cambodian Oud', familyId: famBySlug.get('oud-woody') ?? null },
      { slug: 'taif-rose', nameAr: 'ورد طائفي قطفة أولى', nameEn: 'First-Harvest Taif Rose', familyId: famBySlug.get('floral-rose') ?? null },
      { slug: 'saffron', nameAr: 'زعفران إيراني فاخر', nameEn: 'Red Saffron', familyId: famBySlug.get('oriental-amber') ?? null },
      { slug: 'bergamot', nameAr: 'برغموت كالابريا', nameEn: 'Calabrian Bergamot', familyId: famBySlug.get('citrus-neroli') ?? null },
      { slug: 'frankincense', nameAr: 'لبان عماني حوجري', nameEn: 'Hojari Frankincense', familyId: famBySlug.get('oriental-amber') ?? null },
      { slug: 'ambergris', nameAr: 'عنبر الحوت الرمادي', nameEn: 'Royal Ambergris', familyId: famBySlug.get('oriental-amber') ?? null },
      { slug: 'sandalwood', nameAr: 'خشب الصندل الميسوري', nameEn: 'Mysore Sandalwood', familyId: famBySlug.get('oud-woody') ?? null },
      { slug: 'white-musk', nameAr: 'مسك أبيض صافي', nameEn: 'Pure White Musk', familyId: famBySlug.get('citrus-neroli') ?? null },
      { slug: 'calabrian-neroli', nameAr: 'زهر البرتقال النقي', nameEn: 'Calabrian Neroli', familyId: famBySlug.get('citrus-neroli') ?? null },
      { slug: 'cardamom', nameAr: 'هيل أخضر', nameEn: 'Green Cardamom', familyId: famBySlug.get('leather-spice') ?? null },
      { slug: 'damascus-rose', nameAr: 'ورد دمشقي', nameEn: 'Damascus Rose', familyId: famBySlug.get('floral-rose') ?? null },
      { slug: 'vanilla-bourbon', nameAr: 'فانيليا مدغشقر', nameEn: 'Madagascar Vanilla', familyId: famBySlug.get('oriental-amber') ?? null },
      { slug: 'suede-leather', nameAr: 'جلود مدبوغة ناعمة', nameEn: 'Smoked Suede Leather', familyId: famBySlug.get('leather-spice') ?? null },
      { slug: 'jasmine-sambac', nameAr: 'ياسمين سامباك', nameEn: 'Jasmine Sambac', familyId: famBySlug.get('floral-rose') ?? null },
      { slug: 'vetiver', nameAr: 'نجيل الهند', nameEn: 'Haitian Vetiver', familyId: famBySlug.get('oud-woody') ?? null },
      { slug: 'patchouli', nameAr: 'باتشولي إندونيسي', nameEn: 'Aged Patchouli', familyId: famBySlug.get('oud-woody') ?? null },
    ])
    .returning();

  const noteBySlug = new Map(insertedNotes.map((n) => [n.slug, n.id]));

  // Categories
  const insertedCategories = await db
    .insert(categories)
    .values([
      {
        slug: 'oud-collection',
        nameAr: 'مجموعة العود الملكي',
        nameEn: 'Royal Oud Collection',
        descriptionAr: 'توليفات عود مركزة مستوحاة من التراث الخليجي الأصيل',
        descriptionEn: 'Concentrated agarwood elixirs rooted in Gulf heritage',
        imageUrl: '/src/assets/images/perfume_oud_imperial_1797421765926.jpg',
        sortOrder: 1,
      },
      {
        slug: 'oriental-creations',
        nameAr: 'الإصدارات الشرقية',
        nameEn: 'Oriental Creations',
        descriptionAr: 'عنبر وزعفران ولبان بثبات استثنائي',
        descriptionEn: 'Amber, saffron, and frankincense with remarkable longevity',
        imageUrl: '/src/assets/images/perfume_amber_noir_1797421765493.jpg',
        sortOrder: 2,
      },
      {
        slug: 'french-haute',
        nameAr: 'العطور الفرنسية الراقية',
        nameEn: 'French Haute Parfumerie',
        descriptionAr: 'تركيبات غراس الكلاسيكية بلمسة عصرية',
        descriptionEn: 'Grasse botanical compositions crafted with crisp luminosity',
        imageUrl: '/src/assets/images/perfume_neroli_blanc_1797421768323.jpg',
        sortOrder: 3,
      },
      {
        slug: 'floral-private',
        nameAr: 'مجموعة الورد الخاصة',
        nameEn: 'Private Floral Edition',
        descriptionAr: 'ورد طائفي ودمشقي في زجاجات فاخرة',
        descriptionEn: 'Rare Taif and Damascus rose signatures',
        imageUrl: '/src/assets/images/perfume_velvet_rose_1797421766243.jpg',
        sortOrder: 4,
      },
    ])
    .returning();

  const catBySlug = new Map(insertedCategories.map((c) => [c.slug, c.id]));

  // Brands (Atelier Houses)
  const insertedBrands = await db
    .insert(brands)
    .values([
      {
        slug: 'atelier-al-areeq',
        nameAr: 'أتيليه العريق',
        nameEn: 'Atelier Al-Areeq',
        originCountry: 'Saudi Arabia',
        descriptionAr: 'الخط الأساسي للدار بمكونات طبيعية نادرة من الطائف وظفار',
        descriptionEn: 'The flagship private line blending Taif rose and Dhofar frankincense',
        isFeatured: true,
      },
      {
        slug: 'maison-verre-grasse',
        nameAr: 'دار فير غراس',
        nameEn: 'Maison Verre Grasse',
        originCountry: 'France',
        descriptionAr: 'حرفية العطور الفرنسية المقطرة على الطريقة التقليدية في غراس',
        descriptionEn: 'Traditional cold-macerated French extrait creations from Grasse',
        isFeatured: true,
      },
      {
        slug: 'dar-al-majlis',
        nameAr: 'دار المجلس',
        nameEn: 'Dar Al-Majlis',
        originCountry: 'UAE',
        descriptionAr: 'عطور العود والجلود المخصصة للمناسبات الرسمية والمجالس',
        descriptionEn: 'Ceremonial oud and smoked leather blends crafted for formal evenings',
        isFeatured: true,
      },
    ])
    .returning();

  const brandBySlug = new Map(insertedBrands.map((b) => [b.slug, b.id]));

  // 8 Curated Luxury Fragrances (with 3 variants each = 24 SKUs)
  const catalogSeed = [
    {
      slug: 'oud-imperial-extrait',
      brandId: brandBySlug.get('atelier-al-areeq')!,
      categoryId: catBySlug.get('oud-collection')!,
      familyId: famBySlug.get('oud-woody')!,
      nameAr: 'عود إمبريال إكستريت',
      nameEn: 'Oud Impérial Extrait',
      subtitleAr: 'عود كمبودي معتق وزعفران أحمر',
      subtitleEn: 'Aged Cambodian Oud & Red Saffron',
      descriptionAr:
        'توليفة ملكية تفتتح بنفحات الزعفران الإيراني والبرغموت، وتستقر على قلب من الورد الطائفي وقاعدة غنية من العود الكمبودي المعتق وخشب الصندل.',
      descriptionEn:
        'A commanding extrait opening with saffron threads and Calabrian bergamot, unfolding into first-harvest Taif rose over aged Cambodian agarwood and sandalwood.',
      gender: 'unisex',
      originStyle: 'oriental',
      concentration: 'extrait',
      longevityTextAr: 'ثبات عالٍ (10–14 ساعة)',
      longevityTextEn: 'Extended longevity (10–14 hours)',
      sillageTextAr: 'فوحان قوي ومتزن',
      sillageTextEn: 'Pronounced, refined sillage',
      occasionTags: 'evening,wedding,formal',
      isFeatured: true,
      isBestseller: true,
      isNewArrival: false,
      isExclusive: true,
      primaryImage: '/src/assets/images/perfume_oud_imperial_1797421765926.jpg',
      galleryImage: '/src/assets/images/collection_atelier_craft_1797421766825.jpg',
      notes: [
        { slug: 'saffron', level: 'top' },
        { slug: 'bergamot', level: 'top' },
        { slug: 'taif-rose', level: 'heart' },
        { slug: 'cambodian-oud', level: 'base' },
        { slug: 'sandalwood', level: 'base' },
      ],
      prices: { p30: '520.00', p50: '790.00', s50: '720.00', p100: '1240.00' },
      stock: 18,
    },
    {
      slug: 'velvet-taif-rose',
      brandId: brandBySlug.get('atelier-al-areeq')!,
      categoryId: catBySlug.get('floral-private')!,
      familyId: famBySlug.get('floral-rose')!,
      nameAr: 'مخمل الورد الطائفي',
      nameEn: 'Velvet Taif Rose',
      subtitleAr: 'ورد طائفي ندي ومسك أبيض',
      subtitleEn: 'Dewy Taif Rose & White Musk',
      descriptionAr:
        'احتفاء بموسم قطاف الورد الطائفي عند الفجر، ممزوج بالياسمين السامباك ولمسة ناعمة من الفانيليا والمسك الأبيض الصافي.',
      descriptionEn:
        'An ode to dawn-picked Taif roses, layered with nocturnal jasmine sambac, cashmere woods, and luminous white musk.',
      gender: 'women',
      originStyle: 'fusion',
      concentration: 'edp',
      longevityTextAr: 'ثبات متوسط إلى عالٍ (8–10 ساعات)',
      longevityTextEn: 'Long-wearing (8–10 hours)',
      sillageTextAr: 'فوحان مخملي متوسط',
      sillageTextEn: 'Moderate, enveloping trail',
      occasionTags: 'daytime,evening,wedding',
      isFeatured: true,
      isBestseller: true,
      isNewArrival: true,
      isExclusive: false,
      primaryImage: '/src/assets/images/perfume_velvet_rose_1797421766243.jpg',
      galleryImage: '/src/assets/images/perfume_neroli_blanc_1797421768323.jpg',
      notes: [
        { slug: 'bergamot', level: 'top' },
        { slug: 'taif-rose', level: 'heart' },
        { slug: 'jasmine-sambac', level: 'heart' },
        { slug: 'white-musk', level: 'base' },
        { slug: 'vanilla-bourbon', level: 'base' },
      ],
      prices: { p30: '420.00', p50: '640.00', s50: null, p100: '980.00' },
      stock: 24,
    },
    {
      slug: 'amber-noir-absolu',
      brandId: brandBySlug.get('dar-al-majlis')!,
      categoryId: catBySlug.get('oriental-creations')!,
      familyId: famBySlug.get('oriental-amber')!,
      nameAr: 'عنبر نوار أبسولو',
      nameEn: 'Amber Noir Absolu',
      subtitleAr: 'عنبر رمادي ولبان حوجري',
      subtitleEn: 'Grey Ambergris & Hojari Frankincense',
      descriptionAr:
        'إكسير ليلي داكن يجمع بين اللبان العماني الحوجري والهيل الأخضر مع قاعدة دافئة من العنبر الرمادي والباتشولي.',
      descriptionEn:
        'A nocturnal elixir balancing green cardamom and Omani Hojari frankincense over deep mineral ambergris and aged patchouli.',
      gender: 'men',
      originStyle: 'oriental',
      concentration: 'extrait',
      longevityTextAr: 'ثبات فائق (12+ ساعة)',
      longevityTextEn: 'Exceptional longevity (12+ hours)',
      sillageTextAr: 'فوحان واضح ومميز',
      sillageTextEn: 'Bold architectural sillage',
      occasionTags: 'evening,formal',
      isFeatured: true,
      isBestseller: true,
      isNewArrival: false,
      isExclusive: true,
      primaryImage: '/src/assets/images/perfume_amber_noir_1797421765493.jpg',
      galleryImage: '/src/assets/images/hero_luxury_perfume_1797421765411.jpg',
      notes: [
        { slug: 'cardamom', level: 'top' },
        { slug: 'frankincense', level: 'heart' },
        { slug: 'ambergris', level: 'base' },
        { slug: 'patchouli', level: 'base' },
      ],
      prices: { p30: '490.00', p50: '760.00', s50: '690.00', p100: '1150.00' },
      stock: 15,
    },
    {
      slug: 'neroli-blanc-grasse',
      brandId: brandBySlug.get('maison-verre-grasse')!,
      categoryId: catBySlug.get('french-haute')!,
      familyId: famBySlug.get('citrus-neroli')!,
      nameAr: 'نيرولي بلان غراس',
      nameEn: 'Néroli Blanc de Grasse',
      subtitleAr: 'زهر البرتقال والبرغموت الفرنسي',
      subtitleEn: 'Calabrian Neroli & Crisp Bergamot',
      descriptionAr:
        'عطر فرنسي مشرق مثالي لأجواء النهار الخليجية، يرتكز على زهر البرتقال المقطر بالبخار ونجيل الهند والمسك الصافي.',
      descriptionEn:
        'Sunlit French eau de parfum tailored for Gulf daytime elegance, built around steam-distilled neroli blossom, vetiver, and white musk.',
      gender: 'unisex',
      originStyle: 'french',
      concentration: 'edp',
      longevityTextAr: 'ثبات متوازن (6–8 ساعات)',
      longevityTextEn: 'Balanced wear (6–8 hours)',
      sillageTextAr: 'فوحان ناعم ومنعش',
      sillageTextEn: 'Clean, luminous projection',
      occasionTags: 'daytime,office,summer',
      isFeatured: true,
      isBestseller: false,
      isNewArrival: true,
      isExclusive: false,
      primaryImage: '/src/assets/images/perfume_neroli_blanc_1797421768323.jpg',
      galleryImage: '/src/assets/images/perfume_velvet_rose_1797421766243.jpg',
      notes: [
        { slug: 'bergamot', level: 'top' },
        { slug: 'calabrian-neroli', level: 'heart' },
        { slug: 'vetiver', level: 'base' },
        { slug: 'white-musk', level: 'base' },
      ],
      prices: { p30: '360.00', p50: '540.00', s50: null, p100: '860.00' },
      stock: 30,
    },
    {
      slug: 'cuir-de-majlis',
      brandId: brandBySlug.get('dar-al-majlis')!,
      categoryId: catBySlug.get('oriental-creations')!,
      familyId: famBySlug.get('leather-spice')!,
      nameAr: 'كوير دو مجلس',
      nameEn: 'Cuir de Majlis',
      subtitleAr: 'جلود مدبوغة وزعفران وعود',
      subtitleEn: 'Smoked Suede, Saffron & Agarwood',
      descriptionAr:
        'لقاء فاخر بين الجلود المدبوغة الناعمة ونفحات الزعفران والهيل، يستقر على قاعدة من العود الكمبودي والعنبر.',
      descriptionEn:
        'A tailored fusion of supple smoked suede, red saffron, and green cardamom grounded in Cambodian agarwood.',
      gender: 'men',
      originStyle: 'fusion',
      concentration: 'extrait',
      longevityTextAr: 'ثبات عالٍ (10–12 ساعة)',
      longevityTextEn: 'High longevity (10–12 hours)',
      sillageTextAr: 'فوحان قوي ووقور',
      sillageTextEn: 'Commanding trail',
      occasionTags: 'evening,formal,wedding',
      isFeatured: false,
      isBestseller: true,
      isNewArrival: false,
      isExclusive: false,
      primaryImage: '/src/assets/images/hero_luxury_perfume_1797421765411.jpg',
      galleryImage: '/src/assets/images/perfume_amber_noir_1797421765493.jpg',
      notes: [
        { slug: 'saffron', level: 'top' },
        { slug: 'cardamom', level: 'top' },
        { slug: 'suede-leather', level: 'heart' },
        { slug: 'cambodian-oud', level: 'base' },
      ],
      prices: { p30: '460.00', p50: '710.00', s50: null, p100: '1090.00' },
      stock: 12,
    },
    {
      slug: 'santal-royale-dhofar',
      brandId: brandBySlug.get('atelier-al-areeq')!,
      categoryId: catBySlug.get('oud-collection')!,
      familyId: famBySlug.get('oud-woody')!,
      nameAr: 'صندل رويال ظفار',
      nameEn: 'Santal Royale Dhofar',
      subtitleAr: 'خشب الصندل ولبان ظفار',
      subtitleEn: 'Mysore Sandalwood & Dhofar Resin',
      descriptionAr:
        'دفء خشب الصندل الكريمي المعزز بدموع اللبان الحوجري ولمسة من الورد الدمشقي والفانيليا الداكنة.',
      descriptionEn:
        'Creamy Mysore sandalwood elevated by tears of Dhofar frankincense, Damascus rose, and dark Madagascar vanilla.',
      gender: 'unisex',
      originStyle: 'oriental',
      concentration: 'edp',
      longevityTextAr: 'ثبات طويل (9–11 ساعة)',
      longevityTextEn: 'Long-lasting (9–11 hours)',
      sillageTextAr: 'فوحان دافئ ومتدرج',
      sillageTextEn: 'Warm, radiating sillage',
      occasionTags: 'evening,daytime,formal',
      isFeatured: false,
      isBestseller: false,
      isNewArrival: true,
      isExclusive: true,
      primaryImage: '/src/assets/images/perfume_oud_imperial_1797421765926.jpg',
      galleryImage: '/src/assets/images/perfume_amber_noir_1797421765493.jpg',
      notes: [
        { slug: 'frankincense', level: 'top' },
        { slug: 'damascus-rose', level: 'heart' },
        { slug: 'sandalwood', level: 'base' },
        { slug: 'vanilla-bourbon', level: 'base' },
      ],
      prices: { p30: '430.00', p50: '670.00', s50: '595.00', p100: '1020.00' },
      stock: 20,
    },
    {
      slug: 'jasmin-de-nuit',
      brandId: brandBySlug.get('maison-verre-grasse')!,
      categoryId: catBySlug.get('french-haute')!,
      familyId: famBySlug.get('floral-rose')!,
      nameAr: 'ياسمين دو نوي',
      nameEn: 'Jasmin de Nuit',
      subtitleAr: 'ياسمين سامباك وفانيليا بوربون',
      subtitleEn: 'Jasmine Sambac & Bourbon Vanilla',
      descriptionAr:
        'باقة مسائية فرنسية راقية من الياسمين الأبيض والورد الدمشقي على سرير حريري من العنبر والفانيليا.',
      descriptionEn:
        'An opulent French evening floral blending night-blooming jasmine sambac and Damascus rose over golden ambergris.',
      gender: 'women',
      originStyle: 'french',
      concentration: 'edp',
      longevityTextAr: 'ثبات ممتاز (8–10 ساعات)',
      longevityTextEn: 'Lasting 8–10 hours',
      sillageTextAr: 'فوحان أنثوي راقٍ',
      sillageTextEn: 'Silky, lingering trail',
      occasionTags: 'evening,wedding',
      isFeatured: false,
      isBestseller: false,
      isNewArrival: true,
      isExclusive: false,
      primaryImage: '/src/assets/images/perfume_velvet_rose_1797421766243.jpg',
      galleryImage: '/src/assets/images/perfume_neroli_blanc_1797421768323.jpg',
      notes: [
        { slug: 'calabrian-neroli', level: 'top' },
        { slug: 'jasmine-sambac', level: 'heart' },
        { slug: 'damascus-rose', level: 'heart' },
        { slug: 'ambergris', level: 'base' },
      ],
      prices: { p30: '390.00', p50: '590.00', s50: null, p100: '920.00' },
      stock: 19,
    },
    {
      slug: 'vetiver-ambre-private',
      brandId: brandBySlug.get('maison-verre-grasse')!,
      categoryId: catBySlug.get('french-haute')!,
      familyId: famBySlug.get('oud-woody')!,
      nameAr: 'فيتيفر عنبر بريفي',
      nameEn: 'Vétiver Ambré Privé',
      subtitleAr: 'نجيل الهند والبرغموت والعنبر',
      subtitleEn: 'Haitian Vetiver, Bergamot & Amber',
      descriptionAr:
        'عطر كلاسيكي حديث يوازن بين نقاء نجيل الهند الجاف وحمضيات كالابريا مع دفء العنبر والباتشولي.',
      descriptionEn:
        'Modern French tailoring in a bottle: earthy Haitian vetiver sharpened by Calabrian bergamot and warmed by mineral ambergris.',
      gender: 'men',
      originStyle: 'french',
      concentration: 'edp',
      longevityTextAr: 'ثبات يومي (7–9 ساعات)',
      longevityTextEn: 'All-day wear (7–9 hours)',
      sillageTextAr: 'فوحان نظيف ومتزن',
      sillageTextEn: 'Crisp, composed projection',
      occasionTags: 'daytime,office,formal',
      isFeatured: false,
      isBestseller: false,
      isNewArrival: false,
      isExclusive: false,
      primaryImage: '/src/assets/images/perfume_neroli_blanc_1797421768323.jpg',
      galleryImage: '/src/assets/images/hero_luxury_perfume_1797421765411.jpg',
      notes: [
        { slug: 'bergamot', level: 'top' },
        { slug: 'vetiver', level: 'heart' },
        { slug: 'patchouli', level: 'base' },
        { slug: 'ambergris', level: 'base' },
      ],
      prices: { p30: '370.00', p50: '560.00', s50: '495.00', p100: '880.00' },
      stock: 22,
    },
  ];

  for (const item of catalogSeed) {
    const [prod] = await db
      .insert(products)
      .values({
        slug: item.slug,
        brandId: item.brandId,
        categoryId: item.categoryId,
        familyId: item.familyId,
        nameAr: item.nameAr,
        nameEn: item.nameEn,
        subtitleAr: item.subtitleAr,
        subtitleEn: item.subtitleEn,
        descriptionAr: item.descriptionAr,
        descriptionEn: item.descriptionEn,
        gender: item.gender,
        originStyle: item.originStyle,
        concentration: item.concentration,
        longevityTextAr: item.longevityTextAr,
        longevityTextEn: item.longevityTextEn,
        sillageTextAr: item.sillageTextAr,
        sillageTextEn: item.sillageTextEn,
        occasionTags: item.occasionTags,
        isFeatured: item.isFeatured,
        isBestseller: item.isBestseller,
        isNewArrival: item.isNewArrival,
        isExclusive: item.isExclusive,
        isPublished: true,
      })
      .returning();

    await db.insert(productImages).values([
      {
        productId: prod.id,
        url: item.primaryImage,
        altAr: item.nameAr,
        altEn: item.nameEn,
        sortOrder: 0,
        isPrimary: true,
      },
      {
        productId: prod.id,
        url: item.galleryImage,
        altAr: `${item.nameAr} — تفاصيل`,
        altEn: `${item.nameEn} — editorial`,
        sortOrder: 1,
        isPrimary: false,
      },
    ]);

    const skuBase = item.slug.toUpperCase().replace(/-/g, '').slice(0, 6);
    const variants = await db
      .insert(productVariants)
      .values([
        {
          productId: prod.id,
          sku: `${skuBase}-30`,
          volumeMl: 30,
          labelAr: '30 مل — سعة السفر',
          labelEn: '30 ml — Travel Flacon',
          priceSar: item.prices.p30,
          salePriceSar: null,
          isActive: true,
        },
        {
          productId: prod.id,
          sku: `${skuBase}-50`,
          volumeMl: 50,
          labelAr: '50 مل — الإصدار القياسي',
          labelEn: '50 ml — Signature Flacon',
          priceSar: item.prices.p50,
          salePriceSar: item.prices.s50,
          isActive: true,
        },
        {
          productId: prod.id,
          sku: `${skuBase}-100`,
          volumeMl: 100,
          labelAr: '100 مل — سعة الاقتناء',
          labelEn: '100 ml — Collector Flacon',
          priceSar: item.prices.p100,
          salePriceSar: null,
          isActive: true,
        },
      ])
      .returning();

    for (const v of variants) {
      await db.insert(inventory).values({
        variantId: v.id,
        quantityOnHand: item.stock,
        reservedQuantity: 0,
        lowStockThreshold: 5,
      });
      await db.insert(inventoryMovements).values({
        variantId: v.id,
        delta: item.stock,
        reason: 'Initial catalog opening stock (dev seed)',
        referenceType: 'seed',
        referenceId: v.sku,
      });
    }

    for (const n of item.notes) {
      const noteId = noteBySlug.get(n.slug);
      if (noteId) {
        await db.insert(productNotes).values({
          productId: prod.id,
          noteId,
          pyramidLevel: n.level,
          intensity: 4,
        });
      }
    }
  }

  // Coupons
  await db
    .insert(coupons)
    .values([
      {
        code: 'MAISON10',
        discountType: 'percentage',
        discountValue: '10.00',
        minOrderSar: '400.00',
        maxUses: 500,
        usedCount: 0,
        isActive: true,
      },
      {
        code: 'GCCVIP100',
        discountType: 'fixed',
        discountValue: '100.00',
        minOrderSar: '800.00',
        maxUses: 200,
        usedCount: 0,
        isActive: true,
      },
    ])
    .onConflictDoNothing();

  // CMS Pages (editable from Admin Dashboard)
  await db
    .insert(cmsPages)
    .values([
      {
        slug: 'about',
        titleAr: 'عن الدار',
        titleEn: 'About the House',
        bodyAr:
          'منصة عطور فاخرة مخصصة لدول مجلس التعاون الخليجي تجمع بين أصالة العود المعتق واللبان الحوجري وحرفية التقطير الفرنسي في غراس. جميع نصوص الصفحات التعريفية قابلة للتعديل المباشر من لوحة الإدارة.',
        bodyEn:
          'A luxury fragrance house crafted for the Gulf region, uniting aged agarwood and Dhofar frankincense with classic Grasse perfumery. All informational pages are directly editable from the Admin Dashboard.',
      },
      {
        slug: 'contact',
        titleAr: 'تواصل معنا',
        titleEn: 'Contact Concierge',
        bodyAr:
          'يسعد فريق خدمة العملاء الخليجي بالإجابة على استفساراتكم حول الطلبات، الهدايا الخاصة، واختيار العطور المناسبة عبر البريد الإلكتروني concierge@maisonalareeq.com.',
        bodyEn:
          'Our GCC concierge team assists with private gifting, fragrance consultations, and order inquiries at concierge@maisonalareeq.com.',
      },
      {
        slug: 'faq',
        titleAr: 'الأسئلة الشائعة',
        titleEn: 'Frequently Asked Questions',
        bodyAr:
          'هل جميع العطور أصلية ومغلفة؟ نعم، تصلك جميع الزجاجات مختومة في تغليف مبرد يحفظ نقاء الزيوت العطرية. هل يتوفر الدفع عند الاستلام؟ نعم، يتوفر في السعودية والإمارات والكويت وقطر والبحرين وعمان.',
        bodyEn:
          'Are all fragrances authentic and climate-protected? Yes, every order ships in temperature-buffered packaging. Is Cash on Delivery available? Yes, across Saudi Arabia, UAE, Kuwait, Qatar, Bahrain, and Oman.',
      },
      {
        slug: 'shipping-policy',
        titleAr: 'سياسة الشحن الخليجي',
        titleEn: 'GCC Shipping Policy',
        bodyAr:
          'يتم تجهيز الطلبات خلال 24 ساعة عمل مع توصيل مبرد داخل المملكة العربية السعودية ودول الخليج خلال 1 إلى 5 أيام عمل وفق المنطقة المختارة.',
        bodyEn:
          'Orders are prepared within 24 business hours with climate-controlled dispatch across Saudi Arabia and GCC capitals within 1 to 5 business days depending on your selected tier.',
      },
      {
        slug: 'returns',
        titleAr: 'الاستبدال والاسترجاع',
        titleEn: 'Returns & Refunds',
        bodyAr:
          'يمكن استرجاع أو استبدال العطور غير المفتوحة والمحفوظة بختمها الأصلي خلال 14 يوماً من تاريخ الاستلام.',
        bodyEn:
          'Unopened fragrances in original sealed packaging may be returned or exchanged within 14 days of delivery.',
      },
      {
        slug: 'privacy',
        titleAr: 'سياسة الخصوصية',
        titleEn: 'Privacy Policy',
        bodyAr:
          'نلتزم بحماية بيانات العملاء وتشفير كافة الاتصالات وعدم تخزين أي بيانات بطاقات ائتمانية على خوادم المتجر.',
        bodyEn:
          'We safeguard customer privacy using encrypted transport and never store raw payment card numbers or CVV codes on platform servers.',
      },
      {
        slug: 'terms',
        titleAr: 'الشروط والأحكام',
        titleEn: 'Terms & Conditions',
        bodyAr:
          'تخضع جميع عمليات الشراء لتأكيد توفر المخزون والاحتساب الرسمي للأسعار والضرائب والشحن عبر الخادم وفق العملة الخليجية المختارة.',
        bodyEn:
          'All orders are subject to real-time inventory verification and server-side calculation of pricing, shipping, and applicable GCC VAT.',
      },
    ])
    .onConflictDoNothing();

  // Homepage Sections
  await db
    .insert(homepageSections)
    .values([
      {
        slug: 'hero-primary',
        type: 'hero',
        titleAr: 'سيمياء العود والضوء',
        titleEn: 'The Alchemy of Oud & Light',
        subtitleAr: 'عطور مستخلصات نادرة مصممة لأمسيات الخليج — شحن مبرد لجميع دول مجلس التعاون.',
        subtitleEn: 'Rare extraits composed for Gulf evenings — climate-protected dispatch across all six GCC nations.',
        ctaTextAr: 'استكشف المجموعة',
        ctaTextEn: 'Explore Collection',
        ctaHref: '/catalog',
        imageUrl: '/src/assets/images/hero_luxury_perfume_1797421765411.jpg',
        sortOrder: 1,
        isActive: true,
      },
      {
        slug: 'atelier-story',
        type: 'editorial',
        titleAr: 'حرفية التعتيق في الدار',
        titleEn: 'The Atelier Craftsmanship',
        subtitleAr: 'نعتق خلاصة العود الكمبودي وقطفة الورد الطائفي الأولى في قوارير زجاجية معتمة للحفاظ على نقاء الجزيئات العطرية.',
        subtitleEn: 'We macerate aged Cambodian oud and first-harvest Taif rose petals in dark glass vessels to preserve volatile botanicals.',
        ctaTextAr: 'اختبار اختيار العطر',
        ctaTextEn: 'Take Scent Discovery Quiz',
        ctaHref: '/quiz',
        imageUrl: '/src/assets/images/collection_atelier_craft_1797421766825.jpg',
        sortOrder: 2,
        isActive: true,
      },
    ])
    .onConflictDoNothing();
}

async function ensureEgyptShippingZone(): Promise<void> {
  await db
    .insert(shippingZones)
    .values({
      countryCode: 'EG',
      countryNameAr: 'مصر',
      countryNameEn: 'Egypt',
      citiesJson: [
        'القاهرة / Cairo',
        'الجيزة / Giza',
        'الإسكندرية / Alexandria',
        'الشيخ زايد و6 أكتوبر / Sheikh Zayed & 6th October',
        'القاهرة الجديدة / New Cairo',
        'المنصورة / Mansoura',
      ],
      standardFeeSar: '22.00',
      expressFeeSar: '40.00',
      freeShippingThresholdSar: '450.00',
      vatRatePercent: '14.00',
      estimatedStandardDays: '2-3',
      estimatedExpressDays: '1',
      codAvailable: true,
      codFeeSar: '12.00',
      carrierCode: 'aramex',
      isActive: true,
    })
    .onConflictDoNothing();
}

async function seedRbac(): Promise<void> {
  const roleDefs: Array<{ slug: RoleSlug; nameAr: string; nameEn: string; description: string }> = [
    { slug: 'owner', nameAr: 'المالك', nameEn: 'Owner', description: 'Full platform ownership and governance' },
    { slug: 'admin', nameAr: 'مدير النظام', nameEn: 'Administrator', description: 'Full operational and configuration access' },
    { slug: 'product_manager', nameAr: 'مدير المنتجات', nameEn: 'Product Manager', description: 'Catalog, pricing, inventory, and CMS' },
    { slug: 'order_manager', nameAr: 'مدير الطلبات', nameEn: 'Order Manager', description: 'Order fulfillment, COD confirmation, shipments, refunds' },
    { slug: 'support', nameAr: 'دعم العملاء', nameEn: 'Customer Support', description: 'Order lookup, customer assistance, shipment updates' },
    { slug: 'analyst', nameAr: 'محلل التقارير', nameEn: 'Read-Only Analyst', description: 'Sales, revenue, and audit read-only reporting' },
    { slug: 'customer', nameAr: 'عميل', nameEn: 'Customer', description: 'Standard customer account' },
  ];

  const insertedRoles = await db.insert(roles).values(roleDefs).onConflictDoNothing().returning();
  const allPermSlugs = Array.from(
    new Set(Object.values(ROLE_PERMISSION_MATRIX).flat().filter((p) => p !== '*')),
  );

  const permDefs = allPermSlugs.map((slug) => {
    const [resource, action] = slug.split(':');
    return {
      slug,
      resource: resource || 'general',
      action: action || 'read',
      description: `${action} access on ${resource}`,
    };
  });
  permDefs.push({ slug: '*', resource: '*', action: '*', description: 'Full unrestricted owner access' });

  await db.insert(permissions).values(permDefs).onConflictDoNothing();

  const allRoles = insertedRoles.length ? insertedRoles : await db.select().from(roles);
  const allPerms = await db.select().from(permissions);
  const permIdBySlug = new Map(allPerms.map((p) => [p.slug, p.id]));

  for (const role of allRoles) {
    const slug = role.slug as RoleSlug;
    const matrixPerms = ROLE_PERMISSION_MATRIX[slug] ?? [];
    for (const permSlug of matrixPerms) {
      const permId = permIdBySlug.get(permSlug);
      if (permId) {
        await db
          .insert(rolePermissions)
          .values({ roleId: role.id, permissionId: permId })
          .onConflictDoNothing();
      }
    }
  }
}

export async function getOwnerRoleId(): Promise<number | null> {
  await ensureSeedData();
  const [ownerRole] = await db.select().from(roles).where(eq(roles.slug, 'owner'));
  return ownerRole?.id ?? null;
}

export async function getCustomerRoleId(): Promise<number | null> {
  await ensureSeedData();
  const [custRole] = await db.select().from(roles).where(eq(roles.slug, 'customer'));
  return custRole?.id ?? null;
}
