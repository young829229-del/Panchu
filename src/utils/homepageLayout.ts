import {
  HomepageLayoutSectionItem,
  HomepageLayoutSettings,
  HomepageSectionId,
  HomepageSectionPlacement
} from '../types';

/**
 * Canonical storefront section IDs in Panchu's existing default visual order.
 * Matches existing settings/homepage_sections IDs so product assignments are 100% preserved.
 */
export const CANONICAL_HOMEPAGE_SECTION_ORDER: readonly HomepageSectionId[] = [
  'match-partner',
  'best-sellers',
  'summer',
  'winter'
] as const;

export const HOMEPAGE_SECTION_ID_SET: ReadonlySet<string> = new Set<string>(
  CANONICAL_HOMEPAGE_SECTION_ORDER
);

export interface HomepageSectionMeta {
  id: HomepageSectionId;
  label: string;
  description: string;
}

export const HOMEPAGE_SECTION_META: Record<HomepageSectionId, HomepageSectionMeta> = {
  'match-partner': {
    id: 'match-partner',
    label: 'Match With Your Partner',
    description: 'Curated couple & matching outfit sets.'
  },
  'best-sellers': {
    id: 'best-sellers',
    label: 'Best Sellers',
    description: 'Top-performing customer favorites across the store.'
  },
  summer: {
    id: 'summer',
    label: 'Summer Collection',
    description: 'Lightweight tees and warm-weather essentials.'
  },
  winter: {
    id: 'winter',
    label: 'Winter Collection',
    description: 'Heavyweight hoodies, fleece, and cold-weather drops.'
  }
};

export const DEFAULT_HOMEPAGE_LAYOUT: HomepageLayoutSettings = {
  version: 1,
  sections: CANONICAL_HOMEPAGE_SECTION_ORDER.map((id) => ({
    id,
    visible: true
  }))
};

/**
 * Normalizes canonical section IDs and known snake_case/display aliases to the canonical ID.
 */
export function normalizeHomepageSectionId(raw: unknown): HomepageSectionId | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (!norm) return null;

  switch (norm) {
    case 'match-partner':
    case 'partner_match':
    case 'partner-match':
    case 'match_partner':
    case 'match with your partner':
      return 'match-partner';
    case 'best-sellers':
    case 'best_sellers':
    case 'bestsellers':
    case 'best sellers':
      return 'best-sellers';
    case 'summer':
    case 'summer_collection':
    case 'summer-collection':
    case 'summer collection':
      return 'summer';
    case 'winter':
    case 'winter_collection':
    case 'winter-collection':
    case 'winter collection':
      return 'winter';
    default:
      return null;
  }
}

export interface HomepageLayoutValidationResult {
  valid: boolean;
  errors: string[];
  normalized: HomepageLayoutSectionItem[];
}

/**
 * Strictly validates a complete homepage layout section list prior to saving to Firestore.
 * Rejects missing sections, unknown IDs, duplicate IDs, or non-boolean visibility flags.
 */
