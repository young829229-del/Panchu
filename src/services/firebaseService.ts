import {
  collection,
  doc,
  getDocs,
  getDoc,
  getDocFromServer,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  runTransaction,
  writeBatch,
  serverTimestamp,
  Timestamp
} from 'firebase/firestore';
import {
  ref,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
  UploadMetadata
} from 'firebase/storage';
import {
  db,
  storage,
  auth,
  handleFirestoreError,
  OperationType,
  getConfiguredStorageBucket,
  getConfiguredProjectId
} from '../firebase';
import {
  Product,
  Order,
  OrderItem,
  OrderStatus,
  AdminUser,
  BannerDoc,
  PaymentSettings,
  CategoryItem,
  HomepageSectionPlacement,
  PromoCode,
  PromoSettings,
  NewsletterSubscriber,
  OneTimePromoCode,
  OneTimePromoSettings,
  ContactSettings,
  SocialLinksSettings,
  SocialActiveSettings,
  SocialsAndContactSettings,
  YouMightLikeDesignId,
  DesignCustomizationSettings,
  PerDesignSettingsMap,
  AdditionalOptionsSettings,
  HomepageLayoutSectionItem,
  HomepageLayoutSettings
} from '../types';
import {
  DEFAULT_HOMEPAGE_LAYOUT,
  cloneDefaultHomepageLayout,
  sanitizeHomepageLayout,
  validateHomepageLayoutSections
} from '../utils/homepageLayout';
import {
  optimizeImageForDurableStore,
  optimizeProductImageForFirestore,
  FIRESTORE_SAFE_IMAGE_BUDGET_BYTES
} from '../utils/imageOptimizer';
import {
  resolveSectionIdForCategory,
  normalizeProductGender,
  formatGenderTypeLabel
} from '../utils/storefrontCatalog';
import { ALL_PRODUCTS } from '../data/products';

export const ADMIN_EMAILS = ['young829229@gmail.com', 'npdraggers111@gmail.com'];
export const ADMIN_EMAIL_PRIMARY = 'young829229@gmail.com';

export const DEFAULT_PROMO_CODES: PromoCode[] = [
  {
    id: 'first10',
    code: 'FIRST10',
    discountType: 'percentage',
    discountValue: 10,
    discount: '10% OFF',
    description: 'Applicable on first order across all oversized collections',
    active: true,
    validUntil: '31 Dec 2026'
  },
  {
    id: 'freeship',
    code: 'FREESHIP',
    discountType: 'fixed',
    discountValue: 120,
    discount: 'Rs 120 OFF',
    description: 'Free doorstep delivery in Kathmandu Valley on orders over Rs 3,000',
    active: true,
    validUntil: 'Ongoing'
  },
  {
    id: 'summer20',
    code: 'SUMMER20',
    discountType: 'percentage',
    discountValue: 20,
    discount: '20% OFF',
    description: 'Limited seasonal drop discount on 2+ heavy jersey items',
    active: false,
    validUntil: 'Expired'
  }
];

export const DEFAULT_PROMO_SETTINGS: PromoSettings = {
  cartPromoEnabled: true,
  codes: DEFAULT_PROMO_CODES
};

export const APPROVED_MALE_BANNER_URL = 'https://i.ibb.co/XrZGLnvw/snaptik-app-7637482582606826773-slide-2.jpg';
export const APPROVED_FEMALE_BANNER_URL = 'https://i.ibb.co/7dNkX1C3/IMG-20260820-WA0001.jpg';

export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSectionPlacement[] = [
  {
    id: 'best-sellers',
    title: 'Best Sellers',
    productIds: [
      'bestselling-first-main-product',
      'lilly-tee-male',
      'panchu-hood-1',
      'xoxo-tee-girl'
    ]
  },
  {
    id: 'match-partner',
    title: 'Match With Your Partner',
    productIds: [
      'match-partner-grid-1',
      'match-partner-grid-2',
      'match-partner-grid-3',
      'match-partner-grid-4'
    ]
  },
  {
    id: 'summer',
    title: 'Summer Collection',
    productIds: [
      'lilly-tee-male',
      'flora-tee-product',
      'lilly-tee-girl'
    ]
  },
  {
    id: 'winter',
    title: 'Winter Collection',
    productIds: [
      'panchu-hood-1',
      'panchu-hood-2'
    ]
  }
];

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  qrEnabled: false,
  qrImageUrl: null,
  screenshotEnabled: false,
  paymentMethods: ['eSewa', 'Bank Transfer', 'Cash on Delivery (COD)'],
  esewaQrEnabled: false,
  esewaQrImageUrl: null,
  bankQrEnabled: false,
  bankQrImageUrl: null,
  codQrEnabled: false,
  codQrImageUrl: null
};

export const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 'all', name: 'All', slug: 'all', order: 0, enabled: true },
  { id: 'best-selling', name: 'Best Selling', slug: 'best-selling', order: 1, enabled: true },
  { id: 'summer', name: 'Summer', slug: 'summer', order: 2, enabled: true },
  { id: 'winter', name: 'Winter', slug: 'winter', order: 3, enabled: true },
  { id: 'shirts', name: 'Shirts', slug: 'shirts', order: 4, enabled: true },
  { id: 'oversized', name: 'Oversized', slug: 'oversized', order: 5, enabled: true }
];

export const DEFAULT_SIZES: string[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

export const DEFAULT_PRODUCT_TYPES: string[] = [
  'Unisex',
  "Men's",
  "Women's",
  'Oversized',
  'Regular Fit'
];

const CANONICAL_BANNERS_KEY = 'panchu_canonical_banners';
const CANONICAL_PRODUCTS_KEY = 'panchu_canonical_products';
const CANONICAL_PAYMENT_SETTINGS_KEY = 'panchu_canonical_payment_settings';
const CANONICAL_CATEGORIES_KEY = 'panchu_canonical_categories';
const CANONICAL_SIZES_KEY = 'panchu_canonical_sizes';
const CANONICAL_PRODUCT_TYPES_KEY = 'panchu_canonical_product_types';
const CANONICAL_HOMEPAGE_SECTIONS_KEY = 'panchu_canonical_homepage_sections_placement';
const CANONICAL_PROMO_SETTINGS_KEY = 'panchu_canonical_promo_settings';

/**
 * Returns the currently confirmed Homepage Sections placement synchronously from canonical cache.
 */
export function getHomepageSectionsSync(): HomepageSectionPlacement[] {
  if (typeof window === 'undefined') return DEFAULT_HOMEPAGE_SECTIONS;
  try {
    const saved = localStorage.getItem(CANONICAL_HOMEPAGE_SECTIONS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((sec) => ({
          id: sec.id,
          title: sec.title || '',
          subtitle: sec.subtitle || '',
          productIds: Array.isArray(sec.productIds) ? sec.productIds : []
        }));
      }
    }
  } catch (e) {
    console.debug('Error reading canonical homepage sections:', e);
  }
  return DEFAULT_HOMEPAGE_SECTIONS;
}

export function setHomepageSectionsSync(sections: HomepageSectionPlacement[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_HOMEPAGE_SECTIONS_KEY, JSON.stringify(sections));
  } catch (e) {
    console.debug('Error writing canonical homepage sections cache:', e);
  }
}

/**
 * Returns the currently confirmed Category list synchronously from canonical cache.
 */
export function getCanonicalCategoriesSync(): CategoryItem[] {
  if (typeof window === 'undefined') return DEFAULT_CATEGORIES;
  try {
    const saved = localStorage.getItem(CANONICAL_CATEGORIES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((c, idx) => ({
          id: c.id || `cat-${idx}`,
          name: c.name || '',
          slug: c.slug || (c.name ? c.name.toLowerCase().replace(/\s+/g, '-') : `cat-${idx}`),
          order: typeof c.order === 'number' ? c.order : idx,
          enabled: c.enabled !== false,
          description: c.description || ''
        }));
      }
    }
  } catch (e) {
    console.debug('Error reading canonical categories:', e);
  }
  return DEFAULT_CATEGORIES;
}

export function setCanonicalCategoriesSync(categories: CategoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_CATEGORIES_KEY, JSON.stringify(categories));
  } catch (e) {
    console.debug('Error writing canonical categories cache:', e);
  }
}

/**
 * Returns currently confirmed Apparel Sizes synchronously from canonical cache.
 */
export function getCanonicalSizesSync(): string[] {
  if (typeof window === 'undefined') return DEFAULT_SIZES;
  try {
    const saved = localStorage.getItem(CANONICAL_SIZES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
      }
    }
  } catch (e) {
    console.debug('Error reading canonical sizes:', e);
  }
  return DEFAULT_SIZES;
}

export function setCanonicalSizesSync(sizes: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_SIZES_KEY, JSON.stringify(sizes));
  } catch (e) {
    console.debug('Error writing canonical sizes cache:', e);
  }
}

/**
 * Returns currently confirmed Product Type labels synchronously from canonical cache.
 */
export function getCanonicalProductTypesSync(): string[] {
  if (typeof window === 'undefined') return DEFAULT_PRODUCT_TYPES;
  try {
    const saved = localStorage.getItem(CANONICAL_PRODUCT_TYPES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
      }
    }
  } catch (e) {
    console.debug('Error reading canonical product types:', e);
  }
  return DEFAULT_PRODUCT_TYPES;
}

export function setCanonicalProductTypesSync(types: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_PRODUCT_TYPES_KEY, JSON.stringify(types));
  } catch (e) {
    console.debug('Error writing canonical product types cache:', e);
  }
}

/**
 * Deduplicates and validates payment methods list
 */
function cleanPaymentMethods(methods?: any[]): string[] {
  if (!Array.isArray(methods) || methods.length === 0) {
    return ['eSewa', 'Bank Transfer', 'Cash on Delivery (COD)'];
  }
  const allowed = ['eSewa', 'Bank Transfer', 'Cash on Delivery (COD)'];
  const unique = Array.from(new Set(methods.filter((m) => typeof m === 'string' && allowed.includes(m))));
  return unique.length > 0 ? unique : ['eSewa', 'Bank Transfer', 'Cash on Delivery (COD)'];
}

let memoryCanonicalPaymentSettings: PaymentSettings | null = null;
let memoryCanonicalBanners: { male: string; female: string } | null = null;
let memoryCanonicalProducts: Product[] | null = null;
const MAX_LOCALSTORAGE_CACHE_CHARS = 250_000;

/**
 * Returns the currently confirmed Payment Settings synchronously from memory or canonical cache.
 */
export function getCanonicalPaymentSettingsSync(): PaymentSettings {
  if (memoryCanonicalPaymentSettings) return memoryCanonicalPaymentSettings;
  if (typeof window === 'undefined') return DEFAULT_PAYMENT_SETTINGS;
  try {
    const saved = localStorage.getItem(CANONICAL_PAYMENT_SETTINGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return {
          qrEnabled: Boolean(parsed.qrEnabled),
          qrImageUrl: parsed.qrImageUrl || null,
          screenshotEnabled: Boolean(parsed.screenshotEnabled),
          paymentMethods: cleanPaymentMethods(parsed.paymentMethods),
          esewaQrEnabled: Boolean(parsed.esewaQrEnabled),
          esewaQrImageUrl: parsed.esewaQrImageUrl || null,
          bankQrEnabled: Boolean(parsed.bankQrEnabled),
          bankQrImageUrl: parsed.bankQrImageUrl || null,
          codQrEnabled: Boolean(parsed.codQrEnabled),
          codQrImageUrl: parsed.codQrImageUrl || null
        };
      }
    }
  } catch (e) {
    console.debug('Error reading canonical payment settings:', e);
  }
  return DEFAULT_PAYMENT_SETTINGS;
}

export function setCanonicalPaymentSettingsSync(settings: PaymentSettings): void {
  memoryCanonicalPaymentSettings = settings;
  if (typeof window === 'undefined') return;
  try {
    const stripLargeDataUrl = (val: string | null | undefined) =>
      typeof val === 'string' && val.startsWith('data:image/') && val.length > 50_000 ? null : val || null;
    const serialized = JSON.stringify(settings);
    if (serialized.length <= MAX_LOCALSTORAGE_CACHE_CHARS) {
      localStorage.setItem(CANONICAL_PAYMENT_SETTINGS_KEY, serialized);
    } else {
      localStorage.setItem(
        CANONICAL_PAYMENT_SETTINGS_KEY,
        JSON.stringify({
          ...settings,
          qrImageUrl: stripLargeDataUrl(settings.qrImageUrl),
          esewaQrImageUrl: stripLargeDataUrl(settings.esewaQrImageUrl),
          bankQrImageUrl: stripLargeDataUrl(settings.bankQrImageUrl),
          codQrImageUrl: stripLargeDataUrl(settings.codQrImageUrl)
        })
      );
    }
  } catch (e) {
    try {
      localStorage.removeItem(CANONICAL_PAYMENT_SETTINGS_KEY);
    } catch {}
    console.debug('Error saving canonical payment settings:', e);
  }
}

/**
 * Returns the currently confirmed Firebase banners synchronously from memory/canonical cache.
 * Eliminates initial render flicker or hardcoded fallback flash during hydration/refresh.
 */
export function getCanonicalBannersSync(): { male: string; female: string } {
  if (memoryCanonicalBanners) return memoryCanonicalBanners;
  if (typeof window === 'undefined') {
    return { male: APPROVED_MALE_BANNER_URL, female: APPROVED_FEMALE_BANNER_URL };
  }
  try {
    const saved = localStorage.getItem(CANONICAL_BANNERS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const male = typeof parsed.male === 'string' && parsed.male.trim().length > 0 ? resolveBannerUrl(parsed.male) : '';
        const female = typeof parsed.female === 'string' && parsed.female.trim().length > 0 ? resolveBannerUrl(parsed.female) : '';
        if (male || female) {
          return {
            male: male || APPROVED_MALE_BANNER_URL,
            female: female || APPROVED_FEMALE_BANNER_URL
          };
        }
      }
    }
  } catch (e) {
    console.debug('Error reading canonical banners cache:', e);
  }
  return {
    male: APPROVED_MALE_BANNER_URL,
    female: APPROVED_FEMALE_BANNER_URL
  };
}

export function setCanonicalBannersSync(banners: { male: string; female: string }): void {
  memoryCanonicalBanners = banners;
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(banners);
    if (serialized.length <= MAX_LOCALSTORAGE_CACHE_CHARS) {
      localStorage.setItem(CANONICAL_BANNERS_KEY, serialized);
    } else {
      localStorage.removeItem(CANONICAL_BANNERS_KEY);
    }
  } catch (e) {
    try {
      localStorage.removeItem(CANONICAL_BANNERS_KEY);
    } catch {}
    console.debug('Error writing canonical banners cache:', e);
  }
}

/**
 * Returns the currently confirmed products list synchronously from memory or canonical cache.
 */
export function getCanonicalProductsSync(): Product[] {
  if (memoryCanonicalProducts && memoryCanonicalProducts.length > 0) {
    return memoryCanonicalProducts;
  }
  if (typeof window === 'undefined') return ALL_PRODUCTS;
  try {
    const saved = localStorage.getItem(CANONICAL_PRODUCTS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.debug('Error reading canonical products cache:', e);
  }
  return ALL_PRODUCTS;
}

export function setCanonicalProductsSync(products: Product[]): void {
  memoryCanonicalProducts = products;
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(products);
    if (serialized.length <= MAX_LOCALSTORAGE_CACHE_CHARS) {
      localStorage.setItem(CANONICAL_PRODUCTS_KEY, serialized);
    } else {
      // Never fill browser localStorage quota with multi-megabyte Firestore base64 product images
      localStorage.removeItem(CANONICAL_PRODUCTS_KEY);
    }
  } catch (e) {
    try {
      localStorage.removeItem(CANONICAL_PRODUCTS_KEY);
    } catch {}
    console.debug('Error writing canonical products cache:', e);
  }
}

/**
 * Intelligent banner URL resolver
 * Automatically transforms known ImgBB landing page links into direct CDN image assets,
 * while leaving direct image URLs, Storage download URLs, and data URLs completely intact.
 */
export function resolveBannerUrl(url: string | undefined | null): string {
  if (!url || typeof url !== 'string') return '';
  const clean = url.trim();
  if (clean.includes('ibb.co/PvZVj2fS') || clean.includes('ibb.co/PvZVj2fs')) {
    return APPROVED_MALE_BANNER_URL;
  }
  if (clean.includes('ibb.co/sdJW2VRT') || clean.includes('ibb.co/sdjw2vrt')) {
    return APPROVED_FEMALE_BANNER_URL;
  }
  return clean;
}

export function mapFirestoreDataToProduct(id: string, data: Record<string, any>): Product {
  const isActive = data.active !== false;

  // Ensure size-specific stock object exists
  const sizes = Array.isArray(data.sizes) && data.sizes.length > 0 ? data.sizes : ['S', 'M', 'L', 'XL'];
  const stock: Record<string, number> = {};
  if (data.stock && typeof data.stock === 'object') {
    sizes.forEach((s) => {
      stock[s] = typeof data.stock[s] === 'number' ? data.stock[s] : 0;
    });
  } else {
    sizes.forEach((s) => {
      stock[s] = 10;
    });
  }

  const hasAnyStock = Object.values(stock).some((qty) => Number(qty) > 0);

  const rawCategories = Array.isArray(data.categories)
    ? data.categories.map((c: any) => String(c).trim()).filter(Boolean)
    : data.category
      ? [String(data.category).trim()]
      : [];
  const typeLabel =
    typeof data.typeLabel === 'string' && data.typeLabel.trim().length > 0
      ? data.typeLabel.trim()
      : 'Unisex';

  const resolvedImages =
    Array.isArray(data.images) && data.images.length > 0
      ? data.images.filter((u: any) => typeof u === 'string' && u.trim().length > 0)
      : data.image
        ? [data.image]
        : [];

  const resolvedAdditionalImages =
    Array.isArray(data.additionalImages) && data.additionalImages.length > 0
      ? data.additionalImages.filter((u: any) => typeof u === 'string' && u.trim().length > 0)
      : resolvedImages;

  const resolvedMainImage = data.image || resolvedImages[0] || '';

  const normalizedGender = normalizeProductGender(data.gender);
  const resolvedGender: 'male' | 'female' | 'unisex' =
    normalizedGender === 'male' || normalizedGender === 'female' ? normalizedGender : 'unisex';

  return {
    id,
    productId: id,
    name: data.name || '',
    subtitle: data.subtitle || '',
    price: Number(data.price) || 0,
    MRP: Number(data.MRP || data.originalPrice) || Number(data.price) || 0,
    originalPrice: Number(data.originalPrice || data.MRP) || Number(data.price) || 0,
    priceDisplay: data.priceDisplay || undefined,
    description: data.description || '',
    details: Array.isArray(data.details) ? data.details : [],
    composition: data.composition || '',
    color: data.color || '',
    category: data.category || rawCategories[0] || '',
    categories: rawCategories,
    typeLabel,
    collection: data.collection || 'General',
    gender: resolvedGender,
    image: resolvedMainImage,
    images: resolvedImages,
    additionalImages: resolvedAdditionalImages,
    sizes,
    stock,
    featured: Boolean(data.featured),
    bestSelling: Boolean(data.bestSelling),
    mostSelling: Boolean(data.mostSelling),
    badge: data.badge || undefined,
    active: isActive,
    inStock: data.inStock !== false && hasAnyStock,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt
  };
}

/**
 * Finds the currently assigned exclusive Most Selling product in Firestore (optionally excluding a product ID).
 */
export async function getCurrentMostSellingProductFromFirestore(
  excludeProductId?: string
): Promise<Product | null> {
  const cleanExclude = (excludeProductId || '').trim();
  try {
    const q = query(collection(db, 'products'), where('mostSelling', '==', true));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      if (cleanExclude && d.id === cleanExclude) continue;
      return mapFirestoreDataToProduct(d.id, d.data());
    }
    return null;
  } catch (err) {
    console.warn('Could not look up current Most Selling product:', err);
    return null;
  }
}

/**
 * Fetch a single product document directly from Firestore by its document ID.
 */
export async function getProductByIdFromFirestore(productId: string): Promise<Product | null> {
  const cleanId = (productId || '').trim();
  if (!cleanId) return null;

  const docRef = doc(db, 'products', cleanId);
  try {
    const serverSnap = await getDocFromServer(docRef);
    if (!serverSnap.exists()) return null;
    return mapFirestoreDataToProduct(serverSnap.id, serverSnap.data());
  } catch {
    try {
      const fallbackSnap = await getDoc(docRef);
      if (!fallbackSnap.exists()) return null;
      return mapFirestoreDataToProduct(fallbackSnap.id, fallbackSnap.data());
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `products/${cleanId}`);
      return null;
    }
  }
}

/**
 * Realtime subscription to active products from Firestore
 */
