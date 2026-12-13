import { HomepageSectionPlacement, Product } from '../types';

export type StorefrontGender = 'male' | 'female';

/**
 * Resolves a raw category name/slug into one of Panchu's canonical storefront section IDs.
 */
export function resolveStorefrontSectionId(rawCategory?: string | null): string | null {
  if (!rawCategory || typeof rawCategory !== 'string') return null;
  const norm = rawCategory.trim().toLowerCase().replace(/[\s_]+/g, ' ');
  if (!norm) return null;

  if (
    norm === 'best-sellers' ||
    norm === 'best sellers' ||
    norm === 'best selling' ||
    norm === 'best seller' ||
    norm === 'bestseller' ||
    norm === 'bestsellers'
  ) {
    return 'best-sellers';
  }

  if (norm === 'summer' || norm === 'summer collection') {
    return 'summer';
  }

  if (norm === 'winter' || norm === 'winter collection') {
    return 'winter';
  }

  if (
    norm === 'match-partner' ||
    norm === 'match with your partner' ||
    norm === 'partner match'
  ) {
    return 'match-partner';
  }

  return null;
}

/**
 * Matches a category string against existing storefront homepage sections
 * without inventing or duplicating categories.
 */
export function resolveSectionIdForCategory(
  rawCategory: string | undefined | null,
  sections: HomepageSectionPlacement[]
): string | null {
  if (!rawCategory || typeof rawCategory !== 'string') return null;
  const trimmed = rawCategory.trim().toLowerCase();
  if (!trimmed) return null;

  const directMatch = sections.find(
    (s) => s.id.toLowerCase() === trimmed || s.title.trim().toLowerCase() === trimmed
  );
  if (directMatch) return directMatch.id;

  const canonicalId = resolveStorefrontSectionId(rawCategory);
  if (!canonicalId) return null;

  const canonicalMatch = sections.find(
    (s) =>
      s.id.toLowerCase() === canonicalId ||
      resolveStorefrontSectionId(s.title) === canonicalId
  );
  return canonicalMatch ? canonicalMatch.id : canonicalId;
}

/**
 * Resolves the single existing storefront category title for a product when opened in Admin.
 * Returns empty string for unclassified legacy products (unless fallbackToFirst is true for new products).
 */
export function resolveProductCategoryTitle(
  product: Partial<Product>,
  sections: HomepageSectionPlacement[],
  fallbackToFirst: boolean = false
): string {
  const candidates: string[] = [];
  if (product.category) candidates.push(product.category);
  if (Array.isArray(product.categories)) {
    candidates.push(...product.categories);
  }

  for (const candidate of candidates) {
    const matchedSecId = resolveSectionIdForCategory(candidate, sections);
    if (matchedSecId) {
      const sec = sections.find((s) => s.id === matchedSecId);
      if (sec) return sec.title;
    }
  }

  const productIds = [product.id, product.productId].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  if (productIds.length > 0) {
    const placedSection = sections.find((s) =>
      s.productIds.some((pid) => productIds.includes(pid))
    );
    if (placedSection) return placedSection.title;
  }

  if (fallbackToFirst) {
    return sections[0]?.title || 'Best Sellers';
  }
  return String(product.category || '').trim();
}

/**
 * Normalizes raw product gender strings while keeping missing/unclassified values visible.
 */
export function normalizeProductGender(
  rawGender?: unknown
): 'male' | 'female' | 'unisex' | 'unclassified' {
  if (typeof rawGender !== 'string') return 'unclassified';
  const norm = rawGender.trim().toLowerCase();
  if (!norm) return 'unclassified';
  if (norm === 'male' || norm === 'men' || norm === "men's" || norm === 'mens' || norm === 'm') {
    return 'male';
  }
  if (
    norm === 'female' ||
    norm === 'women' ||
    norm === "women's" ||
    norm === 'womens' ||
    norm === 'girl' ||
    norm === 'f'
  ) {
    return 'female';
  }
  if (norm === 'unisex' || norm === 'both' || norm === 'all') {
    return 'unisex';
  }
  return 'unclassified';
}

/**
 * Storefront visibility rule:
 * - Male products appear ONLY in the Male storefront.
 * - Female products appear ONLY in the Female storefront.
 * - Unisex & unclassified/legacy products appear in BOTH Male and Female storefronts.
 * - Inactive products are hidden.
 */
export function isProductVisibleForGender(
  product: Product,
  storefrontGender: StorefrontGender
): boolean {
  if (!product || product.active === false) return false;
  const normalizedGender = normalizeProductGender(product.gender);
  if (normalizedGender === 'unisex' || normalizedGender === 'unclassified') return true;
  if (storefrontGender === 'male') return normalizedGender === 'male';
  if (storefrontGender === 'female') return normalizedGender === 'female';
  return false;
}

/**
 * Picks the primary collection section where unclassified active products stay visible until classified.
 */
