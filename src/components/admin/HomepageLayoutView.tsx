import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  Eye,
  EyeOff,
  Check,
  RefreshCw,
  RotateCcw,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Layers,
  ShieldCheck
} from 'lucide-react';
import {
  Product,
  HomepageSectionPlacement,
  HomepageLayoutSectionItem,
  HomepageLayoutSettings,
  HomepageSectionId
} from '../../types';
import {
  getCanonicalHomepageLayoutSync,
  subscribeHomepageLayout,
  saveHomepageLayoutToFirestore,
  seedInitialHomepageLayoutIfEmpty,
  getHomepageSectionsSync,
  subscribeHomepageSections,
  HomepageLayoutConflictError
} from '../../services/firebaseService';
import {
  HOMEPAGE_SECTION_META,
  DEFAULT_HOMEPAGE_LAYOUT,
  moveLayoutSection,
  toggleLayoutSectionVisibility,
  areLayoutSectionsEqual,
  validateHomepageLayoutSections,
  resolveOrderedHomepageSections
} from '../../utils/homepageLayout';
import { getProductsForStorefrontSection } from '../../utils/storefrontCatalog';

interface HomepageLayoutViewProps {
  products: Product[];
  adminEmail?: string;
  onOpenProductPlacement?: () => void;
}

export const HomepageLayoutView: React.FC<HomepageLayoutViewProps> = ({
  products = [],
  adminEmail,
  onOpenProductPlacement
}) => {
  // Confirmed server layout (never mutated locally before Firestore confirms)
  const [savedLayout, setSavedLayout] = useState<HomepageLayoutSettings>(() =>
    getCanonicalHomepageLayoutSync()
  );
  // Editable draft order & visibility
  const [draftSections, setDraftSections] = useState<HomepageLayoutSectionItem[]>(() =>
    getCanonicalHomepageLayoutSync().sections.map((s) => ({ ...s }))
  );
  // Existing read-only product assignment data (settings/homepage_sections)
  const [assignmentSections, setAssignmentSections] = useState<HomepageSectionPlacement[]>(() =>
    getHomepageSectionsSync()
  );

  // Version tracking for optimistic concurrency control
  const [loadedVersion, setLoadedVersion] = useState<number | null>(() => {
    const initial = getCanonicalHomepageLayoutSync();
    return initial.version >= 1 ? initial.version : null;
  });
  const [remoteNewerLayout, setRemoteNewerLayout] = useState<HomepageLayoutSettings | null>(null);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [showLeaveWarning, setShowLeaveWarning] = useState<boolean>(false);

  // Pointer-based drag state (works smoothly on BOTH desktop mouse & mobile touch)
  const [draggingId, setDraggingId] = useState<HomepageSectionId | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragActiveIdRef = useRef<HomepageSectionId | null>(null);

  const hasUnsavedChanges = useMemo(
    () => !areLayoutSectionsEqual(draftSections, savedLayout.sections),
    [draftSections, savedLayout.sections]
  );

  const hasUnsavedChangesRef = useRef<boolean>(hasUnsavedChanges);
  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  // Ensure initial layout doc exists in Firestore (idempotent, admin-only, never overwrites)
  useEffect(() => {
    seedInitialHomepageLayoutIfEmpty().catch(() => {});
  }, []);

  // Subscribe to realtime layout configuration (settings/homepage_layout)
  useEffect(() => {
    const unsub = subscribeHomepageLayout((liveLayout) => {
      if (!liveLayout || !Array.isArray(liveLayout.sections)) return;

      if (hasUnsavedChangesRef.current) {
        // Never silently overwrite an admin's unsaved draft when another admin saves
        setSavedLayout((prev) => {
          if (liveLayout.version > prev.version || !areLayoutSectionsEqual(liveLayout.sections, prev.sections)) {
            setRemoteNewerLayout(liveLayout);
          }
          return prev;
        });
        return;
      }

      setSavedLayout(liveLayout);
      setDraftSections(liveLayout.sections.map((s) => ({ ...s })));
      setLoadedVersion(liveLayout.version);
      setRemoteNewerLayout(null);
    });
    return () => unsub();
  }, []);

  // Subscribe to existing product assignments READ-ONLY to display accurate counts & thumbnails
  useEffect(() => {
    const unsub = subscribeHomepageSections((liveAssignments) => {
      if (liveAssignments && liveAssignments.length > 0) {
        setAssignmentSections(liveAssignments);
      }
    });
    return () => unsub();
  }, []);

  // Browser close/refresh safeguard when there are unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedChangesRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Read-only union of Male + Female visible products for each section using the EXISTING assignment engine
  const sectionProductsMap = useMemo(() => {
    const map = new Map<HomepageSectionId, Product[]>();
    const resolvedAll = resolveOrderedHomepageSections(
      { version: 1, sections: draftSections },
      assignmentSections
    );

    resolvedAll.forEach((entry) => {
      const maleItems = getProductsForStorefrontSection(
        entry.placement,
        products,
        'male',
        assignmentSections
      );
      const femaleItems = getProductsForStorefrontSection(
        entry.placement,
        products,
        'female',
        assignmentSections
      );

      const seen = new Set<string>();
      const combined: Product[] = [];
      [...maleItems, ...femaleItems].forEach((p) => {
        if (p?.id && !seen.has(p.id)) {
          seen.add(p.id);
          combined.push(p);
        }
      });

      map.set(entry.id, combined);
    });

    return map;
  }, [draftSections, assignmentSections, products]);

  // Pointer drag-and-drop handlers (mouse + touch)
  const handlePointerMove = useCallback((e: PointerEvent) => {
    const activeId = dragActiveIdRef.current;
    if (!activeId) return;

    const pointerY = e.clientY;
    setDraftSections((prev) => {
      const currentIdx = prev.findIndex((item) => item.id === activeId);
      if (currentIdx === -1) return prev;

      let targetIdx = currentIdx;
      for (let i = 0; i < prev.length; i++) {
        const el = rowRefs.current[prev[i].id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (i < currentIdx && pointerY < midY) {
          targetIdx = i;
          break;
        }
        if (i > currentIdx && pointerY > midY) {
          targetIdx = i;
        }
      }

      if (targetIdx === currentIdx) return prev;
      return moveLayoutSection(prev, currentIdx, targetIdx);
    });
  }, []);

  const stopDragging = useCallback(() => {
    dragActiveIdRef.current = null;
    setDraggingId(null);
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', stopDragging);
    window.removeEventListener('pointercancel', stopDragging);
  }, [handlePointerMove]);

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('pointercancel', stopDragging);
    };
  }, [handlePointerMove, stopDragging]);

  const handleDragHandlePointerDown = (e: React.PointerEvent, sectionId: HomepageSectionId) => {
    // Only primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    dragActiveIdRef.current = sectionId;
    setDraggingId(sectionId);
    setSaveSuccessMsg('');
    setErrorMessage('');
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', stopDragging);
    window.addEventListener('pointercancel', stopDragging);
  };

  // Explicit button controls (accessible on both mobile & desktop)
  const handleMove = (index: number, targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= draftSections.length || targetIndex === index) return;
    setSaveSuccessMsg('');
    setErrorMessage('');
    setDraftSections((prev) => moveLayoutSection(prev, index, targetIndex));
  };

  const handleToggleVisibility = (sectionId: HomepageSectionId) => {
    setSaveSuccessMsg('');
    setErrorMessage('');
    setDraftSections((prev) => toggleLayoutSectionVisibility(prev, sectionId));
  };

  const handleDiscardChanges = () => {
    setDraftSections(savedLayout.sections.map((s) => ({ ...s })));
    setErrorMessage('');
    setSaveSuccessMsg('');
    setShowLeaveWarning(false);
  };

  const handleLoadLatestRemote = () => {
    if (!remoteNewerLayout) return;
    setSavedLayout(remoteNewerLayout);
    setDraftSections(remoteNewerLayout.sections.map((s) => ({ ...s })));
    setLoadedVersion(remoteNewerLayout.version);
    setRemoteNewerLayout(null);
    setErrorMessage('');
    setSaveSuccessMsg('Loaded the latest saved layout from Firestore.');
    setTimeout(() => setSaveSuccessMsg(''), 3500);
  };

  const handleResetToDefault = () => {
    setSaveSuccessMsg('');
    setErrorMessage('');
    setDraftSections(DEFAULT_HOMEPAGE_LAYOUT.sections.map((s) => ({ ...s })));
  };

  const handleSaveChanges = async () => {
    setErrorMessage('');
    setSaveSuccessMsg('');

    const validation = validateHomepageLayoutSections(draftSections);
    if (!validation.valid) {
      setErrorMessage(validation.errors.join(' '));
      return;
    }

    setIsSaving(true);
    try {
      const committed = await saveHomepageLayoutToFirestore(
        validation.normalized,
        loadedVersion,
        adminEmail
      );

      setSavedLayout(committed);
      setDraftSections(committed.sections.map((s) => ({ ...s })));
      setLoadedVersion(committed.version);
      setRemoteNewerLayout(null);
      setShowLeaveWarning(false);
      setSaveSuccessMsg('Homepage layout saved and live on the storefront!');
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } catch (err: any) {
      if (err instanceof HomepageLayoutConflictError) {
        setRemoteNewerLayout(err.serverLayout);
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
          err?.message ||
            'Failed to save homepage layout. The previous valid layout remains active.'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleNavigateToPlacement = () => {
    if (!onOpenProductPlacement) return;
    if (hasUnsavedChanges) {
      setShowLeaveWarning(true);
      return;
    }
    onOpenProductPlacement();
  };

  const visibleCount = draftSections.filter((s) => s.visible).length;

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-montserrat font-bold tracking-widest uppercase text-stone-400 mb-1">
            <span>Admin</span>
            <span>/</span>
            <span>Homepage</span>
            <span>/</span>
            <span className="text-[#ff4d4f]">Layout Order</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-montserrat font-bold uppercase tracking-tight text-stone-900">
            Homepage Layout Manager
          </h1>
          <p className="text-xs sm:text-sm text-stone-600 font-inter mt-1">
            Reorder or toggle visibility of homepage sections. Each section moves with all its assigned products untouched.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetToDefault}
            disabled={isSaving}
            className="px-3.5 py-2 text-xs font-montserrat font-bold uppercase tracking-wider text-stone-600 bg-stone-100 hover:bg-stone-200 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Restore default section order in draft"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Order</span>
          </button>

          <button
            type="button"
            onClick={handleSaveChanges}
            disabled={isSaving || !hasUnsavedChanges}
            className={`px-5 py-2 text-xs font-montserrat font-bold uppercase tracking-wider rounded-xl transition-all flex items-center gap-2 shadow-xs ${
              hasUnsavedChanges && !isSaving
                ? 'bg-black hover:bg-stone-800 text-white cursor-pointer'
                : 'bg-stone-200 text-stone-400 cursor-not-allowed'
            }`}
          >
            {isSaving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {/* Preserved Assignment Info Strip */}
      <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-stone-600 font-inter">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            Layout order &amp; visibility are stored separately from products. Existing product assignments are never modified.
          </span>
        </div>

        {onOpenProductPlacement && (
          <button
            type="button"
            onClick={handleNavigateToPlacement}
            className="self-start sm:self-auto text-xs font-montserrat font-bold uppercase tracking-wider text-[#ff4d4f] hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Manage Products</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Unsaved Navigation Guard */}
      {showLeaveWarning && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-medium">
              You have unsaved layout changes. Save them before switching to Product Placement?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowLeaveWarning(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold cursor-pointer hover:bg-amber-100"
            >
              Stay Here
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftSections(savedLayout.sections.map((s) => ({ ...s })));
                setShowLeaveWarning(false);
                onOpenProductPlacement?.();
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold cursor-pointer hover:bg-amber-800"
            >
              Discard &amp; Leave
            </button>
          </div>
        </div>
      )}

      {/* Remote Concurrent Edit Conflict Banner */}
      {remoteNewerLayout && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Layout updated elsewhere</p>
              <p className="text-red-700 mt-0.5">
                Another admin saved version {remoteNewerLayout.version}. Load the latest layout to prevent overwriting their changes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLoadLatestRemote}
            className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold whitespace-nowrap cursor-pointer"
          >
            Load Latest Layout
          </button>
        </div>
      )}

      {/* Unsaved Changes Banner */}
      {hasUnsavedChanges && !remoteNewerLayout && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span>Unsaved changes — click &ldquo;Save Changes&rdquo; to apply this order to the live storefront.</span>
          </div>
          <button
            type="button"
            onClick={handleDiscardChanges}
            disabled={isSaving}
            className="self-start sm:self-auto px-3 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
          >
            Discard
          </button>
        </div>
      )}

      {/* Save Success / Error Feedback */}
      {saveSuccessMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveSuccessMsg('')}
            className="text-emerald-600/70 hover:text-emerald-800 font-bold px-1 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-red-600/70 hover:text-red-800 font-bold px-1 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Draggable Section List */}
      <div className="space-y-3" role="list" aria-label="Homepage sections order">
        {draftSections.map((item, idx) => {
          const meta = HOMEPAGE_SECTION_META[item.id];
          const sectionProducts = sectionProductsMap.get(item.id) || [];
          const isFirst = idx === 0;
          const isLast = idx === draftSections.length - 1;
          const isDragging = draggingId === item.id;
          const visiblePosition = item.visible
            ? draftSections.slice(0, idx + 1).filter((s) => s.visible).length
            : null;

          return (
            <div
              key={`layout-item-${item.id}`}
              ref={(el) => {
                rowRefs.current[item.id] = el;
              }}
              role="listitem"
              className={`rounded-2xl border p-4 sm:p-5 transition-all select-none ${
                isDragging
                  ? 'bg-[#fffcfb] border-[#ff4d4f] ring-2 ring-[#ff4d4f]/20 shadow-lg relative z-10'
                  : item.visible
                    ? 'bg-white border-stone-200 hover:border-stone-300 shadow-2xs'
                    : 'bg-stone-50/80 border-dashed border-stone-300 opacity-80'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Left: Drag Handle + Position + Name + Product Preview */}
                <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                  {/* Drag Handle (works with both mouse and touch) */}
                  <button
                    type="button"
                    onPointerDown={(e) => handleDragHandlePointerDown(e, item.id)}
                    className="touch-none p-2 -ml-1 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                    aria-label={`Drag to reorder ${meta.label}`}
                    title="Drag to reorder"
                  >
                    <GripVertical className="w-5 h-5" />
                  </button>

                  {/* Position Number */}
                  <div
                    className={`w-8 h-8 rounded-full font-montserrat font-bold text-xs flex items-center justify-center shrink-0 ${
                      item.visible
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-200 text-stone-500'
                    }`}
                  >
                    {idx + 1}
                  </div>

                  {/* Section Info & Mini Thumbnails */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm sm:text-base font-montserrat font-bold uppercase tracking-tight text-stone-900">
                        {meta.label}
                      </h2>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-stone-100 text-stone-500 border border-stone-200">
                        {item.id}
                      </span>
                      {!item.visible && (
                        <span className="text-[10px] font-montserrat font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-stone-200 text-stone-600">
                          Hidden
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 font-inter">
                      <span className="font-medium text-stone-700">
                        {sectionProducts.length}{' '}
                        {sectionProducts.length === 1 ? 'product' : 'products'} assigned
                      </span>
                      <span className="text-stone-300">•</span>
                      <span>
                        {item.visible
                          ? `Storefront slot #${visiblePosition}`
                          : 'Products remain assigned while hidden'}
                      </span>
                    </div>

                    {/* Read-only thumbnail strip confirming all assigned products stay bound to this section */}
                    {sectionProducts.length > 0 && (
                      <div className="flex items-center gap-1.5 pt-1">
                        {sectionProducts.slice(0, 5).map((prod) => (
                          <div
                            key={`layout-preview-${item.id}-${prod.id}`}
                            className="w-8 h-8 rounded-md border border-stone-200 overflow-hidden bg-stone-100 shrink-0"
                            title={`${prod.name} — Rs ${prod.price.toLocaleString()}`}
                          >
                            {prod.image ? (
                              <img
                                src={prod.image}
                                alt={prod.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-stone-200" />
                            )}
                          </div>
                        ))}
                        {sectionProducts.length > 5 && (
                          <span className="text-[10px] font-mono font-semibold text-stone-500 pl-1">
                            +{sectionProducts.length - 5}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Visibility Toggle + Reorder Buttons (Mobile & Desktop) */}
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-stone-100">
                  {/* Visibility Toggle */}
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(item.id)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-montserrat font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer mr-1 ${
                      item.visible
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-stone-100 border-stone-300 text-stone-600 hover:bg-stone-200'
                    }`}
                    aria-pressed={item.visible}
                    aria-label={item.visible ? `Hide ${meta.label}` : `Show ${meta.label}`}
                  >
                    {item.visible ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visible</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Hidden</span>
                      </>
                    )}
                  </button>

                  {/* Move to First */}
                  <button
                    type="button"
                    onClick={() => handleMove(idx, 0)}
                    disabled={isFirst}
                    className={`p-2 rounded-xl border transition-colors ${
                      isFirst
                        ? 'border-stone-100 text-stone-300 bg-stone-50 cursor-not-allowed'
                        : 'border-stone-200 text-stone-600 bg-white hover:bg-stone-100 cursor-pointer'
                    }`}
                    title="Move to top (position 1)"
                    aria-label={`Move ${meta.label} to first position`}
                  >
                    <ChevronsUp className="w-4 h-4" />
                  </button>

                  {/* Move Up */}
                  <button
                    type="button"
                    onClick={() => handleMove(idx, idx - 1)}
                    disabled={isFirst}
                    className={`p-2 rounded-xl border transition-colors ${
                      isFirst
                        ? 'border-stone-100 text-stone-300 bg-stone-50 cursor-not-allowed'
                        : 'border-stone-200 text-stone-800 bg-white hover:bg-stone-100 cursor-pointer'
                    }`}
                    title="Move up"
                    aria-label={`Move ${meta.label} up`}
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>

                  {/* Move Down */}
                  <button
                    type="button"
                    onClick={() => handleMove(idx, idx + 1)}
                    disabled={isLast}
                    className={`p-2 rounded-xl border transition-colors ${
                      isLast
                        ? 'border-stone-100 text-stone-300 bg-stone-50 cursor-not-allowed'
                        : 'border-stone-200 text-stone-800 bg-white hover:bg-stone-100 cursor-pointer'
                    }`}
                    title="Move down"
                    aria-label={`Move ${meta.label} down`}
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>

                  {/* Move to Last */}
                  <button
                    type="button"
                    onClick={() => handleMove(idx, draftSections.length - 1)}
                    disabled={isLast}
                    className={`p-2 rounded-xl border transition-colors ${
                      isLast
                        ? 'border-stone-100 text-stone-300 bg-stone-50 cursor-not-allowed'
                        : 'border-stone-200 text-stone-600 bg-white hover:bg-stone-100 cursor-pointer'
                    }`}
                    title="Move to bottom (last position)"
                    aria-label={`Move ${meta.label} to last position`}
                  >
                    <ChevronsDown className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Resulting Storefront Sequence Summary */}
      <div className="p-5 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-montserrat font-bold uppercase tracking-wider text-stone-700">
            Resulting Storefront Section Order
          </h3>
          <span className="text-xs text-stone-500 font-inter">
            {visibleCount} of {draftSections.length} visible
          </span>
        </div>

        <ol className="space-y-1.5">
          {draftSections
            .filter((s) => s.visible)
            .map((s, idx) => (
              <li
                key={`summary-${s.id}`}
                className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white border border-stone-200 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-stone-400">
                    {idx + 1}.
                  </span>
                  <span className="font-montserrat font-bold uppercase text-stone-900">
                    {HOMEPAGE_SECTION_META[s.id].label}
                  </span>
                </div>
                <span className="text-stone-500 font-inter">
                  {(sectionProductsMap.get(s.id) || []).length} products
                </span>
              </li>
            ))}
          {visibleCount === 0 && (
            <li className="px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
              All sections are currently hidden. Visitors will only see the Hero and featured product block until at least one section is enabled.
            </li>
          )}
        </ol>
      </div>
    </div>
  );
};
