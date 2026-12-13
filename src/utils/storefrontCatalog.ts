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
 */
export function resolveProductCategoryTitle(
  product: Partial<Product>,
  sections: HomepageSectionPlacement[]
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

  return sections[0]?.title || 'Best Sellers';
}

/**
 * Storefront visibility rule:
 * - Male products appear ONLY in the Male storefront.
 * - Female products appear ONLY in the Female storefront.
 * - Unisex products appear in BOTH Male and Female storefronts.
 * - Inactive products are hidden.
 */
export function isProductVisibleForGender(
  product: Product,
  storefrontGender: StorefrontGender
): boolean {
  if (!product || product.active === false) return false;
  const normalizedGender = String(product.gender || 'unisex').trim().toLowerCase();
  if (normalizedGender === 'unisex') return true;
  if (storefrontGender === 'male') return normalizedGender === 'male';
  if (storefrontGender === 'female') return normalizedGender === 'female';
  return false;
}

/**
 * Returns the deduplicated, gender-filtered products that belong to a given storefront section.
 */
export function getProductsForStorefrontSection(
  section: HomepageSectionPlacement,
  allProducts: Product[],
  storefrontGender: StorefrontGender,
  allSections: HomepageSectionPlacement[]
): Product[] {
  const activeProducts = allProducts.filter((p) => p.active !== false);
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
    if (explicitCategorySectionId && explicitCategorySectionId !== section.id) {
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
    if (explicitCategorySectionId) {
      if (explicitCategorySectionId === section.id) {
        seenIds.add(product.id);
        result.push(product);
      }
      continue;
    }

    // Legacy fallback if product has no section placement yet
    const isPlacedElsewhere =
      allPlacedIds.has(product.id) || (product.productId ? allPlacedIds.has(product.productId) : false);
    if (!isPlacedElsewhere && Array.isArray(product.categories)) {
      const matchesCategoriesArray = product.categories.some(
        (cat) => resolveSectionIdForCategory(cat, allSections) === section.id
      );
      if (matchesCategoriesArray) {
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
  const g = String(gender || 'unisex').trim().toLowerCase();
  if (g === 'female') return "Women's";
  if (g === 'male') return "Men's";
  return 'Unisex';
}