export function subscribeProducts(
  callback: (products: Product[]) => void,
  includeInactive: boolean = false
): () => void {
  const path = 'products';
  try {
    const productsRef = collection(db, path);
    const q = query(productsRef);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const products: Product[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const isActive = data.active !== false;

          if (!includeInactive && !isActive) {
            return;
          }

          products.push(mapFirestoreDataToProduct(docSnap.id, data));
        });
        if (!includeInactive && products.length > 0) {
          setCanonicalProductsSync(products);
        }
        callback(products);
      },
      (error) => {
        console.warn('Firestore products listener notification:', error?.message || error);
      }
    );

    return unsubscribe;
  } catch (error) {
    console.warn('Firestore products setup error:', error);
    return () => {};
  }
}

/**
 * Realtime subscription to orders (Admin only)
 */
export function subscribeOrders(
  callback: (orders: Order[]) => void
): () => void {
  const path = 'orders';
  try {
    const ordersRef = collection(db, path);
    const q = query(ordersRef, orderBy('createdAt', 'desc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const orders: Order[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const rawItems = Array.isArray(data.items) ? data.items : [];
          const normalizedItems: OrderItem[] = rawItems.map((item: any) => ({
            productId: item.productId || item.id || '',
            productName: item.productName || item.name || '',
            name: item.productName || item.name || '',
            image: item.image || item.productImage || '',
            productImage: item.image || item.productImage || '',
            size: item.size || item.selectedSize || 'M',
            selectedSize: item.size || item.selectedSize || 'M',
            quantity: Number(item.quantity) || 1,
            price: Number(item.price) || 0,
            subtotal: Number(item.subtotal || (Number(item.price) * Number(item.quantity))) || 0
          }));

          const resolvedTotal = Number(data.totalAmount !== undefined ? data.totalAmount : data.total) || 0;
          const resolvedStatus = (data.orderStatus || data.status || 'Pending') as OrderStatus;
          const resolvedAddress = data.shippingAddress || data.address || '';

          orders.push({
            id: docSnap.id,
            orderId: data.orderId || docSnap.id,
            userId: data.userId || null,
            customerName: data.customerName || '',
            phone: data.phone || '',
            shippingAddress: resolvedAddress,
            address: resolvedAddress,
            location: data.location || '',
            deliveryOption: data.deliveryOption || '',
            items: normalizedItems,
            subtotal: Number(data.subtotal) || 0,
            deliveryFee: Number(data.deliveryFee) || 0,
            totalAmount: resolvedTotal,
            total: resolvedTotal,
            paymentMethod: data.paymentMethod || 'Cash on Delivery (COD)',
            paymentScreenshotUrl: data.paymentScreenshotUrl || null,
            orderStatus: resolvedStatus,
            status: resolvedStatus,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt
          });
        });
        callback(orders);
      },
      (error) => {
        console.warn('Firestore orders listener notification:', error?.message || error);
        callback([]);
      }
    );

    return unsubscribe;
  } catch (error) {
    console.warn('Firestore orders setup error:', error);
    return () => {};
  }
}

const ORDER_ID_REGEX = /^PANCHU-\d{6}$/;

/**
 * Generate a candidate non-sequential 6-digit Order ID in format PANCHU-XXXXXX
 */
export function generateCandidateOrderId(): string {
  let sixDigitNum: number;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    sixDigitNum = 100000 + (arr[0] % 900000);
  } else {
    sixDigitNum = Math.floor(100000 + Math.random() * 900000);
  }
  return `PANCHU-${sixDigitNum}`;
}

/**
 * Generate a unique Order ID verified against Firestore orderTracking registry.
 * Retries with a new random 6-digit number on duplicate collision.
 */
export async function generateUniqueOrderId(maxAttempts: number = 20): Promise<string> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidateId = generateCandidateOrderId();
    try {
      const trackingSnap = await getDoc(doc(db, 'orderTracking', candidateId));
      if (!trackingSnap.exists()) {
        return candidateId;
      }
      console.warn(`Order ID collision detected for ${candidateId}, generating another...`);
    } catch (err) {
      // If offline or transient read issue, still return valid candidate format;
      // createFirestoreOrder will verify atomically inside transaction.
      console.debug('Order ID uniqueness pre-check notice:', err);
      return candidateId;
    }
  }
  throw new Error('Unable to generate a unique Order ID after multiple attempts. Please try again.');
}

export interface OrderTrackingRecord {
  orderId: string;
  orderStatus: OrderStatus;
  status: OrderStatus;
  location: string;
  deliveryOption: string;
  paymentMethod: string;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  discountAmount: number;
  totalAmount: number;
  createdAt?: any;
  updatedAt?: any;
}

/**
 * Fetch a single order tracking record by exact Order ID (e.g. PANCHU-483921)
 */
export async function fetchOrderTrackingById(rawOrderId: string): Promise<OrderTrackingRecord | null> {
  const cleanId = rawOrderId.trim().toUpperCase().replace(/^#/, '');
  if (!cleanId || !/^[a-zA-Z0-9_\-]+$/.test(cleanId)) {
    return null;
  }

  const path = `orderTracking/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'orderTracking', cleanId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      orderId: d.orderId || snap.id,
      orderStatus: (d.orderStatus || d.status || 'Pending') as OrderStatus,
      status: (d.status || d.orderStatus || 'Pending') as OrderStatus,
      location: d.location || '',
      deliveryOption: d.deliveryOption || 'inside_door',
      paymentMethod: d.paymentMethod || 'Cash on Delivery (COD)',
      items: Array.isArray(d.items) ? d.items : [],
      subtotal: Number(d.subtotal) || 0,
      deliveryFee: Number(d.deliveryFee) || 0,
      discountAmount: Number(d.discountAmount) || 0,
      totalAmount: Number(d.totalAmount) || 0,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt
    };
  } catch (error) {
    console.warn('Order tracking lookup notice:', path, error);
    return null;
  }
}

/**
 * Real-time subscription for a single Order Tracking document by Order ID
 */
export function subscribeOrderTracking(
  rawOrderId: string,
  callback: (record: OrderTrackingRecord | null, exists: boolean) => void
): () => void {
  const cleanId = rawOrderId.trim().toUpperCase().replace(/^#/, '');
  if (!cleanId || !/^[a-zA-Z0-9_\-]+$/.test(cleanId)) {
    callback(null, false);
    return () => {};
  }

  try {
    const trackingRef = doc(db, 'orderTracking', cleanId);
    return onSnapshot(
      trackingRef,
      (snap) => {
        if (!snap.exists()) {
          callback(null, false);
          return;
        }
        const d = snap.data();
        callback(
          {
            orderId: d.orderId || snap.id,
            orderStatus: (d.orderStatus || d.status || 'Pending') as OrderStatus,
            status: (d.status || d.orderStatus || 'Pending') as OrderStatus,
            location: d.location || '',
            deliveryOption: d.deliveryOption || 'inside_door',
            paymentMethod: d.paymentMethod || 'Cash on Delivery (COD)',
            items: Array.isArray(d.items) ? d.items : [],
            subtotal: Number(d.subtotal) || 0,
            deliveryFee: Number(d.deliveryFee) || 0,
            discountAmount: Number(d.discountAmount) || 0,
            totalAmount: Number(d.totalAmount) || 0,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt
          },
          true
        );
      },
      (error) => {
        console.warn('Order tracking snapshot notice:', error?.message || error);
        callback(null, false);
      }
    );
  } catch {
    callback(null, false);
    return () => {};
  }
}

/**
 * Atomic Order Placement & Size-Specific Stock Reduction in Firestore
 * Generates & verifies a unique PANCHU-XXXXXX Order ID, handling collisions automatically.
 * Persists complete order document to Firestore 'orders' collection and non-PII status to 'orderTracking'.
 * Important: Customer email is strictly NOT stored.
 */
export async function createFirestoreOrder(
  orderInput: {
    orderId?: string;
    customerName: string;
    userId?: string | null;
    phone: string;
    shippingAddress?: string;
    address?: string;
    location?: string;
    deliveryOption?: string;
    items: OrderItem[];
    subtotal?: number;
    promoCode?: string | null;
    discountAmount?: number;
    deliveryFee?: number;
    totalAmount?: number;
    total?: number;
    paymentMethod?: string;
    paymentScreenshotUrl?: string | null;
    orderStatus?: OrderStatus;
  }
): Promise<{ success: boolean; orderId: string; docId?: string; error?: string }> {
  const resolvedAddress = (orderInput.shippingAddress || orderInput.address || '').trim();
  const resolvedSubtotal = Number(orderInput.subtotal) || 0;
  const resolvedDiscount = Number(orderInput.discountAmount) || 0;
  const resolvedDeliveryFee = Number(orderInput.deliveryFee) || 0;
  const resolvedTotal =
    Number(orderInput.totalAmount !== undefined ? orderInput.totalAmount : orderInput.total) ||
    Math.max(0, resolvedSubtotal - resolvedDiscount) + resolvedDeliveryFee;
  const resolvedStatus = (orderInput.orderStatus || 'Pending') as OrderStatus;

  // Normalize each ordered item
  const cleanItems = (orderInput.items || []).map((item) => {
    const itemQty = Number(item.quantity) || 1;
    const itemPrice = Number(item.price) || 0;
    const itemSubtotal = Number(item.subtotal || itemPrice * itemQty) || 0;
    const itemSize = (item.size || item.selectedSize || 'M').trim();
    const itemImg = item.image || item.productImage || '';
    const itemName = item.productName || item.name || '';
    const itemId = item.productId || (item as any).id || '';

    return {
      productId: itemId,
      productName: itemName,
      image: itemImg,
      size: itemSize,
      quantity: itemQty,
      price: itemPrice,
      subtotal: itemSubtotal
    };
  });

  const appliedCodeStr = orderInput.promoCode ? String(orderInput.promoCode).trim().toUpperCase() : null;
  const maxCollisionRetries = 12;

  for (let attempt = 0; attempt < maxCollisionRetries; attempt++) {
    // Only use caller-supplied orderId on first attempt if it strictly matches PANCHU-XXXXXX
    const candidateOrderId =
      attempt === 0 && orderInput.orderId && ORDER_ID_REGEX.test(orderInput.orderId)
        ? orderInput.orderId
        : await generateUniqueOrderId();

    const newOrderRef = doc(db, 'orders', candidateOrderId);
    const trackingRef = doc(db, 'orderTracking', candidateOrderId);

    // Complete order payload for 'orders' collection (Admin-only reads)
    const orderPayload: Record<string, any> = {
      orderId: candidateOrderId,
      userId: orderInput.userId || auth.currentUser?.uid || null,
      customerName: (orderInput.customerName || '').trim(),
      phone: (orderInput.phone || '').trim(),
      items: cleanItems,
      totalAmount: resolvedTotal,
      total: resolvedTotal,
      subtotal: resolvedSubtotal,
      promoCode: orderInput.promoCode ? String(orderInput.promoCode).trim() : null,
      discountAmount: resolvedDiscount,
      deliveryFee: resolvedDeliveryFee,
      paymentMethod: (orderInput.paymentMethod || 'Cash on Delivery (COD)').trim(),
      paymentScreenshotUrl: orderInput.paymentScreenshotUrl || null,
      shippingAddress: resolvedAddress,
      address: resolvedAddress,
      location: (orderInput.location || '').trim(),
      deliveryOption: orderInput.deliveryOption || 'inside_door',
      orderStatus: resolvedStatus,
      status: resolvedStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    // Non-PII public tracking payload for 'orderTracking' collection
    const trackingPayload: Record<string, any> = {
      orderId: candidateOrderId,
      orderStatus: resolvedStatus,
      status: resolvedStatus,
      location: (orderInput.location || '').trim(),
      deliveryOption: orderInput.deliveryOption || 'inside_door',
      paymentMethod: (orderInput.paymentMethod || 'Cash on Delivery (COD)').trim(),
      items: cleanItems,
      subtotal: resolvedSubtotal,
      deliveryFee: resolvedDeliveryFee,
      discountAmount: resolvedDiscount,
      totalAmount: resolvedTotal,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    try {
      // 1. Atomic transaction: verify uniqueness + decrement stock + redeem promo + save order & tracking doc
      await runTransaction(db, async (transaction) => {
        const trackingSnap = await transaction.get(trackingRef);
        if (trackingSnap.exists()) {
          throw new Error('ORDER_ID_COLLISION');
        }

        const productDocs: { ref: any; data: any; item: typeof cleanItems[0] }[] = [];

        for (const item of cleanItems) {
          if (!item.productId) continue;
          try {
            const productRef = doc(db, 'products', item.productId);
            const productSnap = await transaction.get(productRef);

            if (productSnap.exists()) {
              productDocs.push({
                ref: productRef,
                data: productSnap.data(),
                item
              });
            }
          } catch {
            // If individual product doc read fails, continue without blocking order
          }
        }

        // Check if one-time promo code applies and is unused
        let oneTimePromoRef: any = null;
        let oneTimeSubscriberRef: any = null;
        if (appliedCodeStr) {
          try {
            const otRef = doc(db, 'oneTimePromoCodes', appliedCodeStr);
            const otSnap = await transaction.get(otRef);
            if (otSnap.exists()) {
              const otData = otSnap.data();
              if (otData.status === 'unused') {
                oneTimePromoRef = otRef;
                if (otData.subscriberId) {
                  oneTimeSubscriberRef = doc(db, 'newsletterSubscribers', otData.subscriberId);
                }
              }
            }
          } catch {
            // Non-fatal if code is not a one-time code or read is restricted
          }
        }

        // Decrement size stock for existing product docs
        for (const { ref: pRef, data: pData, item } of productDocs) {
          const stock = { ...(pData.stock || {}) };
          const currentQty = typeof stock[item.size] === 'number' ? stock[item.size] : 10;
          const newQty = Math.max(0, currentQty - item.quantity);
          stock[item.size] = newQty;

          const anyStockLeft = Object.values(stock).some((qty: any) => Number(qty) > 0);

          transaction.update(pRef, {
            stock,
            inStock: anyStockLeft,
            updatedAt: serverTimestamp()
          });
        }

        // Redeem one-time promo code atomically if matched
        if (oneTimePromoRef) {
          transaction.update(oneTimePromoRef, {
            status: 'redeemed',
            redeemedOrderId: candidateOrderId,
            redeemedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          if (oneTimeSubscriberRef) {
            transaction.update(oneTimeSubscriberRef, {
              welcomePromoCodeStatus: 'redeemed',
              welcomePromoCodeRedeemedOrderId: candidateOrderId,
              welcomePromoCodeRedeemedAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
          }
        }

        // Persist permanently to both orders and orderTracking collections
        transaction.set(newOrderRef, orderPayload);
        transaction.set(trackingRef, trackingPayload);
      });

      return {
        success: true,
        orderId: candidateOrderId,
        docId: candidateOrderId
      };
    } catch (txError: any) {
      if (txError?.message === 'ORDER_ID_COLLISION') {
        console.warn(`Transaction detected Order ID collision for ${candidateOrderId}, retrying...`);
        continue;
      }

      console.warn('Transaction with stock update notice, falling back to direct write:', txError?.message || txError);

      // 2. Direct fallback write with explicit collision verification
      try {
        const existingCheck = await getDoc(trackingRef);
        if (existingCheck.exists()) {
          console.warn(`Fallback collision check caught existing ID ${candidateOrderId}, retrying...`);
          continue;
        }

        await setDoc(newOrderRef, orderPayload);
        await setDoc(trackingRef, trackingPayload);

        if (appliedCodeStr) {
          markOneTimePromoCodeRedeemed(appliedCodeStr, candidateOrderId).catch((err) => {
            console.debug('Fallback one-time promo redemption notice:', err);
          });
        }
        return {
          success: true,
          orderId: candidateOrderId,
          docId: candidateOrderId
        };
      } catch (writeError: any) {
        const msg = String(writeError?.message || '');
        if (msg.includes('already-exists') || msg.includes('PERMISSION_DENIED')) {
          // Could be a simultaneous collision on create-only document; check and retry
          try {
            const postFailSnap = await getDoc(trackingRef);
            if (postFailSnap.exists()) {
              console.warn(`Post-write collision check caught existing ID ${candidateOrderId}, retrying...`);
              continue;
            }
          } catch {
            // ignore
          }
        }

        console.error('Direct Firestore order creation failed:', writeError);
        return {
          success: false,
          orderId: candidateOrderId,
          error: writeError?.message || 'Failed to submit order to database.'
        };
      }
    }
  }

  return {
    success: false,
    orderId: '',
    error: 'Could not allocate a unique Order ID after multiple retries. Please try again.'
  };
}

/**
 * Update Order Status (Admin) in Firestore 'orders' document and sync 'orderTracking'
 */
export async function updateOrderStatus(orderDocId: string, status: OrderStatus): Promise<void> {
  const path = `orders/${orderDocId}`;
  try {
    const orderRef = doc(db, 'orders', orderDocId);
    await updateDoc(orderRef, {
      orderStatus: status,
      status: status,
      updatedAt: serverTimestamp()
    });

    // Sync public tracking document if orderId is valid for document ID
    try {
      const orderSnap = await getDoc(orderRef);
      if (orderSnap.exists()) {
        const d = orderSnap.data();
        const trackingId = String(d.orderId || orderDocId).trim();
        if (/^[a-zA-Z0-9_\-]+$/.test(trackingId)) {
          const trackingRef = doc(db, 'orderTracking', trackingId);
          await setDoc(
            trackingRef,
            {
              orderId: trackingId,
              orderStatus: status,
              status: status,
              location: d.location || '',
              deliveryOption: d.deliveryOption || 'inside_door',
              paymentMethod: d.paymentMethod || 'Cash on Delivery (COD)',
              items: Array.isArray(d.items) ? d.items : [],
              subtotal: Number(d.subtotal) || 0,
              deliveryFee: Number(d.deliveryFee) || 0,
              discountAmount: Number(d.discountAmount) || 0,
              totalAmount: Number(d.totalAmount !== undefined ? d.totalAmount : d.total) || 0,
              createdAt: d.createdAt || serverTimestamp(),
              updatedAt: serverTimestamp()
            },
            { merge: true }
          );
        }
      }
    } catch (syncErr) {
      console.warn('Order tracking sync notice:', syncErr);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface StorageBucketProbeResult {
  bucket: string;
  projectId: string;
  exists: boolean;
  accessible: boolean;
  httpStatus: number | null;
  code: string | null;
  details: string;
}

export class FirebaseStorageUploadError extends Error {
  code: string;
  rawCode: string;
  bucket: string;
  storagePath: string;
  serverResponse?: string;
  isStorageError = true;

  constructor(params: {
    code: string;
    rawCode: string;
    message: string;
    bucket: string;
    storagePath: string;
    serverResponse?: string;
  }) {
    super(params.message);
    this.name = 'FirebaseStorageUploadError';
    this.code = params.code;
    this.rawCode = params.rawCode;
    this.bucket = params.bucket;
    this.storagePath = params.storagePath;
    this.serverResponse = params.serverResponse;
  }
}

const IMAGE_EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif'
};

const MAX_PRODUCT_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB

function resolveImageContentType(file: File): string | null {
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    return file.type;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXTENSION_MIME_MAP[ext] || null;
}

function isFirebaseStorageUrlForProject(url: string, bucket: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('gs://')) return true;
  if (url.includes('firebasestorage.googleapis.com/') && (!bucket || url.includes(bucket))) {
    return true;
  }
  return false;
}

/**
 * Probes Firebase Storage REST endpoint to determine whether the configured bucket
 * exists and is reachable (HTTP 404 => bucket not provisioned; 200/401/403 => bucket exists).
 */
export async function probeStorageBucketStatus(
  overrideBucket?: string
): Promise<StorageBucketProbeResult> {
  const bucket = (overrideBucket || getConfiguredStorageBucket() || '').replace(/^gs:\/\//i, '');
  const projectId = getConfiguredProjectId();

  if (!bucket) {
    return {
      bucket: '',
      projectId,
      exists: false,
      accessible: false,
      httpStatus: null,
      code: 'storage/invalid-bucket',
      details: 'No Firebase storageBucket is configured in environment variables or firebase-applet-config.json.'
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 4000)
      : null;

  try {
    const response = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
      {
        method: 'GET',
        signal: controller?.signal
      }
    );

    if (response.status === 404) {
      return {
        bucket,
        projectId,
        exists: false,
        accessible: false,
        httpStatus: 404,
        code: 'storage/bucket-not-found',
        details: `Bucket "${bucket}" returned HTTP 404 (Not Found). Firebase Storage has not been enabled/provisioned yet for project "${projectId}".`
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        bucket,
        projectId,
        exists: true,
        accessible: false,
        httpStatus: response.status,
        code: response.status === 401 ? 'storage/unauthenticated' : 'storage/unauthorized',
        details: `Bucket "${bucket}" exists (HTTP ${response.status}). Write access is protected by Firebase Storage Security Rules.`
      };
    }

    return {
      bucket,
      projectId,
      exists: response.ok,
      accessible: response.ok,
      httpStatus: response.status,
      code: response.ok ? null : 'storage/unknown',
      details: response.ok
        ? `Bucket "${bucket}" exists and responded HTTP ${response.status}.`
        : `Bucket "${bucket}" responded HTTP ${response.status}.`
    };
  } catch (err: any) {
    return {
      bucket,
      projectId,
      exists: false,
      accessible: false,
      httpStatus: null,
      code: 'storage/network-error',
      details: `Could not reach Firebase Storage endpoint for "${bucket}": ${err?.message || String(err)}`
    };
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }
}

async function buildMeaningfulStorageError(
  rawError: any,
  bucket: string,
  storagePath: string
): Promise<FirebaseStorageUploadError> {
  if (rawError instanceof FirebaseStorageUploadError) {
    return rawError;
  }

  const rawCode = String(rawError?.code || 'storage/unknown');
  const serverResponseRaw =
    rawError?.serverResponse ??
    rawError?.customData?.serverResponse ??
    undefined;
  const serverResponseStr =
    typeof serverResponseRaw === 'string'
      ? serverResponseRaw
      : serverResponseRaw
        ? JSON.stringify(serverResponseRaw)
        : '';

  const projectId = getConfiguredProjectId();
  const authEmail = auth.currentUser?.email || 'not signed in';
  let resolvedCode = rawCode;
  let message = rawError?.message || 'Firebase Storage upload failed.';

  const combinedText = `${rawCode} ${message} ${serverResponseStr}`.toLowerCase();

  // Distinguish true 404 missing bucket from generic storage/unknown
  if (
    rawCode === 'storage/bucket-not-found' ||
    rawCode === 'storage/project-not-found' ||
    combinedText.includes('does not exist') ||
    combinedText.includes('"code": 404') ||
    combinedText.includes('"code":404')
  ) {
    resolvedCode = 'storage/bucket-not-found';
  } else if (rawCode === 'storage/unknown' || rawCode === 'storage/retry-limit-exceeded') {
    const probe = await probeStorageBucketStatus(bucket);
    if (probe.httpStatus === 404 || probe.code === 'storage/bucket-not-found') {
      resolvedCode = 'storage/bucket-not-found';
    } else if (probe.httpStatus === 403) {
      resolvedCode = 'storage/unauthorized';
    } else if (probe.httpStatus === 401) {
      resolvedCode = 'storage/unauthenticated';
    }
  }

  switch (resolvedCode) {
    case 'storage/bucket-not-found':
      message = `[${resolvedCode}] Firebase Storage bucket "${bucket}" does not exist (HTTP 404). Enable Firebase Storage in Firebase Console for project "${projectId}" and deploy storage.rules before uploading product images.`;
      break;
    case 'storage/unauthorized':
      message = `[${resolvedCode}] Permission denied writing to "${storagePath}" in bucket "${bucket}". Signed-in user "${authEmail}" was rejected by Firebase Storage Security Rules.`;
      break;
    case 'storage/unauthenticated':
      message = `[${resolvedCode}] Admin authentication required to upload images to "${storagePath}". Sign in with an authorized Google admin account and retry.`;
      break;
    case 'storage/quota-exceeded':
      message = `[${resolvedCode}] Firebase Storage quota exceeded for bucket "${bucket}".`;
      break;
    case 'storage/retry-limit-exceeded':
      message = `[${resolvedCode}] Upload to "${storagePath}" timed out after retrying against bucket "${bucket}". Check network/CORS configuration or bucket availability.`;
      break;
    case 'storage/canceled':
      message = `[${resolvedCode}] Image upload to "${storagePath}" was canceled.`;
      break;
    case 'storage/invalid-argument':
      message = `[${resolvedCode}] Invalid file or metadata supplied for "${storagePath}".`;
      break;
    default:
      message = `[${resolvedCode}] ${rawError?.message || 'Firebase Storage upload failed.'}${
        serverResponseStr ? ` Server response: ${serverResponseStr}` : ''
      }`;
      break;
  }

  console.error('[Firebase Storage Upload Error]', {
    resolvedCode,
    rawCode,
    bucket,
    projectId,
    storagePath,
    authUid: auth.currentUser?.uid || null,
    authEmail: auth.currentUser?.email || null,
    emailVerified: auth.currentUser?.emailVerified ?? false,
    serverResponse: serverResponseStr || null,
    rawMessage: rawError?.message
  });

  return new FirebaseStorageUploadError({
    code: resolvedCode,
    rawCode,
    message,
    bucket,
    storagePath,
    serverResponse: serverResponseStr || undefined
  });
}

export class FirestoreSizeLimitError extends Error {
  readonly code = 'firestore/document-too-large';
  readonly estimatedBytes: number;
  readonly limitBytes: number;

  constructor(message: string, estimatedBytes: number, limitBytes: number) {
    super(message);
    this.name = 'FirestoreSizeLimitError';
    this.estimatedBytes = estimatedBytes;
    this.limitBytes = limitBytes;
  }
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(value: string): number {
  if (!value) return 0;
  return utf8Encoder ? utf8Encoder.encode(value).length : value.length * 3;
}

function estimateFirestoreValueBytes(value: unknown): number {
  if (value === null || value === undefined) return 1;
  if (typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return utf8ByteLength(value) + 1;
  if (value instanceof Date) return 8;
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + estimateFirestoreValueBytes(item), 0);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    // Detect Firestore FieldValue sentinels (e.g. serverTimestamp)
    if (typeof obj._methodName === 'string') return 8;
    let total = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      total += utf8ByteLength(k) + 1 + estimateFirestoreValueBytes(v);
    }
    return total;
  }
  return 8;
}

/**
 * Estimates complete Firestore document size in bytes using Firestore's documented formula:
 * document name size (segments + 16) + 32 bytes overhead + fields (key + 1 + value).
 */
export function estimateFirestoreDocumentBytes(docPath: string, data: Record<string, any>): number {
  const pathBytes = docPath
    .split('/')
    .filter(Boolean)
    .reduce((sum, seg) => sum + utf8ByteLength(seg) + 1, 16);

  let fieldBytes = 0;
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined) continue;
    fieldBytes += utf8ByteLength(key) + 1 + estimateFirestoreValueBytes(val);
  }

  return pathBytes + 32 + fieldBytes;
}

export const FIRESTORE_DOCUMENT_MAX_BYTES = 1_048_576; // 1 MiB hard limit
export const FIRESTORE_SAFE_DOC_LIMIT_BYTES = 1_000_000; // Leaves ~48 KB margin for server metadata

/**
 * Optimize and compress product images for direct Cloud Firestore persistence.
 * - Preserves aspect ratio, visual clarity, texture, and sharp edges.
 * - Converts to WebP when supported, or white-backed optimized JPEG otherwise.
 * - Uses adaptive compression down to a strict quality floor; rejects with a clear error
 *   if images cannot fit inside Firestore's 1 MiB document budget without losing quality.
 */
export async function uploadProductImages(
  productId: string,
  files: File[],
  existingImages: string[] = []
): Promise<string[]> {
  if (!files || files.length === 0) {
    return [];
  }

  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in with an authorized Google admin account to upload product images.');
  }

  if (!user.emailVerified) {
    throw new Error(`Google account email "${user.email || user.uid}" is not verified.`);
  }

  // Validate all selected files up front
  for (const file of files) {
    if (!(file instanceof File) || file.size <= 0) {
      throw new Error(`Selected file "${file?.name || 'unknown'}" is empty or invalid.`);
    }
    if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
      throw new Error(
        `Image "${file.name}" (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 25 MB upload limit.`
      );
    }
    const contentType = resolveImageContentType(file);
    if (!contentType) {
      throw new Error(
        `File "${file.name}" (${file.type || 'unknown type'}) is not a supported image format (JPG, PNG, WEBP, GIF, AVIF).`
      );
    }
  }

  const existingImageBytes = existingImages.reduce(
    (sum, url) => sum + (typeof url === 'string' ? utf8ByteLength(url) + 1 : 0),
    0
  );

  const remainingBudget = FIRESTORE_SAFE_IMAGE_BUDGET_BYTES - existingImageBytes;
  if (remainingBudget < 75_000) {
    throw new Error(
      'This product is already near Cloud Firestore\'s 1 MiB document limit. Remove an existing photo before adding another so image quality is preserved.'
    );
  }

  // Give single-image products maximum visual fidelity; divide cleanly across multi-photo batches
  const perImageBudget = Math.max(
    75_000,
    Math.min(580_000, Math.floor(remainingBudget / files.length))
  );

  const encodedUrls: string[] = [];
  let runningImageBytes = existingImageBytes;

  for (const file of files) {
    const optimized = await optimizeProductImageForFirestore(file, perImageBudget);
    const nextTotal = runningImageBytes + optimized.sizeBytes + 1;
    if (nextTotal > FIRESTORE_SAFE_IMAGE_BUDGET_BYTES) {
      throw new Error(
        `Adding "${file.name}" (${Math.ceil(optimized.sizeBytes / 1024)} KB) would exceed Cloud Firestore's 1 MiB per-document limit. Please upload fewer photos per product or remove an existing photo.`
      );
    }
    runningImageBytes = nextTotal;
    encodedUrls.push(optimized.dataUrl);
  }

  return encodedUrls;
}