export function validateHomepageLayoutSections(input: unknown): HomepageLayoutValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(input)) {
    return {
      valid: false,
      errors: ['Homepage layout sections must be an array.'],
      normalized: []
    };
  }

  const seen = new Set<HomepageSectionId>();
  const normalized: HomepageLayoutSectionItem[] = [];

  input.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`Section entry at position ${index + 1} is malformed.`);
      return;
    }

    const record = entry as Record<string, unknown>;
    const rawId = record.id;
    if (typeof rawId !== 'string' || !HOMEPAGE_SECTION_ID_SET.has(rawId.trim())) {
      errors.push(`Unknown or invalid section ID "${String(rawId)}" at position ${index + 1}.`);
      return;
    }

    const canonicalId = rawId.trim() as HomepageSectionId;
    if (seen.has(canonicalId)) {
      errors.push(`Duplicate section ID "${canonicalId}" detected at position ${index + 1}.`);
      return;
    }

    if (typeof record.visible !== 'boolean') {
      errors.push(`Visibility for "${canonicalId}" must be a boolean.`);
      return;
    }

    seen.add(canonicalId);
    normalized.push({
      id: canonicalId,
      visible: record.visible
    });
  });

  CANONICAL_HOMEPAGE_SECTION_ORDER.forEach((requiredId) => {
    if (!seen.has(requiredId)) {
      errors.push(`Required section "${HOMEPAGE_SECTION_META[requiredId].label}" (${requiredId}) is missing.`);
    }
  });

  if (normalized.length !== CANONICAL_HOMEPAGE_SECTION_ORDER.length && errors.length === 0) {
    errors.push(`Expected exactly ${CANONICAL_HOMEPAGE_SECTION_ORDER.length} sections, got ${normalized.length}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized
  };
}

/**
 * Safely normalizes any raw Firestore or cached layout object into a complete, valid configuration.
 * Preserves valid ordering & visibility flags and appends missing canonical sections safely as visible.
 * Never throws and never drops a canonical section.
 */
export function sanitizeHomepageLayout(raw: unknown): HomepageLayoutSettings {
  const fallback: HomepageLayoutSettings = {
    version: 1,
    sections: CANONICAL_HOMEPAGE_SECTION_ORDER.map((id) => ({ id, visible: true }))
  };

  if (!raw || typeof raw !== 'object') {
    return fallback;
  }

  const record = raw as Record<string, unknown>;
  const rawVersion = Number(record.version);
  const version = Number.isInteger(rawVersion) && rawVersion >= 1 ? rawVersion : 1;

  const rawSections = Array.isArray(record.sections) ? record.sections : [];
  const seen = new Set<HomepageSectionId>();
  const cleanSections: HomepageLayoutSectionItem[] = [];

  for (const item of rawSections) {
    if (!item || typeof item !== 'object') continue;
    const itemRec = item as Record<string, unknown>;
    const normalizedId = normalizeHomepageSectionId(itemRec.id);
    if (!normalizedId || seen.has(normalizedId)) continue;
    seen.add(normalizedId);
    cleanSections.push({
      id: normalizedId,
      visible: typeof itemRec.visible === 'boolean' ? itemRec.visible : true
    });
  }

  // Append any missing canonical sections in default order so none ever disappear
  for (const requiredId of CANONICAL_HOMEPAGE_SECTION_ORDER) {
    if (!seen.has(requiredId)) {
      cleanSections.push({ id: requiredId, visible: true });
    }
  }

  const result: HomepageLayoutSettings = {
    version,
    sections: cleanSections
  };

  if (record.updatedAt !== undefined) {
    result.updatedAt = record.updatedAt;
  }
  if (typeof record.updatedBy === 'string' && record.updatedBy.trim()) {
    result.updatedBy = record.updatedBy.trim();
  }

  return result;
}

/**
 * Pure immutable array reorder helper for drag-and-drop and Up/Down/Top/Bottom controls.
 */
export function moveLayoutSection(
  items: HomepageLayoutSectionItem[],
  fromIndex: number,
  toIndex: number
): HomepageLayoutSectionItem[] {
  if (
    !Array.isArray(items) ||
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items.slice();
  }

  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Pure immutable visibility toggle helper keyed by stable section ID.
 */
export function toggleLayoutSectionVisibility(
  items: HomepageLayoutSectionItem[],
  sectionId: HomepageSectionId
): HomepageLayoutSectionItem[] {
  return items.map((item) =>
    item.id === sectionId ? { ...item, visible: !item.visible } : item
  );
}

/**
 * Compares two layout section arrays for exact order and visibility equality.
 */
export function areLayoutSectionsEqual(
  a: HomepageLayoutSectionItem[],
  b: HomepageLayoutSectionItem[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].visible !== b[i].visible) {
      return false;
    }
  }
  return true;
}

export interface ResolvedHomepageSection {
  id: HomepageSectionId;
  visible: boolean;
  placement: HomepageSectionPlacement;
}

/**
 * Joins layout order/visibility (settings/homepage_layout) with existing product assignments
 * (settings/homepage_sections) strictly by stable section ID.
 * Never mutates product assignments or relies on array indexes for product ownership.
 */
export function resolveOrderedHomepageSections(
  layout: HomepageLayoutSettings,
  placementSections: HomepageSectionPlacement[]
): ResolvedHomepageSection[] {
  const safeLayout = sanitizeHomepageLayout(layout);
  const placementById = new Map<HomepageSectionId, HomepageSectionPlacement>();

  if (Array.isArray(placementSections)) {
    for (const sec of placementSections) {
      if (!sec || typeof sec.id !== 'string') continue;
      const canonicalId = normalizeHomepageSectionId(sec.id);
      if (canonicalId && !placementById.has(canonicalId)) {
        placementById.set(canonicalId, sec);
      }
    }
  }

  return safeLayout.sections.map((item) => {
    const existing = placementById.get(item.id);
    const meta = HOMEPAGE_SECTION_META[item.id];
    const placement: HomepageSectionPlacement = existing || {
      id: item.id,
      title: meta.label,
      productIds: []
    };

    return {
      id: item.id,
      visible: item.visible,
      placement
    };
  });
}

/**
 * Returns a fresh clone of the default layout configuration.
 */
export function cloneDefaultHomepageLayout(): HomepageLayoutSettings {
  return {
    version: DEFAULT_HOMEPAGE_LAYOUT.version,
    sections: DEFAULT_HOMEPAGE_LAYOUT.sections.map((s) => ({ ...s }))
  };
}