export function getFallbackCollectionSectionId(
  allSections: HomepageSectionPlacement[]
): string | null {
  if (!Array.isArray(allSections) || allSections.length === 0) return null;
  const bestSellers = allSections.find((s) => s.id === 'best-sellers');
  if (bestSellers) return bestSellers.id;
  const firstCollection = allSections.find((s) => s.id !== 'match-partner');
  return firstCollection ? firstCollection.id : allSections[0].id;
}

/**
 * Checks whether a product maps to at least one existing storefront section via category, categories, or placement.
 */
export function doesProductMapToAnySection(
  product: Product,
  allSections: HomepageSectionPlacement[]
): boolean {
  const sectionIds = new Set(allSections.map((s) => s.id));
  const explicitCatSecId = resolveSectionIdForCategory(product.category, allSections);
  if (explicitCatSecId && sectionIds.has(explicitCatSecId)) return true;

  if (Array.isArray(product.categories)) {
    for (const cat of product.categories) {
      const secId = resolveSectionIdForCategory(cat, allSections);
      if (secId && sectionIds.has(secId)) return true;
    }
  }

  for (const sec of allSections) {
    if (
      sec.productIds.includes(product.id) ||
      (product.productId && sec.productIds.includes(product.productId))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Returns the deduplicated, gender-filtered products that belong to a given storefront section.
 * Ensures existing products lacking new category/gender fields remain visible until classified.
 */
export function getProductsForStorefrontSection(
  section: HomepageSectionPlacement,
  allProducts: Product[],
  storefrontGender: StorefrontGender,
  allSections: HomepageSectionPlacement[]
): Product[] {
  const activeProducts = allProducts.filter((p) => p.active !== false);
  const existingSectionIds = new Set(allSections.map((s) => s.id));

  const byId = new Map<string, Product>();
  activeProducts.forEach((p) => {
    if (p.id) byId.set(p.id, p);
    if (p.productId) byId.set(p.productId, p);
  });

  const allPlacedIds = new Set<string>();
  allSections.forEach((sec) => {
    sec.productIds.forEach((pid) => allPlacedIds.add(pid));
  });

  const seenIds = new Set<string>();
  const result: Product[] = [];

  // 1. Respect admin's configured order in section.productIds while enforcing gender & category
  for (const pid of section.productIds) {
    const product = byId.get(pid);
    if (!product || seenIds.has(product.id)) continue;
    if (!isProductVisibleForGender(product, storefrontGender)) continue;

    const explicitCategorySectionId = resolveSectionIdForCategory(product.category, allSections);
    if (
      explicitCategorySectionId &&
      existingSectionIds.has(explicitCategorySectionId) &&
      explicitCategorySectionId !== section.id
    ) {
      continue;
    }

    seenIds.add(product.id);
    result.push(product);
  }

  // 2. Include any active product whose selected category matches this section
  for (const product of activeProducts) {
    if (seenIds.has(product.id)) continue;
    if (!isProductVisibleForGender(product, storefrontGender)) continue;

    const explicitCategorySectionId = resolveSectionIdForCategory(product.category, allSections);
    if (explicitCategorySectionId && existingSectionIds.has(explicitCategorySectionId)) {
      if (explicitCategorySectionId === section.id) {
        seenIds.add(product.id);
        result.push(product);
      }
      continue;
    }

    // Check categories array if product.category is missing or legacy
    const isPlacedElsewhere =
      allPlacedIds.has(product.id) || (product.productId ? allPlacedIds.has(product.productId) : false);
    if (!isPlacedElsewhere && Array.isArray(product.categories)) {
      const matchesCategoriesArray = product.categories.some((cat) => {
        const mapped = resolveSectionIdForCategory(cat, allSections);
        return mapped === section.id && existingSectionIds.has(mapped);
      });
      if (matchesCategoriesArray) {
        seenIds.add(product.id);
        result.push(product);
      }
    }
  }

  // 3. Keep unclassified legacy products visible in the primary collection section until classified
  const fallbackSectionId = getFallbackCollectionSectionId(allSections);
  if (fallbackSectionId && section.id === fallbackSectionId) {
    for (const product of activeProducts) {
      if (seenIds.has(product.id)) continue;
      if (!isProductVisibleForGender(product, storefrontGender)) continue;
      if (!doesProductMapToAnySection(product, allSections)) {
        seenIds.add(product.id);
        result.push(product);
      }
    }
  }

  return result;
}

/**
 * Resolves the single featured hero ("Most Selling") product visible in the active storefront gender.
 */
export function getFeaturedHeroProduct(
  allProducts: Product[],
  storefrontGender: StorefrontGender
): Product | null {
  const visible = allProducts.filter((p) => isProductVisibleForGender(p, storefrontGender));
  if (visible.length === 0) return null;

  return (
    visible.find((p) => Boolean(p.mostSelling)) ||
    visible.find((p) => Boolean(p.bestSelling)) ||
    visible[0]
  );
}

/**
 * Formats display label cleanly from gender when needed.
 */
export function formatGenderTypeLabel(gender?: string): string {
  const g = normalizeProductGender(gender);
  if (g === 'female') return "Women's";
  if (g === 'male') return "Men's";
  return 'Unisex';
}