export class ProductValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProductValidationError';
    this.code = code;
  }
}

/**
 * Save / Update Product in Firestore.
 * - Creates a separate document with a guaranteed unique ID when adding a new product.
 * - Loads/verifies and updates ONLY that exact document when editing an existing product.
 * - Prevents duplicate product titles and accidental document overwrites.
 * - Optimizes pending image files and verifies complete Firestore document size (< 1 MiB) before committing.
 */
export async function saveProductToFirestore(
  productData: Partial<Product>,
  newImageFiles?: File[],
  options?: { isNew?: boolean }
): Promise<string> {
  const existingId = String(productData.id || productData.productId || '').trim();
  const isCreating = options?.isNew !== undefined ? options.isNew : !existingId;

  if (!isCreating && !existingId) {
    throw new ProductValidationError(
      'product/missing-id',
      'Cannot update product because its Firestore document ID is missing.'
    );
  }

  const trimmedTitle = String(productData.name || '').trim();
  if (!trimmedTitle) {
    throw new ProductValidationError('product/invalid-title', 'Product title is required.');
  }
  const normalizedTitle = trimmedTitle.toLowerCase();

  // Always mint a fresh unique Firestore document ID for new products; never reuse or overwrite another product's ID
  const productId = isCreating ? doc(collection(db, 'products')).id : existingId;
  const path = `products/${productId}`;

  let images = Array.isArray(productData.images)
    ? productData.images.filter((url): url is string => typeof url === 'string' && url.trim().length > 0)
    : [];

  if (images.length === 0 && typeof productData.image === 'string' && productData.image.trim().length > 0) {
    images = [productData.image.trim()];
  }

  // 1. Optimize & encode any newly attached image files for Firestore
  if (newImageFiles && newImageFiles.length > 0) {
    const newUrls = await uploadProductImages(productId, newImageFiles, images);
    images = [...images, ...newUrls];
  }

  try {
    const docRef = doc(db, 'products', productId);
    const existingSnap = await getDoc(docRef);

    if (isCreating && existingSnap.exists()) {
      throw new ProductValidationError(
        'product/id-collision',
        `A product document with ID "${productId}" already exists. Retry saving to generate a new unique ID.`
      );
    }

    if (!isCreating && !existingSnap.exists()) {
      throw new ProductValidationError(
        'product/not-found',
        `Product "${trimmedTitle}" (${productId}) no longer exists in Firestore. It may have been deleted.`
      );
    }

    const existingData = existingSnap.exists() ? existingSnap.data() : undefined;
    const isMostSelling = Boolean(productData.mostSelling);

    // Prevent duplicate product creation or accidental rename collisions with another existing product
    const existingOriginalTitle = String(existingData?.name || '').trim().toLowerCase();
    const shouldCheckDuplicateTitle = isCreating || normalizedTitle !== existingOriginalTitle;

    let otherMostSellingIds: string[] = [];

    if (shouldCheckDuplicateTitle || isMostSelling) {
      const allProductsSnap = await getDocs(collection(db, 'products'));
      let conflictingId = '';
      allProductsSnap.forEach((otherDoc) => {
        if (otherDoc.id === productId) return;
        const otherData = otherDoc.data();
        if (shouldCheckDuplicateTitle) {
          const otherTitle = String(otherData?.name || '').trim().toLowerCase();
          if (otherTitle && otherTitle === normalizedTitle) {
            conflictingId = otherDoc.id;
          }
        }
        if (isMostSelling && Boolean(otherData?.mostSelling)) {
          otherMostSellingIds.push(otherDoc.id);
        }
      });

      if (conflictingId) {
        throw new ProductValidationError(
          'product/duplicate-title',
          `A product titled "${trimmedTitle}" already exists (ID: ${conflictingId}). Edit that existing product or use a distinct title.`
        );
      }
    }

    const mainImage = images[0] || productData.image || '';
    const hasEmbeddedDataUrl =
      images.some((url) => url.startsWith('data:image/')) || mainImage.startsWith('data:image/');

    // Standardize sizes and stock
    const sizes =
      Array.isArray(productData.sizes) && productData.sizes.length > 0
        ? productData.sizes
        : ['S', 'M', 'L', 'XL'];

    const stock: Record<string, number> = {};
    sizes.forEach((s) => {
      stock[s] =
        productData.stock && typeof productData.stock[s] === 'number'
          ? Math.max(0, productData.stock[s])
          : 10;
    });

    const anyStock = Object.values(stock).some((q) => q > 0);

    const categoriesList = Array.isArray(productData.categories)
      ? Array.from(new Set(productData.categories.map((c) => String(c).trim()).filter(Boolean)))
      : productData.category
        ? [String(productData.category).trim()]
        : [];

    const primaryCategory =
      categoriesList[0] ||
      String(productData.category || '').trim() ||
      (isCreating ? 'Best Sellers' : String(existingData?.category || '').trim());
    const parsedGender = normalizeProductGender(productData.gender);
    const normalizedGender: 'male' | 'female' | 'unisex' =
      parsedGender === 'male' || parsedGender === 'female' ? parsedGender : 'unisex';
    const typeLabel = formatGenderTypeLabel(normalizedGender);

    // Safely preserve legacy subtitle/collection fields if existing product already has them
    const preservedSubtitle =
      productData.subtitle !== undefined
        ? String(productData.subtitle).trim()
        : String(existingData?.subtitle || '').trim();
    const preservedCollection =
      productData.collection !== undefined
        ? String(productData.collection).trim()
        : String(existingData?.collection || '').trim();

    const docData: Record<string, any> = {
      productId,
      name: trimmedTitle,
      subtitle: preservedSubtitle,
      price: Number(productData.price) || 0,
      MRP: Number(productData.MRP || productData.originalPrice) || Number(productData.price) || 0,
      originalPrice: Number(productData.originalPrice || productData.MRP) || Number(productData.price) || 0,
      description: productData.description?.trim() || '',
      category: primaryCategory,
      categories: categoriesList.length > 0 ? categoriesList : [primaryCategory],
      typeLabel: typeLabel,
      collection: preservedCollection,
      gender: normalizedGender,
      // Avoid duplicating embedded base64 data URLs across image / images / additionalImages
      image: hasEmbeddedDataUrl ? '' : mainImage,
      images: images,
      additionalImages: hasEmbeddedDataUrl ? [] : images,
      sizes: sizes,
      stock: stock,
      featured: Boolean(productData.featured),
      bestSelling:
        categoriesList.some((c) => {
          const lower = c.toLowerCase();
          return lower === 'best selling' || lower === 'best sellers';
        }) ||
        (Array.isArray(productData.categories) ? false : Boolean(productData.bestSelling)),
      mostSelling: isMostSelling,
      badge: productData.badge?.trim() || '',
      active: productData.active !== false,
      inStock: productData.inStock !== false && anyStock,
      details: Array.isArray(productData.details) ? productData.details : [],
      composition: productData.composition || '',
      color: productData.color || '',
      updatedAt: serverTimestamp()
    };

    const previousImages: string[] =
      existingSnap.exists() && Array.isArray(existingData?.images)
        ? existingData!.images
        : [];

    if (isCreating) {
      docData.createdAt = serverTimestamp();
    }

    // 2. Check complete Firestore document size BEFORE saving (never silently truncate)
    const estimatedBytes = estimateFirestoreDocumentBytes(path, docData);
    if (estimatedBytes > FIRESTORE_SAFE_DOC_LIMIT_BYTES) {
      const estimatedKB = Math.ceil(estimatedBytes / 1024);
      const maxKB = Math.floor(FIRESTORE_SAFE_DOC_LIMIT_BYTES / 1024);
      throw new FirestoreSizeLimitError(
        `Product document size (~${estimatedKB} KB) exceeds the ${maxKB} KB safe threshold for Cloud Firestore's 1 MiB per-document limit. Remove an image or shorten text instead of losing image quality.`,
        estimatedBytes,
        FIRESTORE_SAFE_DOC_LIMIT_BYTES
      );
    }

    if (isMostSelling && otherMostSellingIds.length > 0) {
      // Atomically remove previous product(s)' Most Selling designation and assign to this product
      const batch = writeBatch(db);
      for (const prevId of otherMostSellingIds) {
        batch.set(
          doc(db, 'products', prevId),
          { mostSelling: false, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      if (isCreating) {
        batch.set(docRef, docData);
      } else {
        batch.set(docRef, docData, { merge: true });
      }
      await batch.commit();
    } else if (isCreating) {
      await setDoc(docRef, docData);
    } else {
      await setDoc(docRef, docData, { merge: true });
    }

    // Synchronize homepage section placement when product category maps to an existing storefront section
    if (primaryCategory) {
      try {
        const sectionsRef = doc(db, 'settings', 'homepage_sections');
        const sectionsSnap = await getDoc(sectionsRef);
        const currentSections: HomepageSectionPlacement[] =
          sectionsSnap.exists() && Array.isArray(sectionsSnap.data()?.sections) && sectionsSnap.data()!.sections.length > 0
            ? sectionsSnap.data()!.sections
            : DEFAULT_HOMEPAGE_SECTIONS;

        const targetSectionId = resolveSectionIdForCategory(primaryCategory, currentSections);
        const hasTargetSection = Boolean(
          targetSectionId && currentSections.some((sec) => sec.id === targetSectionId)
        );
        if (targetSectionId && hasTargetSection) {
          let changed = false;
          const nextSections = currentSections.map((sec) => {
            const ids = Array.isArray(sec.productIds) ? [...sec.productIds] : [];
            const existsInSec = ids.includes(productId);
            if (sec.id === targetSectionId) {
              if (!existsInSec) {
                changed = true;
                return { ...sec, productIds: [...ids, productId] };
              }
              return sec;
            } else if (existsInSec) {
              changed = true;
              return { ...sec, productIds: ids.filter((id) => id !== productId) };
            }
            return sec;
          });

          if (changed) {
            await setDoc(
              sectionsRef,
              { sections: nextSections, updatedAt: serverTimestamp() },
              { merge: true }
            );
            setHomepageSectionsSync(nextSections);
          }
        }
      } catch (syncErr) {
        console.warn('Homepage section sync notice:', syncErr);
      }
    }

    // Best-effort cleanup if product previously referenced legacy Storage URLs
    const bucket = getConfiguredStorageBucket();
    const removedStorageUrls = previousImages.filter(
      (oldUrl) => !images.includes(oldUrl) && isFirebaseStorageUrlForProject(oldUrl, bucket)
    );
    if (removedStorageUrls.length > 0) {
      Promise.allSettled(
        removedStorageUrls.map((oldUrl) => deleteObject(ref(storage, oldUrl)))
      ).catch(() => {});
    }

    return productId;
  } catch (error) {
    if (error instanceof FirestoreSizeLimitError || error instanceof ProductValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Delete only the specified product document from Firestore (and clean up any legacy Storage images).
 */
export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const cleanId = (productId || '').trim();
  if (!cleanId) {
    throw new ProductValidationError(
      'product/missing-id',
      'Cannot delete product because its Firestore document ID is missing.'
    );
  }
  const path = `products/${cleanId}`;
  const bucket = getConfiguredStorageBucket();
  let storageUrlsToDelete: string[] = [];

  try {
    const docRef = doc(db, 'products', cleanId);
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      return;
    }

    const data = existingSnap.data();
    const rawUrls = [
      ...(Array.isArray(data?.images) ? data.images : []),
      ...(Array.isArray(data?.additionalImages) ? data.additionalImages : []),
      data?.image
    ];
    storageUrlsToDelete = Array.from(
      new Set(
        rawUrls.filter(
          (u): u is string =>
            typeof u === 'string' && isFirebaseStorageUrlForProject(u, bucket)
        )
      )
    );

    await deleteDoc(docRef);

    // Best-effort cleanup of deleted product ID from homepage sections placement
    try {
      const sectionsRef = doc(db, 'settings', 'homepage_sections');
      const sectionsSnap = await getDoc(sectionsRef);
      if (sectionsSnap.exists() && Array.isArray(sectionsSnap.data()?.sections)) {
        const currentSections: HomepageSectionPlacement[] = sectionsSnap.data()!.sections;
        let changed = false;
        const nextSections = currentSections.map((sec) => {
          const ids = Array.isArray(sec.productIds) ? sec.productIds : [];
          if (ids.includes(cleanId)) {
            changed = true;
            return { ...sec, productIds: ids.filter((id) => id !== cleanId) };
          }
          return sec;
        });
        if (changed) {
          await setDoc(
            sectionsRef,
            { sections: nextSections, updatedAt: serverTimestamp() },
            { merge: true }
          );
          setHomepageSectionsSync(nextSections);
        }
      }
    } catch {}
  } catch (error) {
    if (error instanceof ProductValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  if (storageUrlsToDelete.length > 0) {
    await Promise.allSettled(
      storageUrlsToDelete.map((url) => deleteObject(ref(storage, url)))
    );
  }
}

/**
 * Check if the user is an admin
 */
export async function checkIsAdmin(user: { uid: string; email?: string | null } | null): Promise<boolean> {
  if (!user || !user.email) return false;

  const normalizedEmail = user.email.toLowerCase().trim();
  const normalizedAdminEmails = ADMIN_EMAILS.map(e => e.toLowerCase().trim());

  // If primary/designated super admin, guarantee admin doc exists in Firestore for rules check
  if (normalizedAdminEmails.includes(normalizedEmail)) {
    try {
      const adminUserDocRef = doc(db, 'admin_users', user.uid);
      await setDoc(adminUserDocRef, {
        uid: user.uid,
        email: normalizedEmail,
        role: 'admin',
        createdAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn('Could not auto-write primary admin_users doc:', e);
    }
    return true;
  }

  // Check if UID or email exists in admin_users or admins collection
  try {
    const adminUserDocRef = doc(db, 'admin_users', user.uid);
    const adminUserSnap = await getDoc(adminUserDocRef);
    if (adminUserSnap.exists() && adminUserSnap.data()?.role === 'admin') {
      return true;
    }

    // Check by email in admin_users
    const adminUsersByEmail = await getDocs(query(collection(db, 'admin_users'), where('email', '==', normalizedEmail)));
    if (!adminUsersByEmail.empty) {
      return true;
    }

    // Fallback check in legacy admins collection
    const adminDocRef = doc(db, 'admins', user.uid);
    const adminSnap = await getDoc(adminDocRef);
    if (adminSnap.exists() && adminSnap.data()?.role === 'admin') {
      return true;
    }

    const adminsByEmail = await getDocs(query(collection(db, 'admins'), where('email', '==', normalizedEmail)));
    return !adminsByEmail.empty;
  } catch (e) {
    console.error('Error checking admin status:', e);
    return false;
  }
}

/**
 * Add a new admin email
 */
export async function addAdminUser(email: string): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();
  const path = 'admin_users';
  try {
    const cleanId = normalizedEmail.replace(/[^a-zA-Z0-9]/g, '_');
    const adminRef = doc(db, 'admin_users', cleanId);
    await setDoc(adminRef, {
      uid: cleanId,
      email: normalizedEmail,
      role: 'admin',
      createdAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Get all configured admins
 */
export async function fetchAllAdmins(): Promise<AdminUser[]> {
  const path = 'admin_users';
  try {
    const snapshot = await getDocs(collection(db, path));
    const admins: AdminUser[] = [];
    snapshot.forEach((d) => {
      const data = d.data();
      admins.push({
        uid: d.id,
        email: data.email || '',
        role: 'admin',
        createdAt: data.createdAt
      });
    });
    return admins;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return [];
  }
}

/**
 * Seed initial Panchu catalog into Firestore if collection is empty (Admin only)
 */
export async function seedInitialProductsIfEmpty(initialProducts: Product[]): Promise<number> {
  try {
    if (!auth.currentUser) {
      return 0;
    }

    const isAdmin = await checkIsAdmin(auth.currentUser);
    if (!isAdmin) {
      return 0;
    }

    const productsSnap = await getDocs(collection(db, 'products'));
    if (productsSnap.size > 0) {
      return 0; // Already has products
    }

    let seededCount = 0;
    for (const prod of initialProducts) {
      const sizes = prod.sizes || ['S', 'M', 'L', 'XL'];
      const stock: Record<string, number> = {};
      sizes.forEach((s) => {
        stock[s] = 10;
      });

      const images = prod.additionalImages && prod.additionalImages.length > 0 
        ? prod.additionalImages 
        : [prod.image];

      await setDoc(doc(db, 'products', prod.id), {
        name: prod.name,
        subtitle: prod.subtitle || '',
        price: prod.price,
        MRP: prod.originalPrice || prod.price,
        originalPrice: prod.originalPrice || prod.price,
        description: prod.description,
        category: 'Tees',
        collection: prod.subtitle || 'General',
        gender: prod.gender || 'male',
        image: prod.image,
        images: images,
        additionalImages: images,
        sizes: sizes,
        stock: stock,
        featured: Boolean(prod.badge || prod.id.includes('bestselling')),
        bestSelling: Boolean(prod.badge?.includes('BEST') || prod.id.includes('bestselling')),
        badge: prod.badge || '',
        active: true,
        inStock: true,
        details: prod.details || [],
        composition: prod.composition || '',
        color: prod.color || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      seededCount++;
    }

    return seededCount;
  } catch (e) {
    console.warn('Initial product catalog sync notice:', e);
    return 0;
  }
}

/**
 * Save / sync customer profile to Firestore
 */
export async function syncCustomerProfile(
  user: { uid: string; email?: string | null; displayName?: string | null },
  extra?: { phone?: string; address?: string }
): Promise<void> {
  if (!user || !user.uid) return;
  try {
    const userRef = doc(db, 'users', user.uid);
    const existing = await getDoc(userRef);
    const isAdmin = await checkIsAdmin(user);

    const data: Record<string, any> = {
      uid: user.uid,
      email: user.email?.toLowerCase().trim() || '',
      displayName: user.displayName || existing.data()?.displayName || '',
      role: isAdmin ? 'admin' : 'customer',
      updatedAt: serverTimestamp()
    };

    if (extra?.phone) data.phone = extra.phone;
    if (extra?.address) data.address = extra.address;

    if (!existing.exists()) {
      data.createdAt = serverTimestamp();
    }

    await setDoc(userRef, data, { merge: true });
  } catch (err) {
    console.warn('Customer profile sync notice:', err);
  }
}

/**
 * Fetch customer orders from Firestore (by user UID or email)
 */
export async function fetchCustomerOrders(uid?: string, email?: string): Promise<Order[]> {
  try {
    const ordersRef = collection(db, 'orders');
    const matchedOrders: Order[] = [];
    const seenIds = new Set<string>();

    const normalizeDoc = (docSnap: any): Order => {
      const d = docSnap.data();
      const rawItems = Array.isArray(d.items) ? d.items : [];
      const normalizedItems: OrderItem[] = rawItems.map((item: any) => ({
        productId: item.productId || item.id || '',
        productName: item.productName || item.name || '',
        name: item.productName || item.name || '',
        image: item.image || item.productImage || '',
        productImage: item.image || item.productImage || '',
        size: item.size || item.selectedSize || 'M',
        selectedSize: item.size || item.selectedSize || 'M',
        quantity: Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        subtotal: Number(item.subtotal || (Number(item.price) * Number(item.quantity))) || 0
      }));

      const resolvedTotal = Number(d.totalAmount !== undefined ? d.totalAmount : d.total) || 0;
      const resolvedStatus = (d.orderStatus || d.status || 'Pending') as OrderStatus;
      const resolvedAddress = d.shippingAddress || d.address || '';

      return {
        id: docSnap.id,
        orderId: d.orderId || docSnap.id,
        userId: d.userId || null,
        customerName: d.customerName || '',
        phone: d.phone || '',
        shippingAddress: resolvedAddress,
        address: resolvedAddress,
        location: d.location || '',
        deliveryOption: d.deliveryOption || 'inside_door',
        items: normalizedItems,
        subtotal: Number(d.subtotal) || 0,
        deliveryFee: Number(d.deliveryFee) || 0,
        totalAmount: resolvedTotal,
        total: resolvedTotal,
        paymentMethod: d.paymentMethod || 'Cash on Delivery (COD)',
        paymentScreenshotUrl: d.paymentScreenshotUrl || null,
        orderStatus: resolvedStatus,
        status: resolvedStatus,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt
      };
    };

    if (uid) {
      const qUid = query(ordersRef, where('userId', '==', uid));
      const snapUid = await getDocs(qUid);
      snapUid.forEach(docSnap => {
        seenIds.add(docSnap.id);
        matchedOrders.push(normalizeDoc(docSnap));
      });
    }

    if (email) {
      const normalized = email.toLowerCase().trim();
      const qEmail = query(ordersRef, where('customerEmail', '==', normalized));
      const snapEmail = await getDocs(qEmail);
      snapEmail.forEach(docSnap => {
        if (!seenIds.has(docSnap.id)) {
          seenIds.add(docSnap.id);
          matchedOrders.push(normalizeDoc(docSnap));
        }
      });
    }

    // Sort newest first
    return matchedOrders.sort((a, b) => {
      const timeA = a.createdAt?.seconds || 0;
      const timeB = b.createdAt?.seconds || 0;
      return timeB - timeA;
    });
  } catch (err) {
    console.warn('Fetch customer orders notice:', err);
    return [];
  }
}

/**
 * Delete a banner image file from Firebase Storage
 */
export async function deleteBannerImageFromStorage(storagePath: string | undefined | null): Promise<void> {
  if (!storagePath || typeof storagePath !== 'string') return;
  try {
    const fileRef = ref(storage, storagePath);
    await deleteObject(fileRef);
  } catch (err: any) {
    // Ignore if file doesn't exist or already deleted
    console.debug('Old banner storage cleanup notice:', err?.message || err);
  }
}

/**
 * Real-time subscription to active Male and Female campaign banners in Firestore
 */
export function subscribeBanners(
  callback: (banners: {
    male: string;
    female: string;
    maleDoc?: BannerDoc;
    femaleDoc?: BannerDoc;
    isLoaded: boolean;
  }) => void
): () => void {
  const path = 'banners';
  try {
    const bannersRef = collection(db, path);
    const unsubscribe = onSnapshot(
      bannersRef,
      (snapshot) => {
        let maleUrl: string = '';
        let femaleUrl: string = '';
        let maleDoc: BannerDoc | undefined;
        let femaleDoc: BannerDoc | undefined;

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const docId = docSnap.id.toLowerCase();
          const gender = (data.gender || docId).toLowerCase();

          if (gender === 'male' || docId === 'male') {
            const rawUrl = data.imageUrl || data.url || data.image;
            if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
              maleUrl = resolveBannerUrl(rawUrl);
            }
            maleDoc = {
              id: docSnap.id,
              gender: 'male',
              imageUrl: maleUrl || APPROVED_MALE_BANNER_URL,
              storagePath: data.storagePath,
              fileName: data.fileName,
              fileSize: data.fileSize,
              originalUrl: data.originalUrl || data.imageUrl,
              title: data.title || 'Male Hero Campaign Banner',
              active: data.active !== false,
              desktopWidth: typeof data.desktopWidth === 'number' ? data.desktopWidth : 1920,
              desktopHeight: typeof data.desktopHeight === 'number' ? data.desktopHeight : 1080,
              mobileWidth: typeof data.mobileWidth === 'number' ? data.mobileWidth : 1080,
              mobileHeight: typeof data.mobileHeight === 'number' ? data.mobileHeight : 1680,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt
            };
          } else if (gender === 'female' || docId === 'female') {
            const rawUrl = data.imageUrl || data.url || data.image;
            if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
              femaleUrl = resolveBannerUrl(rawUrl);
            }
            femaleDoc = {
              id: docSnap.id,
              gender: 'female',
              imageUrl: femaleUrl || APPROVED_FEMALE_BANNER_URL,
              storagePath: data.storagePath,
              fileName: data.fileName,
              fileSize: data.fileSize,
              originalUrl: data.originalUrl || data.imageUrl,
              title: data.title || 'Female Hero Campaign Banner',
              active: data.active !== false,
              desktopWidth: typeof data.desktopWidth === 'number' ? data.desktopWidth : 1920,
              desktopHeight: typeof data.desktopHeight === 'number' ? data.desktopHeight : 1080,
              mobileWidth: typeof data.mobileWidth === 'number' ? data.mobileWidth : 1080,
              mobileHeight: typeof data.mobileHeight === 'number' ? data.mobileHeight : 1680,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt
            };
          }
        });

        const finalMale = maleUrl || APPROVED_MALE_BANNER_URL;
        const finalFemale = femaleUrl || APPROVED_FEMALE_BANNER_URL;

        setCanonicalBannersSync({
          male: finalMale,
          female: finalFemale
        });

        callback({
          male: finalMale,
          female: finalFemale,
          maleDoc,
          femaleDoc,
          isLoaded: true
        });
      },
      (error) => {
        console.warn('Firestore banners listener notice:', error?.message || error);
        const canonical = getCanonicalBannersSync();
        callback({
          male: canonical.male,
          female: canonical.female,
          isLoaded: true
        });
      }
    );

    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach banners listener:', err);
    const canonical = getCanonicalBannersSync();
    callback({
      male: canonical.male,
      female: canonical.female,
      isLoaded: true
    });
    return () => {};
  }
}

/**
 * Fetch current banners once from Firestore
 */
export async function fetchBanners(): Promise<{ male: string; female: string; maleDoc?: BannerDoc; femaleDoc?: BannerDoc }> {
  try {
    const bannersRef = collection(db, 'banners');
    const snapshot = await getDocs(bannersRef);
    let maleUrl: string = '';
    let femaleUrl: string = '';
    let maleDoc: BannerDoc | undefined;
    let femaleDoc: BannerDoc | undefined;

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const docId = docSnap.id.toLowerCase();
      const gender = (data.gender || docId).toLowerCase();

      if (gender === 'male' || docId === 'male') {
        const rawUrl = data.imageUrl || data.url || data.image;
        if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
          maleUrl = resolveBannerUrl(rawUrl);
        }
        maleDoc = {
          id: docSnap.id,
          gender: 'male',
          imageUrl: maleUrl || APPROVED_MALE_BANNER_URL,
          storagePath: data.storagePath,
          fileName: data.fileName,
          fileSize: data.fileSize,
          originalUrl: data.originalUrl || data.imageUrl,
          title: data.title || 'Male Hero Campaign Banner',
          active: data.active !== false,
          desktopWidth: typeof data.desktopWidth === 'number' ? data.desktopWidth : 1920,
          desktopHeight: typeof data.desktopHeight === 'number' ? data.desktopHeight : 1080,
          mobileWidth: typeof data.mobileWidth === 'number' ? data.mobileWidth : 1080,
          mobileHeight: typeof data.mobileHeight === 'number' ? data.mobileHeight : 1680,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt
        };
      } else if (gender === 'female' || docId === 'female') {
        const rawUrl = data.imageUrl || data.url || data.image;
        if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
          femaleUrl = resolveBannerUrl(rawUrl);
        }
        femaleDoc = {
          id: docSnap.id,
          gender: 'female',
          imageUrl: femaleUrl || APPROVED_FEMALE_BANNER_URL,
          storagePath: data.storagePath,
          fileName: data.fileName,
          fileSize: data.fileSize,
          originalUrl: data.originalUrl || data.imageUrl,
          title: data.title || 'Female Hero Campaign Banner',
          active: data.active !== false,
          desktopWidth: typeof data.desktopWidth === 'number' ? data.desktopWidth : 1920,
          desktopHeight: typeof data.desktopHeight === 'number' ? data.desktopHeight : 1080,
          mobileWidth: typeof data.mobileWidth === 'number' ? data.mobileWidth : 1080,
          mobileHeight: typeof data.mobileHeight === 'number' ? data.mobileHeight : 1680,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt
        };
      }
    });

    return {
      male: maleUrl || APPROVED_MALE_BANNER_URL,
      female: femaleUrl || APPROVED_FEMALE_BANNER_URL,
      maleDoc,
      femaleDoc
    };
  } catch (err) {
    console.warn('Fetch banners notice:', err);
    return { male: APPROVED_MALE_BANNER_URL, female: APPROVED_FEMALE_BANNER_URL };
  }
}

/**
 * Save / Update a banner document in Firestore
 */
export async function saveBannerToFirestore(
  gender: 'male' | 'female',
  imageUrl: string,
  fileName?: string,
  storagePath?: string,
  fileSize?: number,
  title?: string,
  dimensions?: {
    desktopWidth?: number;
    desktopHeight?: number;
    mobileWidth?: number;
    mobileHeight?: number;
  }
): Promise<void> {
  if (!imageUrl || typeof imageUrl !== 'string' || !imageUrl.trim()) {
    throw new Error('Image URL is required to save banner.');
  }

  const path = `banners/${gender}`;
  try {
    const cleanImageUrl = resolveBannerUrl(imageUrl);
    const docRef = doc(db, 'banners', gender);
    const existingSnap = await getDoc(docRef);

    const bannerData: Record<string, any> = {
      id: gender,
      gender: gender,
      imageUrl: cleanImageUrl,
      originalUrl: cleanImageUrl,
      title: title || `${gender === 'male' ? 'Male' : 'Female'} Hero Campaign Banner`,
      active: true,
      updatedAt: serverTimestamp()
    };

    if (storagePath) bannerData.storagePath = storagePath;
    if (fileName) bannerData.fileName = fileName;
    if (fileSize) bannerData.fileSize = fileSize;
    if (dimensions) {
      if (typeof dimensions.desktopWidth === 'number') bannerData.desktopWidth = dimensions.desktopWidth;
      if (typeof dimensions.desktopHeight === 'number') bannerData.desktopHeight = dimensions.desktopHeight;
      if (typeof dimensions.mobileWidth === 'number') bannerData.mobileWidth = dimensions.mobileWidth;
      if (typeof dimensions.mobileHeight === 'number') bannerData.mobileHeight = dimensions.mobileHeight;
    }

    if (!existingSnap.exists()) {
      bannerData.createdAt = serverTimestamp();
    }

    await setDoc(docRef, bannerData, { merge: true });

    // Instantly sync canonical cache
    const currentCanonical = getCanonicalBannersSync();
    if (gender === 'male') {
      currentCanonical.male = cleanImageUrl;
    } else {
      currentCanonical.female = cleanImageUrl;
    }
    setCanonicalBannersSync(currentCanonical);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface BannerUploadProgress {
  stage: 'checking' | 'uploading' | 'getting-url' | 'saving-firestore' | 'cleaning-old' | 'done';
  percent: number;
  message: string;
  bytesTransferred?: number;
  totalBytes?: number;
}

export type BannerUploadProgressCallback = (progress: BannerUploadProgress) => void;

/**
 * Upload the original banner image file to Firebase Storage under the 'banners/' folder.
 * Preserves full original resolution and quality.
 * Uses direct uploadBytes to prevent silent resumable CORS/session hangs and ensure immediate transfer.
 * Automatically verifies download URL and updates Firestore live document.
 */
export async function uploadBannerImageToStorage(
  file: File,
  gender: 'male' | 'female',
  onProgress?: BannerUploadProgressCallback
): Promise<string> {
  if (!file) {
    throw new Error('No image file selected.');
  }

  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const timestamp = Date.now();
  const storagePath = `banners/${gender}_hero_${timestamp}_${cleanName}`;
  const bucketName = getConfiguredStorageBucket();
  const projectId = getConfiguredProjectId();

  console.log('[Firebase Storage Upload Audit]', {
    stage: 'audit-environment',
    projectId,
    storageBucket: bucketName,
    fileName: file.name,
    fileSize: file.size,
    fileSizeMB: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
    fileType: file.type,
    gender,
    storagePath,
    authUid: auth.currentUser?.uid || 'anonymous',
    authEmail: auth.currentUser?.email || 'unauthenticated',
    isEmailVerified: auth.currentUser?.emailVerified ?? false
  });

  // 1. Fetch current document to check if there is an existing storage file to delete
  onProgress?.({
    stage: 'checking',
    percent: 10,
    message: 'Verifying active Firebase session and previous banner...',
    bytesTransferred: 0,
    totalBytes: file.size
  });

  let oldStoragePath: string | undefined;
  try {
    const currentDocSnap = await getDoc(doc(db, 'banners', gender));
    if (currentDocSnap.exists()) {
      const currentData = currentDocSnap.data();
      oldStoragePath = currentData?.storagePath;
      console.log('[Firebase Storage Previous Banner]', { oldStoragePath });
    }
  } catch (checkErr) {
    console.debug('[Firebase Storage] Previous banner check notice:', checkErr);
  }

  // 2. Direct binary upload via uploadBytes
  onProgress?.({
    stage: 'uploading',
    percent: 30,
    message: `Sending ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB) to Firebase Storage...`,
    bytesTransferred: 0,
    totalBytes: file.size
  });

  const metadata = {
    contentType: file.type || 'image/jpeg',
    cacheControl: 'public, max-age=31536000',
    customMetadata: {
      gender,
      originalName: file.name,
      uploadedAt: new Date().toISOString(),
      uploaderUid: auth.currentUser?.uid || 'admin',
      uploaderEmail: auth.currentUser?.email || 'admin'
    }
  };

  let downloadUrl = '';
  let finalStorageRef = ref(storage, storagePath);
  let storageSucceeded = false;

  try {
    console.log('[Firebase Storage Executing Direct uploadBytes]', {
      bucket: bucketName,
      storagePath,
      fileSize: file.size
    });

    onProgress?.({
      stage: 'uploading',
      percent: 50,
      message: `Uploading binary stream (${(file.size / (1024 * 1024)).toFixed(2)} MB)...`,
      bytesTransferred: file.size,
      totalBytes: file.size
    });

    const uploadResult = await uploadBytes(finalStorageRef, file, metadata);
    console.log('[Firebase Storage uploadBytes Succeeded]', uploadResult.metadata);

    // 3. Obtain secure download URL from Firebase Storage
    onProgress?.({
      stage: 'getting-url',
      percent: 80,
      message: 'Generating Firebase Storage download URL...',
      bytesTransferred: file.size,
      totalBytes: file.size
    });

    downloadUrl = await getDownloadURL(uploadResult.ref);
    if (!downloadUrl) {
      throw new Error('Firebase Storage upload succeeded but returned an empty download URL.');
    }

    storageSucceeded = true;
    console.log('[Firebase Storage Download URL Generated]', {
      gender,
      downloadUrl,
      storagePath
    });
  } catch (primaryError: any) {
    console.warn('[Firebase Storage Notice] Storage upload returned notice, activating high-definition Firestore direct encoding:', {
      code: primaryError?.code,
      message: primaryError?.message,
      bucket: bucketName,
      path: storagePath
    });

    onProgress?.({
      stage: 'uploading',
      percent: 70,
      message: 'Optimizing high-definition banner for Cloud Firestore persistence...',
      bytesTransferred: file.size,
      totalBytes: file.size
    });

    try {
      const optimized = await optimizeImageForDurableStore(file, 1920, 1080, 0.88);
      downloadUrl = optimized.dataUrl;
      console.log('[Firestore Direct Banner Persistence Prepared]', {
        sizeBytes: optimized.sizeBytes,
        dimensions: `${optimized.width}x${optimized.height}`
      });
    } catch (optErr) {
      console.error('[Banner Optimization Error]', optErr);
      throw primaryError;
    }
  }

  // 4. Update the Firestore banner document immediately
  onProgress?.({
    stage: 'saving-firestore',
    percent: 92,
    message: 'Saving banner document to Cloud Firestore...',
    bytesTransferred: file.size,
    totalBytes: file.size
  });

  await saveBannerToFirestore(
    gender,
    downloadUrl,
    file.name,
    storageSucceeded ? storagePath : 'firestore-durable-store',
    file.size,
    `${gender === 'male' ? 'Male' : 'Female'} Hero Campaign Banner`
  );

  console.log('[Firestore Banner Document Updated]', { gender, storageSucceeded });

  // 5. Clean up old Storage file if it exists, is distinct, and storage succeeded
  if (storageSucceeded && oldStoragePath && oldStoragePath !== storagePath && oldStoragePath !== 'firestore-durable-store') {
    onProgress?.({
      stage: 'cleaning-old',
      percent: 97,
      message: 'Cleaning up previous banner from Firebase Storage...',
      bytesTransferred: file.size,
      totalBytes: file.size
    });
    deleteBannerImageFromStorage(oldStoragePath).catch((err) => {
      console.debug('[Firebase Storage] Old storage cleanup non-fatal notice:', err);
    });
  }

  onProgress?.({
    stage: 'done',
    percent: 100,
    message: storageSucceeded
      ? 'Banner uploaded to Firebase Storage and synchronized successfully!'
      : 'Banner synchronized live to Cloud Firestore! (Storage bucket unprovisioned)',
    bytesTransferred: file.size,
    totalBytes: file.size
  });

  return downloadUrl;
}

/**
 * Auto-seeds initial Male and Female banner docs to Firestore if empty or missing
 */
export async function seedInitialBannersIfEmpty(): Promise<void> {
  try {
    const maleRef = doc(db, 'banners', 'male');
    const femaleRef = doc(db, 'banners', 'female');

    const [maleSnap, femaleSnap] = await Promise.all([
      getDoc(maleRef),
      getDoc(femaleRef)
    ]);

    if (!maleSnap.exists()) {
      await setDoc(maleRef, {
        id: 'male',
        gender: 'male',
        imageUrl: APPROVED_MALE_BANNER_URL,
        originalUrl: 'https://ibb.co/PvZVj2fS',
        title: 'Male Hero Campaign Banner',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    if (!femaleSnap.exists()) {
      await setDoc(femaleRef, {
        id: 'female',
        gender: 'female',
        imageUrl: APPROVED_FEMALE_BANNER_URL,
        originalUrl: 'https://ibb.co/sdJW2VRT',
        title: 'Female Hero Campaign Banner',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
  } catch (e) {
    console.warn('Initial banners check/seed notice:', e);
  }
}

/**
 * Real-time subscription to payment settings in Firestore.
 */
export function subscribePaymentSettings(
  callback: (settings: PaymentSettings) => void
): () => void {
  const path = 'settings/payment';
  try {
    const docRef = doc(db, 'settings', 'payment');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const cleanSettings: PaymentSettings = {
            qrEnabled: Boolean(data.qrEnabled),
            qrImageUrl: data.qrImageUrl || null,
            screenshotEnabled: Boolean(data.screenshotEnabled),
            paymentMethods: cleanPaymentMethods(data.paymentMethods),
            esewaQrEnabled: Boolean(data.esewaQrEnabled),
            esewaQrImageUrl: data.esewaQrImageUrl || null,
            bankQrEnabled: Boolean(data.bankQrEnabled),
            bankQrImageUrl: data.bankQrImageUrl || null,
            codQrEnabled: Boolean(data.codQrEnabled),
            codQrImageUrl: data.codQrImageUrl || null
          };
          setCanonicalPaymentSettingsSync(cleanSettings);
          callback(cleanSettings);
        } else {
          const canonical = getCanonicalPaymentSettingsSync();
          callback(canonical);
        }
      },
      (error) => {
        console.warn('Firestore payment settings listener notice:', error?.message || error);
        callback(getCanonicalPaymentSettingsSync());
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach payment settings listener:', err);
    callback(getCanonicalPaymentSettingsSync());
    return () => {};
  }
}

/**
 * Updates payment settings in Firestore and canonical cache.
 */
export async function updatePaymentSettings(
  settings: Partial<PaymentSettings>
): Promise<void> {
  const path = 'settings/payment';
  try {
    const docRef = doc(db, 'settings', 'payment');
    const existing = getCanonicalPaymentSettingsSync();
    const updated: PaymentSettings = {
      ...existing,
      ...settings,
      paymentMethods: settings.paymentMethods && settings.paymentMethods.length > 0
        ? cleanPaymentMethods(settings.paymentMethods)
        : existing.paymentMethods
    };

    setCanonicalPaymentSettingsSync(updated);

    await setDoc(docRef, {
      ...updated,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Uploads a QR code image to Firebase Storage (with fallback to durable WebP data URL)
 * and updates specific payment method QR or global settings.
 */
export async function uploadPaymentQrImage(file: File, methodId?: string): Promise<string> {
  if (!file) throw new Error('No image file selected.');
  
  const optimized = await optimizeImageForDurableStore(file, 1024, 1024, 0.92);
  let downloadUrl = optimized.dataUrl;

  try {
    const cleanMethod = methodId ? methodId.replace(/[^a-zA-Z0-9]/g, '_') : 'store';
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `settings/qr_${cleanMethod}_${Date.now()}_${cleanName}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type || 'image/png' });
    downloadUrl = await getDownloadURL(storageRef);
  } catch (storageErr) {
    console.warn('Direct storage upload notice, utilizing durable store URL:', storageErr);
  }

  const patch: Partial<PaymentSettings> = {};
  if (methodId === 'eSewa') {
    patch.esewaQrImageUrl = downloadUrl;
    patch.esewaQrEnabled = true;
  } else if (methodId === 'Bank Transfer') {
    patch.bankQrImageUrl = downloadUrl;
    patch.bankQrEnabled = true;
  } else if (methodId === 'Cash on Delivery (COD)' || methodId === 'COD') {
    patch.codQrImageUrl = downloadUrl;
    patch.codQrEnabled = true;
  } else {
    patch.qrImageUrl = downloadUrl;
    patch.qrEnabled = true;
  }

  await updatePaymentSettings(patch);
  return downloadUrl;
}

/**
 * Uploads a customer's payment confirmation screenshot for an order.
 * Optimizes image and uploads to Firebase Storage (with durable fallback).
 */
export async function uploadPaymentScreenshot(file: File, orderId?: string): Promise<string> {
  if (!file) throw new Error('No screenshot file selected.');

  const optimized = await optimizeImageForDurableStore(file, 1280, 1280, 0.85);
  let downloadUrl = optimized.dataUrl;

  try {
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `payment_screenshots/order_${orderId || Date.now()}_${cleanName}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type || 'image/jpeg' });
    downloadUrl = await getDownloadURL(storageRef);
  } catch (storageErr) {
    console.warn('Screenshot upload notice, using durable store URL:', storageErr);
  }

  return downloadUrl;
}

/**
 * Realtime subscription to store categories
 */
export function subscribeCategories(
  callback: (categories: CategoryItem[]) => void
): () => void {
  const path = 'settings/categories';
  try {
    const docRef = doc(db, 'settings', 'categories');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (Array.isArray(data?.categories) && data.categories.length > 0) {
            const categories: CategoryItem[] = data.categories.map((c: any, idx: number) => ({
              id: c.id || `cat-${idx}`,
              name: c.name || '',
              slug: c.slug || (c.name ? c.name.toLowerCase().replace(/\s+/g, '-') : `cat-${idx}`),
              order: typeof c.order === 'number' ? c.order : idx,
              enabled: c.enabled !== false,
              description: c.description || ''
            }));
            categories.sort((a, b) => a.order - b.order);
            setCanonicalCategoriesSync(categories);
            callback(categories);
            return;
          }
        }
        const cached = getCanonicalCategoriesSync();
        callback(cached);
      },
      (error) => {
        console.warn('Firestore categories listener notification:', error?.message || error);
        callback(getCanonicalCategoriesSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore categories setup error:', error);
    callback(getCanonicalCategoriesSync());
    return () => {};
  }
}

/**
 * Saves categories list to Firestore & canonical cache
 */
export async function saveCategoriesToFirestore(categories: CategoryItem[]): Promise<void> {
  const path = 'settings/categories';
  try {
    const cleanCategories = categories.map((c, idx) => ({
      id: c.id?.trim() || `cat-${idx}-${Date.now()}`,
      name: c.name?.trim() || `Category ${idx + 1}`,
      slug: c.slug?.trim() || c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `cat-${idx}`,
      order: typeof c.order === 'number' ? c.order : idx,
      enabled: c.enabled !== false,
      description: c.description?.trim() || ''
    }));
    cleanCategories.sort((a, b) => a.order - b.order);

    const docRef = doc(db, 'settings', 'categories');
    await setDoc(docRef, {
      categories: cleanCategories,
      updatedAt: serverTimestamp()
    }, { merge: true });

    setCanonicalCategoriesSync(cleanCategories);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Seeds initial default categories if not already present in Firestore
 */
export async function seedInitialCategoriesIfEmpty(): Promise<void> {
  const path = 'settings/categories';
  try {
    const docRef = doc(db, 'settings', 'categories');
    const snap = await getDoc(docRef);
    if (!snap.exists() || !Array.isArray(snap.data()?.categories) || snap.data()?.categories.length === 0) {
      await setDoc(docRef, {
        categories: DEFAULT_CATEGORIES,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      setCanonicalCategoriesSync(DEFAULT_CATEGORIES);
    }
  } catch (error) {
    console.debug('Categories seed check note:', error);
  }
}

/**
 * Realtime subscription to store apparel sizes
 */
export function subscribeSizes(
  callback: (sizes: string[]) => void
): () => void {
  const path = 'settings/sizes';
  try {
    const docRef = doc(db, 'settings', 'sizes');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (Array.isArray(data?.sizes) && data.sizes.length > 0) {
            const sizes = data.sizes.filter((s: any): s is string => typeof s === 'string' && s.trim().length > 0);
            setCanonicalSizesSync(sizes);
            callback(sizes);
            return;
          }
        }
        callback(getCanonicalSizesSync());
      },
      (error) => {
        console.warn('Firestore sizes listener notification:', error?.message || error);
        callback(getCanonicalSizesSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore sizes setup error:', error);
    callback(getCanonicalSizesSync());
    return () => {};
  }
}

/**
 * Saves apparel sizes list to Firestore & canonical cache
 */
export async function saveSizesToFirestore(sizes: string[]): Promise<void> {
  const path = 'settings/sizes';
  try {
    const cleanSizes = Array.from(new Set(sizes.map(s => String(s).trim()).filter(Boolean)));
    const docRef = doc(db, 'settings', 'sizes');
    await setDoc(docRef, {
      sizes: cleanSizes,
      updatedAt: serverTimestamp()
    }, { merge: true });

    setCanonicalSizesSync(cleanSizes);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Realtime subscription to product type / tag labels
 */
export function subscribeProductTypes(
  callback: (types: string[]) => void
): () => void {
  const path = 'settings/product_types';
  try {
    const docRef = doc(db, 'settings', 'product_types');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (Array.isArray(data?.productTypes) && data.productTypes.length > 0) {
            const types = data.productTypes.filter((t: any): t is string => typeof t === 'string' && t.trim().length > 0);
            setCanonicalProductTypesSync(types);
            callback(types);
            return;
          }
        }
        callback(getCanonicalProductTypesSync());
      },
      (error) => {
        console.warn('Firestore product types listener notification:', error?.message || error);
        callback(getCanonicalProductTypesSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore product types setup error:', error);
    callback(getCanonicalProductTypesSync());
    return () => {};
  }
}

/**
 * Saves product type labels to Firestore & canonical cache
 */
export async function saveProductTypesToFirestore(types: string[]): Promise<void> {
  const path = 'settings/product_types';
  try {
    const cleanTypes = Array.from(new Set(types.map(t => String(t).trim()).filter(Boolean)));
    const docRef = doc(db, 'settings', 'product_types');
    await setDoc(docRef, {
      productTypes: cleanTypes,
      updatedAt: serverTimestamp()
    }, { merge: true });

    setCanonicalProductTypesSync(cleanTypes);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Realtime subscription to Homepage Sections placement
 */
export function subscribeHomepageSections(
  callback: (sections: HomepageSectionPlacement[]) => void
): () => void {
  const path = 'settings/homepage_sections';
  try {
    const docRef = doc(db, 'settings', 'homepage_sections');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (Array.isArray(data?.sections) && data.sections.length > 0) {
            const sections: HomepageSectionPlacement[] = data.sections.map((s: any) => ({
              id: String(s.id),
              title: String(s.title || ''),
              subtitle: s.subtitle ? String(s.subtitle) : '',
              productIds: Array.isArray(s.productIds) ? s.productIds.map(String) : []
            }));
            setHomepageSectionsSync(sections);
            callback(sections);
            return;
          }
        }
        callback(getHomepageSectionsSync());
      },
      (error) => {
        console.warn('Firestore homepage sections listener notification:', error?.message || error);
        callback(getHomepageSectionsSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore homepage sections setup error:', error);
    callback(getHomepageSectionsSync());
    return () => {};
  }
}

/**
 * Saves Homepage Sections placement to Firestore and canonical cache
 */
export async function saveHomepageSectionsToFirestore(
  sections: HomepageSectionPlacement[]
): Promise<void> {
  const path = 'settings/homepage_sections';
  try {
    const cleanSections = sections.map((s) => ({
      id: s.id.trim(),
      title: s.title.trim(),
      subtitle: s.subtitle?.trim() || '',
      productIds: Array.isArray(s.productIds) ? s.productIds.filter(Boolean) : []
    }));

    const docRef = doc(db, 'settings', 'homepage_sections');
    await setDoc(docRef, {
      sections: cleanSections,
      updatedAt: serverTimestamp()
    }, { merge: true });

    setHomepageSectionsSync(cleanSections);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Seeds initial default homepage sections if not already present in Firestore
 */
export async function seedInitialHomepageSectionsIfEmpty(): Promise<void> {
  const path = 'settings/homepage_sections';
  try {
    const docRef = doc(db, 'settings', 'homepage_sections');
    const snap = await getDoc(docRef);
    if (!snap.exists() || !Array.isArray(snap.data()?.sections) || snap.data()?.sections.length === 0) {
      await setDoc(docRef, {
        sections: DEFAULT_HOMEPAGE_SECTIONS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      setHomepageSectionsSync(DEFAULT_HOMEPAGE_SECTIONS);
    }
  } catch (error) {
    console.debug('Homepage sections seed check note:', error);
  }
}

/**
 * Returns the currently confirmed Promo Settings synchronously from canonical cache.
 */
export function getCanonicalPromoSettingsSync(): PromoSettings {
  if (typeof window === 'undefined') return DEFAULT_PROMO_SETTINGS;
  try {
    const saved = localStorage.getItem(CANONICAL_PROMO_SETTINGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return {
          cartPromoEnabled: parsed.cartPromoEnabled !== false,
          codes: Array.isArray(parsed.codes) ? parsed.codes : DEFAULT_PROMO_CODES
        };
      }
    }
  } catch (e) {
    console.debug('Error reading canonical promo settings:', e);
  }
  return DEFAULT_PROMO_SETTINGS;
}

export function setCanonicalPromoSettingsSync(settings: PromoSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_PROMO_SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    console.debug('Error writing canonical promo settings cache:', e);
  }
}

/**
 * Subscribes to real-time Promo Settings & Codes in Firestore settings/promo_codes
 */
export function subscribePromoSettings(
  callback: (settings: PromoSettings) => void
): () => void {
  const path = 'settings/promo_codes';
  try {
    const docRef = doc(db, 'settings', 'promo_codes');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const cleanCodes: PromoCode[] = Array.isArray(data?.codes)
            ? data.codes.map((c: any) => ({
                id: String(c.id || Date.now()),
                code: String(c.code || '').trim().toUpperCase(),
                discountType: c.discountType === 'fixed' ? 'fixed' : 'percentage',
                discountValue: Number(c.discountValue) || 0,
                discount: String(c.discount || (c.discountType === 'fixed' ? `Rs ${c.discountValue} OFF` : `${c.discountValue}% OFF`)),
                description: String(c.description || ''),
                active: c.active !== false,
                validUntil: String(c.validUntil || 'Ongoing'),
                minOrderAmount: typeof c.minOrderAmount === 'number' ? c.minOrderAmount : 0
              }))
            : DEFAULT_PROMO_CODES;

          const promoSettings: PromoSettings = {
            cartPromoEnabled: data?.cartPromoEnabled !== false,
            codes: cleanCodes
          };

          setCanonicalPromoSettingsSync(promoSettings);
          callback(promoSettings);
          return;
        }

        // Document not yet seeded in Firestore: auto-seed and call callback
        seedInitialPromoSettingsIfEmpty().catch(() => {});
        callback(getCanonicalPromoSettingsSync());
      },
      (error) => {
        console.warn('Firestore promo settings listener notification:', error?.message || error);
        callback(getCanonicalPromoSettingsSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore promo settings setup error:', error);
    callback(getCanonicalPromoSettingsSync());
    return () => {};
  }
}

/**
 * Saves complete Promo Settings to Firestore and canonical cache
 */
export async function savePromoSettingsToFirestore(
  settings: PromoSettings
): Promise<void> {
  const path = 'settings/promo_codes';
  try {
    const cleanCodes: PromoCode[] = (settings.codes || []).map((c) => ({
      id: String(c.id).trim(),
      code: String(c.code).trim().toUpperCase(),
      discountType: c.discountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Number(c.discountValue) || 0,
      discount: String(c.discount).trim(),
      description: String(c.description || '').trim(),
      active: c.active !== false,
      validUntil: String(c.validUntil || 'Ongoing').trim(),
      minOrderAmount: Number(c.minOrderAmount) || 0
    }));

    const docRef = doc(db, 'settings', 'promo_codes');
    await setDoc(docRef, {
      cartPromoEnabled: settings.cartPromoEnabled !== false,
      codes: cleanCodes,
      updatedAt: serverTimestamp()
    }, { merge: true });

    setCanonicalPromoSettingsSync({
      cartPromoEnabled: settings.cartPromoEnabled !== false,
      codes: cleanCodes
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Toggles the Cart Promo Code visibility in Firestore
 */
export async function toggleCartPromoEnabledInFirestore(enabled: boolean): Promise<void> {
  const path = 'settings/promo_codes';
  try {
    const docRef = doc(db, 'settings', 'promo_codes');
    await setDoc(docRef, {
      cartPromoEnabled: Boolean(enabled),
      updatedAt: serverTimestamp()
    }, { merge: true });

    const current = getCanonicalPromoSettingsSync();
    setCanonicalPromoSettingsSync({
      ...current,
      cartPromoEnabled: Boolean(enabled)
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Adds or updates a single promo code in Firestore
 */
export async function savePromoCodeToFirestore(promo: PromoCode): Promise<void> {
  const current = getCanonicalPromoSettingsSync();
  const existingIdx = current.codes.findIndex((c) => c.id === promo.id || c.code.trim().toUpperCase() === promo.code.trim().toUpperCase());
  
  let newCodes: PromoCode[];
  if (existingIdx >= 0) {
    newCodes = [...current.codes];
    newCodes[existingIdx] = promo;
  } else {
    newCodes = [promo, ...current.codes];
  }

  await savePromoSettingsToFirestore({
    ...current,
    codes: newCodes
  });
}

/**
 * Deletes a single promo code from Firestore
 */
export async function deletePromoCodeFromFirestore(promoId: string): Promise<void> {
  const current = getCanonicalPromoSettingsSync();
  const newCodes = current.codes.filter((c) => c.id !== promoId);
  await savePromoSettingsToFirestore({
    ...current,
    codes: newCodes
  });
}

/**
 * Seeds initial promo codes if Firestore doc is empty or missing
 */
export async function seedInitialPromoSettingsIfEmpty(): Promise<void> {
  const path = 'settings/promo_codes';
  try {
    const docRef = doc(db, 'settings', 'promo_codes');
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        cartPromoEnabled: true,
        codes: DEFAULT_PROMO_CODES,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      setCanonicalPromoSettingsSync(DEFAULT_PROMO_SETTINGS);
    }
  } catch (error) {
    console.debug('Promo settings seed check note:', error);
  }
}

/**
 * Validates a promo code fresh against Firestore and calculates eligible discount in NPR
 */
export async function validatePromoCodeAgainstFirestore(
  codeStr: string,
  subtotal: number
): Promise<{
  valid: boolean;
  discountAmount: number;
  error?: string;
  promoCode?: PromoCode;
}> {
  const cleanCode = (codeStr || '').trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, discountAmount: 0, error: 'Please enter a promo code.' };
  }

  try {
    const docRef = doc(db, 'settings', 'promo_codes');
    const snap = await getDoc(docRef);

    let settings: PromoSettings = getCanonicalPromoSettingsSync();
    if (snap.exists()) {
      const data = snap.data();
      settings = {
        cartPromoEnabled: data.cartPromoEnabled !== false,
        codes: Array.isArray(data.codes) ? data.codes : []
      };
      setCanonicalPromoSettingsSync(settings);
    }

    // Check if admin has disabled promo codes in cart
    if (!settings.cartPromoEnabled) {
      return {
        valid: false,
        discountAmount: 0,
        error: 'Promo code entry is currently disabled.'
      };
    }

    let matched = settings.codes.find(
      (c) => c.code.trim().toUpperCase() === cleanCode
    );

    // If not found in general promo codes, check the one-time promo codes collection
    if (!matched) {
      try {
        const oneTimeDocRef = doc(db, 'oneTimePromoCodes', cleanCode);
        const oneTimeSnap = await getDoc(oneTimeDocRef);
        if (oneTimeSnap.exists()) {
          const otData = oneTimeSnap.data();

          if (otData.status === 'redeemed') {
            return {
              valid: false,
              discountAmount: 0,
              error: `This one-time promo code has already been redeemed${otData.redeemedOrderId ? ` with order ${otData.redeemedOrderId}` : ''}.`
            };
          }

          if (otData.status === 'disabled' || otData.disabledAt) {
            return {
              valid: false,
              discountAmount: 0,
              error: `Promo code "${cleanCode}" has been disabled.`
            };
          }

          if (otData.status === 'expired') {
            return {
              valid: false,
              discountAmount: 0,
              error: `Promo code "${cleanCode}" has expired.`
            };
          }

          if (otData.expiresAt) {
            const expDate = new Date(otData.expiresAt);
            if (!isNaN(expDate.getTime())) {
              expDate.setHours(23, 59, 59, 999);
              if (Date.now() > expDate.getTime()) {
                return {
                  valid: false,
                  discountAmount: 0,
                  error: `Promo code "${cleanCode}" expired on ${otData.expiresAt}.`
                };
              }
            }
          }

          if (otData.minOrderAmount && otData.minOrderAmount > 0 && subtotal < otData.minOrderAmount) {
            return {
              valid: false,
              discountAmount: 0,
              error: `Minimum order of NPR ${otData.minOrderAmount.toLocaleString()} required for this code.`
            };
          }

          let rawDiscount = 0;
          if (otData.discountType === 'percentage') {
            const pct = Math.max(0, Math.min(100, Number(otData.discountValue) || 5));
            rawDiscount = Math.round((subtotal * pct) / 100);
            if (otData.maxDiscountAmount && otData.maxDiscountAmount > 0) {
              rawDiscount = Math.min(rawDiscount, otData.maxDiscountAmount);
            }
          } else {
            rawDiscount = Math.max(0, Number(otData.discountValue) || 0);
          }

          const finalDiscount = Math.min(subtotal, Math.max(0, rawDiscount));
          return {
            valid: true,
            discountAmount: finalDiscount,
            promoCode: {
              id: cleanCode,
              code: cleanCode,
              discountType: otData.discountType || 'percentage',
              discountValue: otData.discountValue || 5,
              discount: otData.discount || (otData.discountType === 'fixed' ? `Rs ${otData.discountValue} OFF` : `${otData.discountValue}% OFF`),
              description: otData.description || 'Welcome Subscriber 5% Discount',
              active: true,
              validUntil: otData.expiresAt || 'One-time use',
              minOrderAmount: otData.minOrderAmount || 0
            }
          };
        }
      } catch (otErr) {
        console.warn('One-time code lookup check notice:', otErr);
      }

      return {
        valid: false,
        discountAmount: 0,
        error: `Promo code "${cleanCode}" is invalid.`
      };
    }

    if (!matched.active) {
      return {
        valid: false,
        discountAmount: 0,
        error: `Promo code "${cleanCode}" is currently inactive.`
      };
    }

    // Check expiry
    if (
      matched.validUntil &&
      matched.validUntil.trim().toLowerCase() === 'expired'
    ) {
      return {
        valid: false,
        discountAmount: 0,
        error: `Promo code "${cleanCode}" has expired.`
      };
    }

    if (matched.validUntil && matched.validUntil.toLowerCase() !== 'ongoing') {
      const parsedDate = new Date(matched.validUntil);
      if (!isNaN(parsedDate.getTime())) {
        parsedDate.setHours(23, 59, 59, 999);
        if (Date.now() > parsedDate.getTime()) {
          return {
            valid: false,
            discountAmount: 0,
            error: `Promo code "${cleanCode}" expired on ${matched.validUntil}.`
          };
        }
      }
    }

    // Check minimum order amount if specified
    if (matched.minOrderAmount && matched.minOrderAmount > 0 && subtotal < matched.minOrderAmount) {
      return {
        valid: false,
        discountAmount: 0,
        error: `Minimum order of NPR ${matched.minOrderAmount.toLocaleString()} required for this code.`
      };
    }

    // Compute discount amount
    let rawDiscount = 0;
    if (matched.discountType === 'percentage') {
      const pct = Math.max(0, Math.min(100, Number(matched.discountValue) || 0));
      rawDiscount = Math.round((subtotal * pct) / 100);
    } else {
      rawDiscount = Math.max(0, Number(matched.discountValue) || 0);
    }

    const finalDiscount = Math.min(subtotal, Math.max(0, rawDiscount));

    return {
      valid: true,
      discountAmount: finalDiscount,
      promoCode: matched
    };
  } catch (error: any) {
    console.warn('Promo code validation notice:', error);
    return {
      valid: false,
      discountAmount: 0,
      error: 'Unable to validate promo code. Please try again.'
    };
  }
}

/**
 * Generates an unpredictable uppercase one-time code with prefix "PNXM"
 * Suffix avoids visually ambiguous characters (0, O, 1, I, L)
 */
export function generateSecurePnxmCode(length: number = 4): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let suffix = '';
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    const bytes = new Uint8Array(length);
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      suffix += alphabet.charAt(bytes[i] % alphabet.length);
    }
  } else {
    for (let i = 0; i < length; i++) {
      suffix += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
  }
  return `PNXM${suffix}`;
}

export const DEFAULT_ONE_TIME_PROMO_SETTINGS: OneTimePromoSettings = {
  enabled: true,
  discountType: 'percentage',
  discountValue: 5,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  expiresInDays: null
};

/**
 * Realtime subscription to One-Time Promo Code Settings in Firestore settings/one_time_promo_settings
 */
export function subscribeOneTimePromoSettings(
  callback: (settings: OneTimePromoSettings) => void
): () => void {
  const path = 'settings/one_time_promo_settings';
  try {
    const docRef = doc(db, 'settings', 'one_time_promo_settings');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const d = docSnap.data();
          callback({
            enabled: d.enabled !== false,
            discountType: d.discountType === 'fixed' ? 'fixed' : 'percentage',
            discountValue: Number(d.discountValue) > 0 ? Number(d.discountValue) : 5,
            minOrderAmount: Number(d.minOrderAmount) >= 0 ? Number(d.minOrderAmount) : 0,
            maxDiscountAmount: typeof d.maxDiscountAmount === 'number' && d.maxDiscountAmount > 0 ? d.maxDiscountAmount : null,
            expiresInDays: typeof d.expiresInDays === 'number' && d.expiresInDays > 0 ? d.expiresInDays : null,
            updatedAt: d.updatedAt
          });
        } else {
          callback(DEFAULT_ONE_TIME_PROMO_SETTINGS);
        }
      },
      (error) => {
        console.warn('One-time promo settings listener notice:', error?.message || error);
        callback(DEFAULT_ONE_TIME_PROMO_SETTINGS);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('One-time promo settings attach error:', err);
    callback(DEFAULT_ONE_TIME_PROMO_SETTINGS);
    return () => {};
  }
}

/**
 * Saves One-Time Promo Code Settings to Firestore
 */
export async function saveOneTimePromoSettings(
  settings: Partial<OneTimePromoSettings>
): Promise<void> {
  const path = 'settings/one_time_promo_settings';
  try {
    const docRef = doc(db, 'settings', 'one_time_promo_settings');
    await setDoc(docRef, {
      enabled: settings.enabled !== false,
      discountType: settings.discountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Math.max(1, Math.min(100, Number(settings.discountValue) || 5)),
      minOrderAmount: Math.max(0, Number(settings.minOrderAmount) || 0),
      maxDiscountAmount: settings.maxDiscountAmount ? Math.max(1, Number(settings.maxDiscountAmount)) : null,
      expiresInDays: settings.expiresInDays ? Math.max(1, Number(settings.expiresInDays)) : null,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Subscribes a user to the newsletter with persistent Firestore storage & idempotent welcome promo code generation.
 * Prevents duplicates; if email already subscribed, returns existing code without generating duplicate records.
 */
export async function subscribeToNewsletter(email: string): Promise<{
  success: boolean;
  isExisting: boolean;
  promoCode: string;
  error?: string;
}> {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!normalizedEmail || !emailRegex.test(normalizedEmail)) {
    return {
      success: false,
      isExisting: false,
      promoCode: '',
      error: 'Please enter a valid email address.'
    };
  }

  // Deterministic identifier preventing duplicate records
  const subscriberId = `sub_${normalizedEmail.replace(/[^a-z0-9]/g, '_')}`;

  try {
    const result = await runTransaction(db, async (transaction) => {
      const subRef = doc(db, 'newsletterSubscribers', subscriberId);
      const subSnap = await transaction.get(subRef);

      // Idempotency: Return existing welcome code if already subscribed
      if (subSnap.exists()) {
        const existingData = subSnap.data();
        return {
          success: true,
          isExisting: true,
          promoCode: existingData.welcomePromoCode || '',
          error: undefined
        };
      }

      // Fetch active one-time promo settings
      let discountType: 'percentage' | 'fixed' = 'percentage';
      let discountValue = 5;
      let minOrderAmount = 0;
      let maxDiscountAmount: number | null = null;
      let expiresInDays: number | null = null;

      try {
        const settingsRef = doc(db, 'settings', 'one_time_promo_settings');
        const settingsSnap = await transaction.get(settingsRef);
        if (settingsSnap.exists()) {
          const s = settingsSnap.data();
          if (s.enabled !== false) {
            discountType = s.discountType === 'fixed' ? 'fixed' : 'percentage';
            discountValue = Number(s.discountValue) > 0 ? Number(s.discountValue) : 5;
            minOrderAmount = Number(s.minOrderAmount) >= 0 ? Number(s.minOrderAmount) : 0;
            maxDiscountAmount = typeof s.maxDiscountAmount === 'number' && s.maxDiscountAmount > 0 ? s.maxDiscountAmount : null;
            expiresInDays = typeof s.expiresInDays === 'number' && s.expiresInDays > 0 ? s.expiresInDays : null;
          }
        }
      } catch {
        // Fall back to defaults
      }

      // Generate unique code with collision checking
      let generatedCode = '';
      let codeExists = true;
      let attempts = 0;

      while (codeExists && attempts < 5) {
        generatedCode = generateSecurePnxmCode(4);
        const codeRef = doc(db, 'oneTimePromoCodes', generatedCode);
        const codeSnap = await transaction.get(codeRef);
        if (!codeSnap.exists()) {
          codeExists = false;
        }
        attempts++;
      }

      if (codeExists || !generatedCode) {
        generatedCode = `PNXM${Date.now().toString(36).slice(-4).toUpperCase()}`;
      }

      let expiresAt: string | null = null;
      if (expiresInDays && expiresInDays > 0) {
        const expDate = new Date();
        expDate.setDate(expDate.getDate() + expiresInDays);
        expiresAt = expDate.toISOString().split('T')[0];
      }

      const displayDiscount = discountType === 'percentage'
        ? `${discountValue}% OFF`
        : `Rs ${discountValue} OFF`;

      const codeDocRef = doc(db, 'oneTimePromoCodes', generatedCode);
      transaction.set(codeDocRef, {
        id: generatedCode,
        code: generatedCode,
        subscriberId: subscriberId,
        customerEmail: normalizedEmail,
        discountType,
        discountValue,
        discount: displayDiscount,
        minOrderAmount,
        maxDiscountAmount,
        description: 'Welcome 5% off first order',
        status: 'unused',
        createdAt: serverTimestamp(),
        expiresAt,
        redeemedAt: null,
        redeemedOrderId: null,
        disabledAt: null,
        createdBy: 'newsletter_welcome',
        updatedAt: serverTimestamp()
      });

      transaction.set(subRef, {
        id: subscriberId,
        email: normalizedEmail,
        subscribedAt: serverTimestamp(),
        status: 'active',
        welcomePromoCode: generatedCode,
        welcomePromoCodeStatus: 'unused',
        emailConsent: true,
        consentSource: 'website_footer_newsletter',
        consentTimestamp: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      return {
        success: true,
        isExisting: false,
        promoCode: generatedCode
      };
    });

    return result;
  } catch (error: any) {
    console.error('Newsletter subscribe error:', error);
    return {
      success: false,
      isExisting: false,
      promoCode: '',
      error: error?.message || 'Unable to complete subscription. Please try again.'
    };
  }
}

/**
 * Real-time subscription to Newsletter Subscribers (Admin only)
 */
export function subscribeNewsletterSubscribers(
  callback: (subscribers: NewsletterSubscriber[]) => void
): () => void {
  const path = 'newsletterSubscribers';
  try {
    const refCol = collection(db, path);
    const q = query(refCol);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: NewsletterSubscriber[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            email: d.email || '',
            subscribedAt: d.subscribedAt,
            status: (d.status === 'unsubscribed' ? 'unsubscribed' : 'active') as 'active' | 'unsubscribed',
            welcomePromoCode: d.welcomePromoCode || '',
            welcomePromoCodeStatus: d.welcomePromoCodeStatus || 'unused',
            welcomePromoCodeRedeemedAt: d.welcomePromoCodeRedeemedAt,
            welcomePromoCodeRedeemedOrderId: d.welcomePromoCodeRedeemedOrderId || null,
            emailConsent: d.emailConsent !== false,
            consentSource: d.consentSource || 'website_footer_newsletter',
            consentTimestamp: d.consentTimestamp,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt
          });
        });

        // Sort newest first
        list.sort((a, b) => {
          const tA = a.subscribedAt?.seconds ? a.subscribedAt.seconds * 1000 : (a.subscribedAt ? new Date(a.subscribedAt).getTime() : 0);
          const tB = b.subscribedAt?.seconds ? b.subscribedAt.seconds * 1000 : (b.subscribedAt ? new Date(b.subscribedAt).getTime() : 0);
          return tB - tA;
        });

        callback(list);
      },
      (error) => {
        console.warn('Newsletter subscribers listener notice:', error?.message || error);
        callback([]);
      }
    );

    return unsubscribe;
  } catch (err) {
    console.warn('Newsletter subscribers attach notice:', err);
    return () => {};
  }
}

/**
 * Updates a subscriber's active/unsubscribed status
 */
export async function updateSubscriberStatus(
  subscriberId: string,
  status: 'active' | 'unsubscribed'
): Promise<void> {
  const path = `newsletterSubscribers/${subscriberId}`;
  try {
    const docRef = doc(db, 'newsletterSubscribers', subscriberId);
    await updateDoc(docRef, {
      status,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Real-time subscription to One-Time Promo Codes (Admin only)
 */
export function subscribeOneTimePromoCodes(
  callback: (codes: OneTimePromoCode[]) => void
): () => void {
  const path = 'oneTimePromoCodes';
  try {
    const refCol = collection(db, path);
    const q = query(refCol);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: OneTimePromoCode[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            code: d.code || docSnap.id,
            subscriberId: d.subscriberId,
            customerEmail: d.customerEmail || '',
            discountType: d.discountType === 'fixed' ? 'fixed' : 'percentage',
            discountValue: Number(d.discountValue) || 5,
            discount: d.discount || (d.discountType === 'fixed' ? `Rs ${d.discountValue} OFF` : `${d.discountValue}% OFF`),
            minOrderAmount: Number(d.minOrderAmount) || 0,
            maxDiscountAmount: typeof d.maxDiscountAmount === 'number' ? d.maxDiscountAmount : null,
            description: d.description || '',
            status: d.status || 'unused',
            createdAt: d.createdAt,
            expiresAt: d.expiresAt || null,
            redeemedAt: d.redeemedAt,
            redeemedOrderId: d.redeemedOrderId || null,
            disabledAt: d.disabledAt,
            createdBy: d.createdBy || 'newsletter_welcome',
            updatedAt: d.updatedAt
          });
        });

        // Sort newest first
        list.sort((a, b) => {
          const tA = a.createdAt?.seconds ? a.createdAt.seconds * 1000 : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
          const tB = b.createdAt?.seconds ? b.createdAt.seconds * 1000 : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          return tB - tA;
        });

        callback(list);
      },
      (error) => {
        console.warn('One-time promo codes listener notice:', error?.message || error);
        callback([]);
      }
    );

    return unsubscribe;
  } catch (err) {
    console.warn('One-time promo codes attach notice:', err);
    return () => {};
  }
}

/**
 * Disables a one-time promo code
 */
export async function disableOneTimePromoCode(code: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const path = `oneTimePromoCodes/${cleanCode}`;
  try {
    const codeRef = doc(db, 'oneTimePromoCodes', cleanCode);
    const snap = await getDoc(codeRef);
    if (!snap.exists()) throw new Error(`Code ${cleanCode} does not exist.`);

    const data = snap.data();
    await updateDoc(codeRef, {
      status: 'disabled',
      disabledAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    if (data.subscriberId) {
      const subRef = doc(db, 'newsletterSubscribers', data.subscriberId);
      await updateDoc(subRef, {
        welcomePromoCodeStatus: 'disabled',
        updatedAt: serverTimestamp()
      }).catch((e) => console.debug('Sub sync disable notice:', e));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Marks a one-time promo code as redeemed with associated order ID
 */
export async function markOneTimePromoCodeRedeemed(code: string, orderId: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  try {
    const codeRef = doc(db, 'oneTimePromoCodes', cleanCode);
    const snap = await getDoc(codeRef);
    if (!snap.exists()) return;

    const data = snap.data();
    await updateDoc(codeRef, {
      status: 'redeemed',
      redeemedOrderId: orderId,
      redeemedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    if (data.subscriberId) {
      const subRef = doc(db, 'newsletterSubscribers', data.subscriberId);
      await updateDoc(subRef, {
        welcomePromoCodeStatus: 'redeemed',
        welcomePromoCodeRedeemedOrderId: orderId,
        welcomePromoCodeRedeemedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }).catch((e) => console.debug('Sub sync redeem notice:', e));
    }
  } catch (err) {
    console.warn('markOneTimePromoCodeRedeemed notice:', err);
  }
}

/**
 * Allows an admin to manually issue a custom one-time code
 */
export async function createManualOneTimePromoCode(params: {
  customerEmail: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  expiresInDays?: number | null;
}): Promise<OneTimePromoCode> {
  const normalizedEmail = (params.customerEmail || '').trim().toLowerCase();
  const code = generateSecurePnxmCode(4);
  const path = `oneTimePromoCodes/${code}`;

  let expiresAt: string | null = null;
  if (params.expiresInDays && params.expiresInDays > 0) {
    const d = new Date();
    d.setDate(d.getDate() + params.expiresInDays);
    expiresAt = d.toISOString().split('T')[0];
  }

  const displayDiscount = params.discountType === 'percentage'
    ? `${params.discountValue}% OFF`
    : `Rs ${params.discountValue} OFF`;

  const newCode: OneTimePromoCode = {
    id: code,
    code,
    customerEmail: normalizedEmail,
    discountType: params.discountType,
    discountValue: params.discountValue,
    discount: displayDiscount,
    minOrderAmount: params.minOrderAmount || 0,
    maxDiscountAmount: params.maxDiscountAmount || null,
    description: `Admin generated for ${normalizedEmail || 'customer'}`,
    status: 'unused',
    createdAt: new Date().toISOString(),
    expiresAt,
    redeemedAt: null,
    redeemedOrderId: null,
    disabledAt: null,
    createdBy: 'admin'
  };

  try {
    const docRef = doc(db, 'oneTimePromoCodes', code);
    await setDoc(docRef, {
      ...newCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

// ==========================================
// SOCIALS & CONTACT SETTINGS
// ==========================================

export const DEFAULT_CONTACT_SETTINGS: ContactSettings = {
  phone: '+977 9706374074',
  whatsappNumber: '+977 9706374074',
  email: 'panchuknows999@gmail.com',
  address: 'Kathmandu, Nepal'
};

export const DEFAULT_SOCIAL_ACTIVE: SocialActiveSettings = {
  instagram: true,
  facebook: true,
  tiktok: true,
  youtube: true,
  whatsapp: true
};

export const DEFAULT_SOCIAL_LINKS: SocialLinksSettings = {
  instagram: 'https://www.instagram.com/panchu_official3?igsh=NmVqMDJtYnl4cDIz',
  facebook: 'https://www.facebook.com/panchu.official',
  tiktok: 'https://www.tiktok.com/@panchu.vs?_r=1&_t=ZS-98na7CYayiv',
  youtube: 'https://www.youtube.com/@panchu',
  whatsapp: '+977 9706374074'
};

export const DEFAULT_SOCIALS_AND_CONTACT_SETTINGS: SocialsAndContactSettings = {
  contact: DEFAULT_CONTACT_SETTINGS,
  socials: DEFAULT_SOCIAL_LINKS,
  socialsActive: DEFAULT_SOCIAL_ACTIVE,
  whatsappOrderRedirect: true
};

const CANONICAL_SOCIALS_CONTACT_KEY = 'panchu_canonical_socials_contact';

/**
 * Cleans phone/whatsapp number to pure international digits suitable for wa.me URL
 */
export function cleanWhatsAppDigits(input?: string | null): string {
  if (!input) return '9779706374074';
  const digits = input.replace(/\D/g, '');
  if (!digits) return '9779706374074';
  // If Nepal 10-digit mobile starting with 98 or 97, add 977
  if (digits.length === 10 && (digits.startsWith('98') || digits.startsWith('97') || digits.startsWith('96'))) {
    return `977${digits}`;
  }
  return digits;
}

/**
 * Returns canonical Socials & Contact settings synchronously from cache
 */
export function getCanonicalSocialsAndContactSync(): SocialsAndContactSettings {
  if (typeof window === 'undefined') return DEFAULT_SOCIALS_AND_CONTACT_SETTINGS;
  try {
    const raw = localStorage.getItem(CANONICAL_SOCIALS_CONTACT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          contact: {
            phone: typeof parsed.contact?.phone === 'string' && parsed.contact.phone ? parsed.contact.phone : DEFAULT_CONTACT_SETTINGS.phone,
            whatsappNumber: typeof parsed.contact?.whatsappNumber === 'string' && parsed.contact.whatsappNumber ? parsed.contact.whatsappNumber : DEFAULT_CONTACT_SETTINGS.whatsappNumber,
            email: typeof parsed.contact?.email === 'string' && parsed.contact.email ? parsed.contact.email : DEFAULT_CONTACT_SETTINGS.email,
            address: typeof parsed.contact?.address === 'string' && parsed.contact.address ? parsed.contact.address : DEFAULT_CONTACT_SETTINGS.address
          },
          socials: {
            instagram: typeof parsed.socials?.instagram === 'string' ? parsed.socials.instagram : DEFAULT_SOCIAL_LINKS.instagram,
            facebook: typeof parsed.socials?.facebook === 'string' ? parsed.socials.facebook : DEFAULT_SOCIAL_LINKS.facebook,
            tiktok: typeof parsed.socials?.tiktok === 'string' ? parsed.socials.tiktok : DEFAULT_SOCIAL_LINKS.tiktok,
            youtube: typeof parsed.socials?.youtube === 'string' ? parsed.socials.youtube : DEFAULT_SOCIAL_LINKS.youtube,
            whatsapp: typeof parsed.socials?.whatsapp === 'string' ? parsed.socials.whatsapp : DEFAULT_SOCIAL_LINKS.whatsapp
          },
          socialsActive: {
            instagram: parsed.socialsActive?.instagram !== false,
            facebook: parsed.socialsActive?.facebook !== false,
            tiktok: parsed.socialsActive?.tiktok !== false,
            youtube: parsed.socialsActive?.youtube !== false,
            whatsapp: parsed.socialsActive?.whatsapp !== false
          },
          whatsappOrderRedirect: parsed.whatsappOrderRedirect !== false
        };
      }
    }
  } catch (e) {
    console.debug('Error reading canonical socials and contact cache:', e);
  }
  return DEFAULT_SOCIALS_AND_CONTACT_SETTINGS;
}

/**
 * Stores canonical Socials & Contact settings to cache
 */
export function setCanonicalSocialsAndContactSync(settings: SocialsAndContactSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_SOCIALS_CONTACT_KEY, JSON.stringify(settings));
  } catch (e) {
    console.debug('Error writing canonical socials and contact cache:', e);
  }
}

/**
 * Direct async fetch from Firestore for Socials & Contact settings
 */
export async function getSocialsAndContactSettingsFromFirestore(): Promise<SocialsAndContactSettings> {
  const path = 'settings/socials_contact';
  try {
    const docRef = doc(db, 'settings', 'socials_contact');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      const settings: SocialsAndContactSettings = {
        contact: {
          phone: typeof data?.contact?.phone === 'string' ? data.contact.phone : (data?.phone || DEFAULT_CONTACT_SETTINGS.phone),
          whatsappNumber: typeof data?.contact?.whatsappNumber === 'string' ? data.contact.whatsappNumber : (data?.whatsappNumber || DEFAULT_CONTACT_SETTINGS.whatsappNumber),
          email: typeof data?.contact?.email === 'string' ? data.contact.email : (data?.email || DEFAULT_CONTACT_SETTINGS.email),
          address: typeof data?.contact?.address === 'string' ? data.contact.address : (data?.address || DEFAULT_CONTACT_SETTINGS.address)
        },
        socials: {
          instagram: typeof data?.socials?.instagram === 'string' ? data.socials.instagram : (data?.instagram || DEFAULT_SOCIAL_LINKS.instagram),
          facebook: typeof data?.socials?.facebook === 'string' ? data.socials.facebook : (data?.facebook || DEFAULT_SOCIAL_LINKS.facebook),
          tiktok: typeof data?.socials?.tiktok === 'string' ? data.socials.tiktok : (data?.tiktok || DEFAULT_SOCIAL_LINKS.tiktok),
          youtube: typeof data?.socials?.youtube === 'string' ? data.socials.youtube : (data?.youtube || DEFAULT_SOCIAL_LINKS.youtube),
          whatsapp: typeof data?.socials?.whatsapp === 'string' ? data.socials.whatsapp : (data?.whatsapp || DEFAULT_SOCIAL_LINKS.whatsapp)
        },
        socialsActive: {
          instagram: data?.socialsActive?.instagram !== false,
          facebook: data?.socialsActive?.facebook !== false,
          tiktok: data?.socialsActive?.tiktok !== false,
          youtube: data?.socialsActive?.youtube !== false,
          whatsapp: data?.socialsActive?.whatsapp !== false
        },
        whatsappOrderRedirect: data?.whatsappOrderRedirect !== false
      };
      setCanonicalSocialsAndContactSync(settings);
      return settings;
    } else {
      await setDoc(docRef, {
        contact: DEFAULT_CONTACT_SETTINGS,
        socials: DEFAULT_SOCIAL_LINKS,
        socialsActive: DEFAULT_SOCIAL_ACTIVE,
        whatsappOrderRedirect: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      setCanonicalSocialsAndContactSync(DEFAULT_SOCIALS_AND_CONTACT_SETTINGS);
      return DEFAULT_SOCIALS_AND_CONTACT_SETTINGS;
    }
  } catch (error) {
    console.error('Error fetching socials_contact from Firestore:', error);
    return getCanonicalSocialsAndContactSync();
  }
}

/**
 * Real-time subscription to Socials & Contact Settings in Firestore doc `settings/socials_contact`
 */
export function subscribeSocialsAndContactSettings(
  callback: (settings: SocialsAndContactSettings) => void
): () => void {
  const path = 'settings/socials_contact';
  try {
    const docRef = doc(db, 'settings', 'socials_contact');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const cleanSettings: SocialsAndContactSettings = {
            contact: {
              phone: typeof data?.contact?.phone === 'string' ? data.contact.phone : (data?.phone || DEFAULT_CONTACT_SETTINGS.phone),
              whatsappNumber: typeof data?.contact?.whatsappNumber === 'string' ? data.contact.whatsappNumber : (data?.whatsappNumber || DEFAULT_CONTACT_SETTINGS.whatsappNumber),
              email: typeof data?.contact?.email === 'string' ? data.contact.email : (data?.email || DEFAULT_CONTACT_SETTINGS.email),
              address: typeof data?.contact?.address === 'string' ? data.contact.address : (data?.address || DEFAULT_CONTACT_SETTINGS.address)
            },
            socials: {
              instagram: typeof data?.socials?.instagram === 'string' ? data.socials.instagram : (data?.instagram || DEFAULT_SOCIAL_LINKS.instagram),
              facebook: typeof data?.socials?.facebook === 'string' ? data.socials.facebook : (data?.facebook || DEFAULT_SOCIAL_LINKS.facebook),
              tiktok: typeof data?.socials?.tiktok === 'string' ? data.socials.tiktok : (data?.tiktok || DEFAULT_SOCIAL_LINKS.tiktok),
              youtube: typeof data?.socials?.youtube === 'string' ? data.socials.youtube : (data?.youtube || DEFAULT_SOCIAL_LINKS.youtube),
              whatsapp: typeof data?.socials?.whatsapp === 'string' ? data.socials.whatsapp : (data?.whatsapp || DEFAULT_SOCIAL_LINKS.whatsapp)
            },
            socialsActive: {
              instagram: data?.socialsActive?.instagram !== false,
              facebook: data?.socialsActive?.facebook !== false,
              tiktok: data?.socialsActive?.tiktok !== false,
              youtube: data?.socialsActive?.youtube !== false,
              whatsapp: data?.socialsActive?.whatsapp !== false
            },
            whatsappOrderRedirect: data?.whatsappOrderRedirect !== false
          };
          setCanonicalSocialsAndContactSync(cleanSettings);
          callback(cleanSettings);
        } else {
          setDoc(docRef, {
            contact: DEFAULT_CONTACT_SETTINGS,
            socials: DEFAULT_SOCIAL_LINKS,
            socialsActive: DEFAULT_SOCIAL_ACTIVE,
            whatsappOrderRedirect: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }).catch(err => console.warn('Could not auto-seed settings/socials_contact:', err));
          const canonical = getCanonicalSocialsAndContactSync();
          callback(canonical);
        }
      },
      (error) => {
        console.warn('Firestore socials_contact listener notice:', error?.message || error);
        callback(getCanonicalSocialsAndContactSync());
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach socials_contact listener:', err);
    callback(getCanonicalSocialsAndContactSync());
    return () => {};
  }
}

/**
 * Updates Socials & Contact Settings in Firestore and canonical cache
 */
export async function updateSocialsAndContactSettings(
  patch: Partial<SocialsAndContactSettings>
): Promise<void> {
  const path = 'settings/socials_contact';
  try {
    const docRef = doc(db, 'settings', 'socials_contact');
    const updateObj: Record<string, any> = {
      updatedAt: serverTimestamp()
    };

    if (patch.contact) {
      if (patch.contact.phone !== undefined) updateObj['contact.phone'] = patch.contact.phone;
      if (patch.contact.whatsappNumber !== undefined) updateObj['contact.whatsappNumber'] = patch.contact.whatsappNumber;
      if (patch.contact.email !== undefined) updateObj['contact.email'] = patch.contact.email;
      if (patch.contact.address !== undefined) updateObj['contact.address'] = patch.contact.address;
    }

    if (patch.socials) {
      if (patch.socials.instagram !== undefined) updateObj['socials.instagram'] = patch.socials.instagram;
      if (patch.socials.facebook !== undefined) updateObj['socials.facebook'] = patch.socials.facebook;
      if (patch.socials.tiktok !== undefined) updateObj['socials.tiktok'] = patch.socials.tiktok;
      if (patch.socials.youtube !== undefined) updateObj['socials.youtube'] = patch.socials.youtube;
      if (patch.socials.whatsapp !== undefined) updateObj['socials.whatsapp'] = patch.socials.whatsapp;
    }

    if (patch.socialsActive) {
      if (patch.socialsActive.instagram !== undefined) updateObj['socialsActive.instagram'] = patch.socialsActive.instagram;
      if (patch.socialsActive.facebook !== undefined) updateObj['socialsActive.facebook'] = patch.socialsActive.facebook;
      if (patch.socialsActive.tiktok !== undefined) updateObj['socialsActive.tiktok'] = patch.socialsActive.tiktok;
      if (patch.socialsActive.youtube !== undefined) updateObj['socialsActive.youtube'] = patch.socialsActive.youtube;
      if (patch.socialsActive.whatsapp !== undefined) updateObj['socialsActive.whatsapp'] = patch.socialsActive.whatsapp;
    }

    if (patch.whatsappOrderRedirect !== undefined) {
      updateObj['whatsappOrderRedirect'] = patch.whatsappOrderRedirect;
    }

    await setDoc(docRef, updateObj, { merge: true });
    await getSocialsAndContactSettingsFromFirestore();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Helper to update only contact details
 */
export async function saveContactDetailsToFirestore(
  contact: Partial<ContactSettings>
): Promise<void> {
  await updateSocialsAndContactSettings({ contact: contact as any });
}

/**
 * Helper to update a specific social link
 */
export async function saveSocialLinkToFirestore(
  platform: keyof SocialLinksSettings,
  url: string
): Promise<void> {
  const path = 'settings/socials_contact';
  try {
    const docRef = doc(db, 'settings', 'socials_contact');
    await setDoc(
      docRef,
      {
        [`socials.${platform}`]: url.trim(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    await getSocialsAndContactSettingsFromFirestore();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Helper to update a specific social platform active status (ON/OFF)
 */
export async function saveSocialActiveToFirestore(
  platform: keyof SocialActiveSettings,
  active: boolean
): Promise<void> {
  const path = 'settings/socials_contact';
  try {
    const docRef = doc(db, 'settings', 'socials_contact');
    await setDoc(
      docRef,
      {
        [`socialsActive.${platform}`]: active,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    await getSocialsAndContactSettingsFromFirestore();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Helper to toggle WhatsApp Order Redirect ON/OFF
 */
export async function setWhatsAppOrderRedirectToFirestore(
  enabled: boolean
): Promise<void> {
  await updateSocialsAndContactSettings({ whatsappOrderRedirect: enabled });
}

// ---------------------------------------------------------------------------
// Additional Options Settings (You Might Like Design Manager)
// Stored permanently in Firestore doc `settings/additional_options`
// ---------------------------------------------------------------------------

const CANONICAL_ADDITIONAL_OPTIONS_KEY = 'panchu_canonical_additional_options_v2';

export const VALID_YOU_MIGHT_LIKE_DESIGN_IDS: readonly YouMightLikeDesignId[] = [
  'design-1-hanger',
  'design-2-3d-flip',
  'design-3-simple-slider'
];

export const DEFAULT_DESIGN_CUSTOMIZATIONS: PerDesignSettingsMap = {
  'design-1-hanger': {
    enableShadow: false,
    shadowIntensity: 0,
    enableFloatingAnimation: false,
    animationSpeed: 50,
    floatingIntensity: 7,
    cardGap: 28,
    rackSway: true,
    rotationAngle: 42,
    sideScale: 79,
    cardWidth: 214
  },
  'design-2-3d-flip': {
    enableShadow: true,
    shadowIntensity: 55,
    enableFloatingAnimation: false,
    animationSpeed: 50,
    floatingIntensity: 7,
    cardGap: 24,
    rackSway: false,
    rotationAngle: 42,
    sideScale: 79,
    cardWidth: 236
  },
  'design-3-simple-slider': {
    enableShadow: false,
    shadowIntensity: 0,
    enableFloatingAnimation: false,
    animationSpeed: 50,
    floatingIntensity: 7,
    cardGap: 20,
    rackSway: false,
    rotationAngle: 42,
    sideScale: 79,
    cardWidth: 244
  }
};

export const DEFAULT_ADDITIONAL_OPTIONS_SETTINGS: AdditionalOptionsSettings = {
  youMightLikeDesign: 'design-1-hanger',
  perDesign: {
    'design-1-hanger': { ...DEFAULT_DESIGN_CUSTOMIZATIONS['design-1-hanger'] },
    'design-2-3d-flip': { ...DEFAULT_DESIGN_CUSTOMIZATIONS['design-2-3d-flip'] },
    'design-3-simple-slider': { ...DEFAULT_DESIGN_CUSTOMIZATIONS['design-3-simple-slider'] }
  },
  enableShadow: true,
  shadowIntensity: 50,
  enableFloatingAnimation: false,
  animationSpeed: 50
};

export function normalizeYouMightLikeDesignId(raw: unknown): YouMightLikeDesignId {
  if (typeof raw === 'string' && (VALID_YOU_MIGHT_LIKE_DESIGN_IDS as readonly string[]).includes(raw)) {
    return raw as YouMightLikeDesignId;
  }
  return 'design-1-hanger';
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw === 'number' && !Number.isNaN(raw)) {
    return Math.max(min, Math.min(max, Math.round(raw)));
  }
  return fallback;
}

function normalizeDesignCustomization(
  designId: YouMightLikeDesignId,
  raw: any,
  legacyFallback?: {
    enableShadow?: unknown;
    shadowIntensity?: unknown;
    enableFloatingAnimation?: unknown;
    animationSpeed?: unknown;
  }
): DesignCustomizationSettings {
  const defaults = DEFAULT_DESIGN_CUSTOMIZATIONS[designId];
  return {
    enableShadow:
      typeof raw?.enableShadow === 'boolean'
        ? raw.enableShadow
        : typeof legacyFallback?.enableShadow === 'boolean'
          ? legacyFallback.enableShadow
          : defaults.enableShadow,
    shadowIntensity: clampNumber(
      raw?.shadowIntensity ?? legacyFallback?.shadowIntensity,
      0,
      100,
      defaults.shadowIntensity
    ),
    enableFloatingAnimation:
      typeof raw?.enableFloatingAnimation === 'boolean'
        ? raw.enableFloatingAnimation
        : typeof legacyFallback?.enableFloatingAnimation === 'boolean'
          ? legacyFallback.enableFloatingAnimation
          : defaults.enableFloatingAnimation,
    animationSpeed: clampNumber(
      raw?.animationSpeed ?? legacyFallback?.animationSpeed,
      0,
      100,
      defaults.animationSpeed
    ),
    floatingIntensity: clampNumber(raw?.floatingIntensity, 1, 20, defaults.floatingIntensity),
    cardGap: clampNumber(raw?.cardGap, 8, 48, defaults.cardGap),
    rackSway: typeof raw?.rackSway === 'boolean' ? raw.rackSway : defaults.rackSway,
    rotationAngle: clampNumber(raw?.rotationAngle, 10, 55, defaults.rotationAngle),
    sideScale: clampNumber(raw?.sideScale, 55, 95, defaults.sideScale),
    cardWidth: clampNumber(raw?.cardWidth, 140, 320, defaults.cardWidth)
  };
}

/**
 * Converts Animation Speed (0 = slowest .. 50 = balanced 1x .. 100 = fastest)
 * into a CSS duration multiplier applied to `--panchu-float-speed-scale`.
 */
export function getFloatingSpeedScale(animationSpeed: number): number {
  const clamped = clampNumber(animationSpeed, 0, 100, 50);
  if (clamped <= 50) {
    return Number((2.0 - (clamped / 50) * 1.0).toFixed(3));
  }
  return Number((1.0 - ((clamped - 50) / 50) * 0.65).toFixed(3));
}

export function applyGlobalFloatingCssVars(
  animationSpeed: number,
  floatingIntensity = 7
): void {
  if (typeof document === 'undefined') return;
  const scale = getFloatingSpeedScale(animationSpeed);
  const amp = clampNumber(floatingIntensity, 1, 20, 7);
  document.documentElement.style.setProperty('--panchu-float-speed-scale', String(scale));
  document.documentElement.style.setProperty('--panchu-float-amplitude', `${amp}px`);
}

function normalizeAdditionalOptions(raw: any): AdditionalOptionsSettings {
  const activeDesignId = normalizeYouMightLikeDesignId(raw?.youMightLikeDesign);
  const rawPerDesign = raw?.perDesign && typeof raw.perDesign === 'object' ? raw.perDesign : {};

  // Migrate legacy top-level flags cleanly only for the active design if perDesign lacks an entry
  const perDesign: PerDesignSettingsMap = {
    'design-1-hanger': normalizeDesignCustomization(
      'design-1-hanger',
      rawPerDesign['design-1-hanger'],
      !rawPerDesign['design-1-hanger'] && activeDesignId === 'design-1-hanger' ? raw : undefined
    ),
    'design-2-3d-flip': normalizeDesignCustomization(
      'design-2-3d-flip',
      rawPerDesign['design-2-3d-flip'],
      !rawPerDesign['design-2-3d-flip'] && activeDesignId === 'design-2-3d-flip' ? raw : undefined
    ),
    'design-3-simple-slider': normalizeDesignCustomization(
      'design-3-simple-slider',
      rawPerDesign['design-3-simple-slider'],
      !rawPerDesign['design-3-simple-slider'] && activeDesignId === 'design-3-simple-slider'
        ? raw
        : undefined
    )
  };

  const activeConfig = perDesign[activeDesignId];

  return {
    youMightLikeDesign: activeDesignId,
    perDesign,
    enableShadow: activeConfig.enableShadow,
    shadowIntensity: activeConfig.shadowIntensity,
    enableFloatingAnimation: activeConfig.enableFloatingAnimation,
    animationSpeed: activeConfig.animationSpeed,
    updatedAt: raw?.updatedAt,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined
  };
}

export function getCanonicalAdditionalOptionsSync(): AdditionalOptionsSettings {
  if (typeof window === 'undefined') return DEFAULT_ADDITIONAL_OPTIONS_SETTINGS;
  try {
    const saved = localStorage.getItem(CANONICAL_ADDITIONAL_OPTIONS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const normalized = normalizeAdditionalOptions(parsed);
        const activeCfg = normalized.perDesign[normalized.youMightLikeDesign];
        applyGlobalFloatingCssVars(activeCfg.animationSpeed, activeCfg.floatingIntensity);
        return normalized;
      }
    }
  } catch (e) {
    console.debug('Error reading canonical additional options cache:', e);
  }
  return DEFAULT_ADDITIONAL_OPTIONS_SETTINGS;
}

export function setCanonicalAdditionalOptionsSync(settings: AdditionalOptionsSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = normalizeAdditionalOptions(settings);
    const activeCfg = normalized.perDesign[normalized.youMightLikeDesign];
    applyGlobalFloatingCssVars(activeCfg.animationSpeed, activeCfg.floatingIntensity);
    localStorage.setItem(
      CANONICAL_ADDITIONAL_OPTIONS_KEY,
      JSON.stringify({
        youMightLikeDesign: normalized.youMightLikeDesign,
        perDesign: normalized.perDesign,
        enableShadow: activeCfg.enableShadow,
        shadowIntensity: activeCfg.shadowIntensity,
        enableFloatingAnimation: activeCfg.enableFloatingAnimation,
        animationSpeed: activeCfg.animationSpeed,
        updatedBy: normalized.updatedBy
      })
    );
  } catch (e) {
    console.debug('Error writing canonical additional options cache:', e);
  }
}

export async function getAdditionalOptionsFromFirestore(): Promise<AdditionalOptionsSettings> {
  const path = 'settings/additional_options';
  try {
    const docRef = doc(db, 'settings', 'additional_options');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const normalized = normalizeAdditionalOptions(docSnap.data());
      setCanonicalAdditionalOptionsSync(normalized);
      return normalized;
    }
    return DEFAULT_ADDITIONAL_OPTIONS_SETTINGS;
  } catch (error) {
    console.warn('Error fetching additional_options from Firestore:', path, error);
    return getCanonicalAdditionalOptionsSync();
  }
}

export function subscribeAdditionalOptionsSettings(
  callback: (settings: AdditionalOptionsSettings) => void
): () => void {
  const path = 'settings/additional_options';
  try {
    const docRef = doc(db, 'settings', 'additional_options');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const cleanSettings = normalizeAdditionalOptions(docSnap.data());
          setCanonicalAdditionalOptionsSync(cleanSettings);
          callback(cleanSettings);
        } else {
          if (auth.currentUser) {
            setDoc(docRef, {
              youMightLikeDesign: 'design-1-hanger',
              perDesign: DEFAULT_ADDITIONAL_OPTIONS_SETTINGS.perDesign,
              enableShadow: true,
              shadowIntensity: 50,
              enableFloatingAnimation: false,
              animationSpeed: 50,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            }).catch((err) => console.debug('Could not seed settings/additional_options:', err));
          }
          callback(getCanonicalAdditionalOptionsSync());
        }
      },
      (error) => {
        console.warn('Firestore additional_options listener notice:', path, error?.message || error);
        callback(getCanonicalAdditionalOptionsSync());
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach additional_options listener:', err);
    callback(getCanonicalAdditionalOptionsSync());
    return () => {};
  }
}

export async function saveYouMightLikeDesignToFirestore(
  designId: YouMightLikeDesignId,
  updatedBy?: string
): Promise<AdditionalOptionsSettings> {
  const path = 'settings/additional_options';
  const safeDesignId = normalizeYouMightLikeDesignId(designId);
  const current = getCanonicalAdditionalOptionsSync();
  const activeCfg = current.perDesign[safeDesignId];
  try {
    const docRef = doc(db, 'settings', 'additional_options');
    const payload: Record<string, any> = {
      youMightLikeDesign: safeDesignId,
      enableShadow: activeCfg.enableShadow,
      shadowIntensity: activeCfg.shadowIntensity,
      enableFloatingAnimation: activeCfg.enableFloatingAnimation,
      animationSpeed: activeCfg.animationSpeed,
      updatedAt: serverTimestamp()
    };
    if (updatedBy || auth.currentUser?.email) {
      payload.updatedBy = (updatedBy || auth.currentUser?.email || '').slice(0, 150);
    }

    await setDoc(docRef, payload, { merge: true });

    const saved: AdditionalOptionsSettings = {
      ...current,
      youMightLikeDesign: safeDesignId,
      enableShadow: activeCfg.enableShadow,
      shadowIntensity: activeCfg.shadowIntensity,
      enableFloatingAnimation: activeCfg.enableFloatingAnimation,
      animationSpeed: activeCfg.animationSpeed,
      updatedBy: payload.updatedBy
    };
    setCanonicalAdditionalOptionsSync(saved);
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

export async function saveDesignCustomizationToFirestore(
  designId: YouMightLikeDesignId,
  partial: Partial<DesignCustomizationSettings>,
  updatedBy?: string
): Promise<AdditionalOptionsSettings> {
  const path = 'settings/additional_options';
  const safeDesignId = normalizeYouMightLikeDesignId(designId);
  const current = getCanonicalAdditionalOptionsSync();
  const mergedForDesign = normalizeDesignCustomization(safeDesignId, {
    ...current.perDesign[safeDesignId],
    ...partial
  });

  const nextPerDesign: PerDesignSettingsMap = {
    ...current.perDesign,
    [safeDesignId]: mergedForDesign
  };

  try {
    const docRef = doc(db, 'settings', 'additional_options');
    const isActive = current.youMightLikeDesign === safeDesignId;
    const payload: Record<string, any> = {
      perDesign: {
        [safeDesignId]: mergedForDesign
      },
      updatedAt: serverTimestamp()
    };

    if (isActive) {
      payload.enableShadow = mergedForDesign.enableShadow;
      payload.shadowIntensity = mergedForDesign.shadowIntensity;
      payload.enableFloatingAnimation = mergedForDesign.enableFloatingAnimation;
      payload.animationSpeed = mergedForDesign.animationSpeed;
    }

    if (updatedBy || auth.currentUser?.email) {
      payload.updatedBy = (updatedBy || auth.currentUser?.email || '').slice(0, 150);
    }

    await setDoc(docRef, payload, { merge: true });

    const activeCfg = nextPerDesign[current.youMightLikeDesign];
    const saved: AdditionalOptionsSettings = {
      youMightLikeDesign: current.youMightLikeDesign,
      perDesign: nextPerDesign,
      enableShadow: activeCfg.enableShadow,
      shadowIntensity: activeCfg.shadowIntensity,
      enableFloatingAnimation: activeCfg.enableFloatingAnimation,
      animationSpeed: activeCfg.animationSpeed,
      updatedBy: payload.updatedBy
    };
    setCanonicalAdditionalOptionsSync(saved);
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

export async function resetDesignCustomizationInFirestore(
  designId: YouMightLikeDesignId,
  updatedBy?: string
): Promise<AdditionalOptionsSettings> {
  const safeDesignId = normalizeYouMightLikeDesignId(designId);
  return saveDesignCustomizationToFirestore(
    safeDesignId,
    { ...DEFAULT_DESIGN_CUSTOMIZATIONS[safeDesignId] },
    updatedBy
  );
}

export async function resetDesignFloatingInFirestore(
  designId: YouMightLikeDesignId,
  updatedBy?: string
): Promise<AdditionalOptionsSettings> {
  const safeDesignId = normalizeYouMightLikeDesignId(designId);
  const defaults = DEFAULT_DESIGN_CUSTOMIZATIONS[safeDesignId];
  return saveDesignCustomizationToFirestore(
    safeDesignId,
    {
      enableFloatingAnimation: defaults.enableFloatingAnimation,
      animationSpeed: defaults.animationSpeed,
      floatingIntensity: defaults.floatingIntensity
    },
    updatedBy
  );
}

export async function resetDesignShadowInFirestore(
  updatedBy?: string
): Promise<AdditionalOptionsSettings> {
  const defaults = DEFAULT_DESIGN_CUSTOMIZATIONS['design-2-3d-flip'];
  return saveDesignCustomizationToFirestore(
    'design-2-3d-flip',
    {
      enableShadow: defaults.enableShadow,
      shadowIntensity: defaults.shadowIntensity
    },
    updatedBy
  );
}

export interface ProductImageRatioSettings {
  width: number;
  height: number;
  ratioName: string;
}

const DEFAULT_PRODUCT_IMAGE_RATIO: ProductImageRatioSettings = {
  width: 1000,
  height: 1000,
  ratioName: '1:1 (Square)'
};

let cachedProductImageRatioSync: ProductImageRatioSettings = { ...DEFAULT_PRODUCT_IMAGE_RATIO };

export function getCanonicalProductImageRatioSync(): ProductImageRatioSettings {
  return cachedProductImageRatioSync;
}

export function setCanonicalProductImageRatioSync(settings: ProductImageRatioSettings): void {
  cachedProductImageRatioSync = settings;
}

export function subscribeProductImageRatio(
  callback: (settings: ProductImageRatioSettings) => void
): () => void {
  const path = 'settings/product_image_ratio';
  try {
    const docRef = doc(db, 'settings', 'product_image_ratio');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const settings: ProductImageRatioSettings = {
            width: typeof data.width === 'number' ? data.width : 1000,
            height: typeof data.height === 'number' ? data.height : 1000,
            ratioName: data.ratioName || (data.width === data.height ? '1:1 (Square)' : `${data.width}:${data.height}`)
          };
          setCanonicalProductImageRatioSync(settings);
          callback(settings);
        } else {
          callback(DEFAULT_PRODUCT_IMAGE_RATIO);
        }
      },
      (error) => {
        console.warn('Firestore product image ratio listener notice:', error);
        callback(getCanonicalProductImageRatioSync());
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach product image ratio listener:', err);
    callback(getCanonicalProductImageRatioSync());
    return () => {};
  }
}

export async function updateProductImageRatio(
  settings: { width: number; height: number; ratioName?: string }
): Promise<void> {
  const path = 'settings/product_image_ratio';
  try {
    const docRef = doc(db, 'settings', 'product_image_ratio');
    const w = Number(settings.width) || 1000;
    const h = Number(settings.height) || 1000;
    const ratioName = settings.ratioName || (w === h ? '1:1 (Square)' : `${w}:${h}`);
    const updated: ProductImageRatioSettings = {
      width: w,
      height: h,
      ratioName
    };
    setCanonicalProductImageRatioSync(updated);
    await setDoc(docRef, {
      ...updated,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedInitialProductImageRatioIfEmpty(): Promise<void> {
  try {
    const docRef = doc(db, 'settings', 'product_image_ratio');
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        ...DEFAULT_PRODUCT_IMAGE_RATIO,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
  } catch (e) {
    console.warn('Seed product image ratio notice:', e);
  }
}

// ============================================================================
// HOMEPAGE LAYOUT SETTINGS (Order & Visibility ONLY — Separate from Products)
// ============================================================================

const CANONICAL_HOMEPAGE_LAYOUT_KEY = 'panchu_canonical_homepage_layout';

export class HomepageLayoutConflictError extends Error {
  public readonly serverVersion: number;
  public readonly serverLayout: HomepageLayoutSettings;

  constructor(message: string, serverVersion: number, serverLayout: HomepageLayoutSettings) {
    super(message);
    this.name = 'HomepageLayoutConflictError';
    this.serverVersion = serverVersion;
    this.serverLayout = serverLayout;
  }
}

let inMemoryHomepageLayout: HomepageLayoutSettings | null = null;

/**
 * Reads the last confirmed Homepage Layout synchronously from memory or localStorage.
 * Always sanitizes to prevent corrupt/stale caches from breaking section order or dropping sections.
 */
export function getCanonicalHomepageLayoutSync(): HomepageLayoutSettings {
  if (inMemoryHomepageLayout) {
    return inMemoryHomepageLayout;
  }
  if (typeof window === 'undefined') {
    return cloneDefaultHomepageLayout();
  }
  try {
    const raw = localStorage.getItem(CANONICAL_HOMEPAGE_LAYOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const sanitized = sanitizeHomepageLayout(parsed);
      inMemoryHomepageLayout = sanitized;
      return sanitized;
    }
  } catch (err) {
    console.debug('Error reading canonical homepage layout cache:', err);
  }
  return cloneDefaultHomepageLayout();
}

export function setCanonicalHomepageLayoutSync(layout: HomepageLayoutSettings): void {
  const sanitized = sanitizeHomepageLayout(layout);
  inMemoryHomepageLayout = sanitized;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CANONICAL_HOMEPAGE_LAYOUT_KEY, JSON.stringify(sanitized));
  } catch (err) {
    console.debug('Error writing canonical homepage layout cache:', err);
  }
}

/**
 * Realtime subscription to settings/homepage_layout.
 * Preserves the last valid layout on network errors or missing/malformed documents.
 * Ignores out-of-order stale local cache snapshots with an older version number.
 */
export function subscribeHomepageLayout(
  callback: (layout: HomepageLayoutSettings) => void
): () => void {
  try {
    const docRef = doc(db, 'settings', 'homepage_layout');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const incoming = sanitizeHomepageLayout(docSnap.data());
          const current = inMemoryHomepageLayout;
          // Guard against stale cached snapshots overwriting newer server state
          if (
            current &&
            docSnap.metadata.fromCache &&
            incoming.version < current.version
          ) {
            callback(current);
            return;
          }
          setCanonicalHomepageLayoutSync(incoming);
          callback(incoming);
          return;
        }
        // Document not yet created: fall back safely to canonical default order
        const fallback = inMemoryHomepageLayout || cloneDefaultHomepageLayout();
        callback(fallback);
      },
      (error) => {
        console.warn('Firestore homepage layout listener notice:', error?.message || error);
        callback(getCanonicalHomepageLayoutSync());
      }
    );
    return unsubscribe;
  } catch (error) {
    console.warn('Firestore homepage layout listener setup error:', error);
    callback(getCanonicalHomepageLayoutSync());
    return () => {};
  }
}

/**
 * Validates and saves the complete homepage section order & visibility inside a Firestore transaction.
 * Enforces optimistic concurrency using `expectedVersion` so simultaneous admin edits cannot silently overwrite each other.
 * NEVER touches product documents or settings/homepage_sections assignments.
 * Updates local cache ONLY AFTER Firestore confirms commit.
 */
export async function saveHomepageLayoutToFirestore(
  sections: HomepageLayoutSectionItem[],
  expectedVersion: number | null,
  updatedBy?: string
): Promise<HomepageLayoutSettings> {
  const path = 'settings/homepage_layout';
  const validation = validateHomepageLayoutSections(sections);
  if (!validation.valid) {
    throw new Error(`Invalid homepage layout: ${validation.errors.join(' ')}`);
  }

  const cleanSections = validation.normalized.map((item) => ({
    id: item.id,
    visible: item.visible
  }));

  const editorEmail = (updatedBy || auth.currentUser?.email || '').trim().slice(0, 150);

  try {
    const docRef = doc(db, 'settings', 'homepage_layout');

    const committedLayout = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(docRef);

      let nextVersion = 1;
      if (snap.exists()) {
        const existingData = snap.data();
        const existingSafe = sanitizeHomepageLayout(existingData);
        const rawExistingVersion = Number(existingData?.version);
        const hasValidVersion = Number.isInteger(rawExistingVersion) && rawExistingVersion >= 1;
        const currentVersion = hasValidVersion ? rawExistingVersion : 0;

        if (
          expectedVersion !== null &&
          hasValidVersion &&
          rawExistingVersion !== expectedVersion
        ) {
          throw new HomepageLayoutConflictError(
            `Layout was modified by another admin (version ${rawExistingVersion} vs your draft version ${expectedVersion}). Reload the latest layout before saving.`,
            rawExistingVersion,
            existingSafe
          );
        }

        nextVersion = currentVersion + 1;
      }

      const payload: Record<string, any> = {
        version: nextVersion,
        sections: cleanSections,
        updatedAt: serverTimestamp()
      };
      if (editorEmail) {
        payload.updatedBy = editorEmail;
      }

      transaction.set(docRef, payload);

      return {
        version: nextVersion,
        sections: cleanSections,
        ...(editorEmail ? { updatedBy: editorEmail } : {})
      } as HomepageLayoutSettings;
    });

    // Only update cache after transaction commits successfully!
    setCanonicalHomepageLayoutSync(committedLayout);
    return committedLayout;
  } catch (error) {
    if (error instanceof HomepageLayoutConflictError) {
      throw error;
    }
    // Preserve previous valid layout in cache/memory on any failure
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Seeds settings/homepage_layout with the default storefront order ONLY if missing
 * and ONLY when an authenticated user triggers initialization (never overwrites existing order).
 */
export async function seedInitialHomepageLayoutIfEmpty(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const docRef = doc(db, 'settings', 'homepage_layout');
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        version: DEFAULT_HOMEPAGE_LAYOUT.version,
        sections: DEFAULT_HOMEPAGE_LAYOUT.sections.map((s) => ({ id: s.id, visible: s.visible })),
        updatedAt: serverTimestamp(),
        ...(auth.currentUser.email ? { updatedBy: auth.currentUser.email.slice(0, 150) } : {})
      });
      setCanonicalHomepageLayoutSync(cloneDefaultHomepageLayout());
    }
  } catch (error) {
    console.debug('Homepage layout seed check note:', error);
  }
}



