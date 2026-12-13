import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Upload,
  Trash2,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Save,
  Plus,
  X,
  AlertCircle,
  Star,
  ArrowLeftRight,
  Store
} from 'lucide-react';
import { HomepageSectionPlacement, Product } from '../../types';
import {
  getCanonicalSizesSync,
  subscribeSizes,
  getHomepageSectionsSync,
  subscribeHomepageSections,
  getProductByIdFromFirestore,
  getCurrentMostSellingProductFromFirestore
} from '../../services/firebaseService';
import {
  optimizeProductImageForFirestore,
  OptimizedImageResult,
  FIRESTORE_SAFE_IMAGE_BUDGET_BYTES
} from '../../utils/imageOptimizer';
import {
  resolveProductCategoryTitle,
  formatGenderTypeLabel
} from '../../utils/storefrontCatalog';

interface PendingOptimizedImage {
  id: string;
  file: File;
  result: OptimizedImageResult;
}

interface GalleryDisplayItem {
  key: string;
  kind: 'existing' | 'pending';
  src: string;
  alt: string;
  isPrimary: boolean;
  existingIndex?: number;
  pendingId?: string;
  badgeText?: string;
}

interface ProductEditorViewProps {
  product: Partial<Product>;
  isNew: boolean;
  products?: Product[];
  onSave: (product: Partial<Product>, newImageFiles: File[]) => Promise<void>;
  onDelete?: (productId: string, name: string) => Promise<void>;
  onBack: () => void;
  isSaving: boolean;
  errorMessage?: string;
}

const GENDER_RULE_COPY: Record<'male' | 'female' | 'unisex', string> = {
  male: 'Displays only in the Male storefront, inside the selected category.',
  female: 'Displays only in the Female storefront, inside the selected category.',
  unisex: 'Displays in BOTH Male and Female storefronts, inside the selected category.'
};

export const ProductEditorView: React.FC<ProductEditorViewProps> = ({
  product: initialProduct,
  isNew,
  products = [],
  onSave,
  onDelete,
  onBack,
  isSaving,
  errorMessage: initialError
}) => {
  const [availableSizes, setAvailableSizes] = useState<string[]>(() => getCanonicalSizesSync());
  const [homepageSections, setHomepageSections] = useState<HomepageSectionPlacement[]>(() =>
    getHomepageSectionsSync()
  );

  const [newCustomSizeInput, setNewCustomSizeInput] = useState('');
  const [showAddSizeInput, setShowAddSizeInput] = useState(false);

  useEffect(() => {
    const unsubSize = subscribeSizes((szs) => {
      if (szs && szs.length > 0) setAvailableSizes(szs);
    });
    const unsubSections = subscribeHomepageSections((secs) => {
      if (secs && secs.length > 0) setHomepageSections(secs);
    });
    return () => {
      unsubSize();
      unsubSections();
    };
  }, []);

  // Deduplicated live storefront categories (never invent new ones or duplicate existing ones)
  const storefrontCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: HomepageSectionPlacement[] = [];
    for (const sec of homepageSections) {
      const title = String(sec.title || '').trim();
      const key = title.toLowerCase();
      if (!title || seen.has(key)) continue;
      seen.add(key);
      list.push(sec);
    }
    return list;
  }, [homepageSections]);

  const initialGender: 'male' | 'female' | 'unisex' =
    initialProduct.gender === 'male' || initialProduct.gender === 'female' || initialProduct.gender === 'unisex'
      ? initialProduct.gender
      : 'unisex';

  const initialCategoryTitle = useMemo(
    () => resolveProductCategoryTitle(initialProduct, homepageSections),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const initialSizesList =
    Array.isArray(initialProduct.sizes) && initialProduct.sizes.length > 0
      ? initialProduct.sizes
      : ['S', 'M', 'L', 'XL'];

  const initialStock: Record<string, number> = {};
  initialSizesList.forEach((s) => {
    initialStock[s] =
      initialProduct.stock && typeof initialProduct.stock[s] === 'number'
        ? initialProduct.stock[s]
        : 10;
  });

  const initialExistingImages = useMemo(() => {
    const list =
      Array.isArray(initialProduct.images) && initialProduct.images.length > 0
        ? initialProduct.images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        : initialProduct.image
          ? [initialProduct.image]
          : [];
    return Array.from(new Set(list));
  }, [initialProduct.image, initialProduct.images]);

  const [formData, setFormData] = useState<Partial<Product>>({
    name: initialProduct.name || '',
    price: initialProduct.price ?? 1500,
    MRP: initialProduct.MRP || initialProduct.originalPrice || 1800,
    originalPrice: initialProduct.originalPrice || initialProduct.MRP || 1800,
    description: initialProduct.description || '',
    category: initialCategoryTitle,
    categories: [initialCategoryTitle],
    gender: initialGender,
    mostSelling: Boolean(initialProduct.mostSelling),
    image: initialExistingImages[0] || '',
    images: initialExistingImages,
    sizes: initialSizesList,
    stock: initialProduct.stock || initialStock,
    active: initialProduct.active ?? true,
    inStock: initialProduct.inStock ?? true,
    id: initialProduct.id,
    productId: initialProduct.productId || initialProduct.id
  });

  const [pendingOptimizedImages, setPendingOptimizedImages] = useState<PendingOptimizedImage[]>([]);
  const [activePreviewKey, setActivePreviewKey] = useState<string>(
    initialExistingImages.length > 0 ? `existing-0` : ''
  );
  const [primaryKey, setPrimaryKey] = useState<string>(
    initialExistingImages.length > 0 ? `existing-0` : ''
  );
  const [uploadMode, setUploadMode] = useState<'add' | 'replace'>('add');

  const [isOptimizingImages, setIsOptimizingImages] = useState<boolean>(false);
  const [isLoadingFreshDoc, setIsLoadingFreshDoc] = useState<boolean>(false);
  const [error, setError] = useState<string>(initialError || '');
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  // Exclusive Most Selling lookup & confirmation dialog state
  const currentEditingId = String(formData.id || initialProduct.id || initialProduct.productId || '').trim();
  const [fetchedOtherMostSelling, setFetchedOtherMostSelling] = useState<Product | null>(null);
  const [showMostSellingDialog, setShowMostSellingDialog] = useState<boolean>(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasUserEditedRef = useRef<boolean>(false);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  // Identify any existing other product holding Most Selling from live props or Firestore query
  const otherMostSellingProduct = useMemo(() => {
    const fromProps = products.find(
      (p) => Boolean(p.mostSelling) && p.id !== currentEditingId && p.productId !== currentEditingId
    );
    if (fromProps) return fromProps;
    if (
      fetchedOtherMostSelling &&
      fetchedOtherMostSelling.id !== currentEditingId &&
      fetchedOtherMostSelling.productId !== currentEditingId
    ) {
      return fetchedOtherMostSelling;
    }
    return null;
  }, [products, currentEditingId, fetchedOtherMostSelling]);

  useEffect(() => {
    let cancelled = false;
    getCurrentMostSellingProductFromFirestore(currentEditingId || undefined)
      .then((found) => {
        if (!cancelled) {
          setFetchedOtherMostSelling(found);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentEditingId]);

  // Load authoritative product record directly from its existing Firestore document when editing
  useEffect(() => {
    const targetId = (initialProduct.id || initialProduct.productId || '').trim();
    if (isNew || !targetId) return;

    let cancelled = false;
    setIsLoadingFreshDoc(true);

    getProductByIdFromFirestore(targetId)
      .then((freshDoc) => {
        if (cancelled || !freshDoc) {
          if (!cancelled && !freshDoc) {
            setError(`Product record "${targetId}" could not be found in Firestore.`);
          }
          return;
        }
        if (hasUserEditedRef.current) return;

        const freshSections = getHomepageSectionsSync();
        const freshCategory = resolveProductCategoryTitle(freshDoc, freshSections);
        const freshImages = Array.from(
          new Set(
            (Array.isArray(freshDoc.images) && freshDoc.images.length > 0
              ? freshDoc.images
              : freshDoc.image
                ? [freshDoc.image]
                : []
            ).filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          )
        );
        const freshPrimaryIdx = freshDoc.image ? Math.max(0, freshImages.indexOf(freshDoc.image)) : 0;
        const freshPrimaryKey = freshImages.length > 0 ? `existing-${freshPrimaryIdx}` : '';

        setFormData({
          ...freshDoc,
          id: freshDoc.id,
          productId: freshDoc.id,
          category: freshCategory,
          categories: [freshCategory],
          gender:
            freshDoc.gender === 'male' || freshDoc.gender === 'female' || freshDoc.gender === 'unisex'
              ? freshDoc.gender
              : 'unisex',
          mostSelling: Boolean(freshDoc.mostSelling),
          images: freshImages,
          image: freshImages[freshPrimaryIdx] || freshImages[0] || ''
        });
        setPrimaryKey(freshPrimaryKey);
        setActivePreviewKey(freshPrimaryKey);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingFreshDoc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isNew, initialProduct.id, initialProduct.productId]);

  // Build unified gallery items list (existing + pending optimized)
  const galleryItems: GalleryDisplayItem[] = useMemo(() => {
    const existingList = (formData.images || []).map((src, idx) => {
      const key = `existing-${idx}`;
      return {
        key,
        kind: 'existing' as const,
        src,
        alt: `${formData.name || 'Product'} photo ${idx + 1}`,
        isPrimary: primaryKey ? primaryKey === key : idx === 0,
        existingIndex: idx
      };
    });

    const pendingList = pendingOptimizedImages.map((item, idx) => {
      const key = `pending-${item.id}`;
      return {
        key,
        kind: 'pending' as const,
        src: item.result.dataUrl,
        alt: item.file.name || `Uploaded photo ${idx + 1}`,
        isPrimary: primaryKey
          ? primaryKey === key
          : existingList.length === 0 && idx === 0,
        pendingId: item.id,
        badgeText: `${item.result.mimeType === 'image/webp' ? 'WEBP' : 'JPEG'} · ${Math.ceil(item.result.sizeBytes / 1024)}KB`
      };
    });

    const combined = [...existingList, ...pendingList];
    if (combined.length > 0 && !combined.some((g) => g.isPrimary)) {
      combined[0].isPrimary = true;
    }
    return combined;
  }, [formData.images, formData.name, pendingOptimizedImages, primaryKey]);

  const activePreviewItem = useMemo(() => {
    if (galleryItems.length === 0) return null;
    return galleryItems.find((g) => g.key === activePreviewKey) || galleryItems.find((g) => g.isPrimary) || galleryItems[0];
  }, [galleryItems, activePreviewKey]);

  const totalStock = Object.values(formData.stock || {}).reduce<number>(
    (acc, val) => acc + Number(val || 0),
    0
  );

  const discountPercent =
    formData.MRP && formData.price && formData.MRP > formData.price
      ? Math.round(((formData.MRP - formData.price) / formData.MRP) * 100)
      : 0;

  const existingImagesBytes = (formData.images || []).reduce(
    (sum, url) => sum + (typeof url === 'string' ? new TextEncoder().encode(url).length + 1 : 0),
    0
  );
  const pendingImagesBytes = pendingOptimizedImages.reduce(
    (sum, item) => sum + item.result.sizeBytes + 1,
    0
  );
  const totalImagesBytes = existingImagesBytes + pendingImagesBytes;

  const triggerFilePicker = (mode: 'add' | 'replace') => {
    setUploadMode(mode);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;

    const files: File[] = Array.from(e.target.files);
    e.target.value = '';

    const validFiles: File[] = [];
    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const hasValidImageMime =
        file.type.toLowerCase().startsWith('image/') ||
        ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'].includes(ext);

      if (!hasValidImageMime) {
        setError(`File "${file.name}" is not a supported image format (JPG, PNG, WEBP, GIF, AVIF).`);
        return;
      }
      if (file.size <= 0) {
        setError(`File "${file.name}" is empty.`);
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setError(
          `Image "${file.name}" (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 10 MB upload limit.`
        );
        return;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    hasUserEditedRef.current = true;
    setError('');
    setIsOptimizingImages(true);

    try {
      // REPLACE MODE: replace the currently previewed image with the first selected file
      if (uploadMode === 'replace' && activePreviewItem) {
        const replacementFile = validFiles[0];
        let baseExistingImages = [...(formData.images || [])];
        let basePending = [...pendingOptimizedImages];
        const targetWasPrimary = activePreviewItem.isPrimary;

        if (activePreviewItem.kind === 'existing' && typeof activePreviewItem.existingIndex === 'number') {
          baseExistingImages = baseExistingImages.filter((_, i) => i !== activePreviewItem.existingIndex);
        } else if (activePreviewItem.kind === 'pending' && activePreviewItem.pendingId) {
          basePending = basePending.filter((p) => p.id !== activePreviewItem.pendingId);
        }

        const baseExistingBytes = baseExistingImages.reduce(
          (sum, url) => sum + new TextEncoder().encode(url).length + 1,
          0
        );
        const basePendingBytes = basePending.reduce((sum, p) => sum + p.result.sizeBytes + 1, 0);
        const remainingBudget = FIRESTORE_SAFE_IMAGE_BUDGET_BYTES - (baseExistingBytes + basePendingBytes);

        if (remainingBudget < 75_000) {
          throw new Error(
            `Cannot fit replacement image inside Cloud Firestore's 1 MiB document limit without losing quality. Remove another photo first.`
          );
        }

        const perImageTarget = Math.max(75_000, Math.min(580_000, remainingBudget));
        const optimized = await optimizeProductImageForFirestore(replacementFile, perImageTarget);
        if (baseExistingBytes + basePendingBytes + optimized.sizeBytes + 1 > FIRESTORE_SAFE_IMAGE_BUDGET_BYTES) {
          throw new Error(
            `Replacement image (${Math.ceil(optimized.sizeBytes / 1024)} KB) exceeds Cloud Firestore's 1 MiB document budget.`
          );
        }

        const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const nextPending = [...basePending, { id: newId, file: replacementFile, result: optimized }];
        const nextKey = `pending-${newId}`;

        setFormData((prev) => ({
          ...prev,
          images: baseExistingImages,
          image: baseExistingImages[0] || optimized.dataUrl
        }));
        setPendingOptimizedImages(nextPending);
        setActivePreviewKey(nextKey);
        if (targetWasPrimary) {
          setPrimaryKey(nextKey);
        }
        return;
      }

      // ADD MODE: append optimized image(s) while preserving quality-first budget
      const remainingForNewBatch = FIRESTORE_SAFE_IMAGE_BUDGET_BYTES - totalImagesBytes;
      const perImageTarget = Math.max(
        75_000,
        Math.min(580_000, Math.floor(Math.max(remainingForNewBatch, 0) / validFiles.length))
      );

      let canFitAppend = remainingForNewBatch >= 75_000 * validFiles.length;
      const appended: PendingOptimizedImage[] = [];

      if (canFitAppend) {
        try {
          let running = totalImagesBytes;
          for (const file of validFiles) {
            const optimized = await optimizeProductImageForFirestore(file, perImageTarget);
            if (running + optimized.sizeBytes + 1 > FIRESTORE_SAFE_IMAGE_BUDGET_BYTES) {
              canFitAppend = false;
              break;
            }
            running += optimized.sizeBytes + 1;
            appended.push({
              id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              file,
              result: optimized
            });
          }
        } catch {
          canFitAppend = false;
        }
      }

      if (canFitAppend && appended.length > 0) {
        const hadAnyImages = galleryItems.length > 0;
        const nextFirstKey = `pending-${appended[0].id}`;
        setPendingOptimizedImages((prev) => [...prev, ...appended]);
        setActivePreviewKey(nextFirstKey);
        if (!hadAnyImages) {
          setPrimaryKey(nextFirstKey);
        }
        return;
      }

      const allPendingFiles = [...pendingOptimizedImages.map((p) => p.file), ...validFiles];
      const totalAvailableForPending = FIRESTORE_SAFE_IMAGE_BUDGET_BYTES - existingImagesBytes;
      if (totalAvailableForPending < 75_000 * allPendingFiles.length) {
        throw new Error(
          `Cannot fit ${allPendingFiles.length} high-resolution photos inside Cloud Firestore's 1 MiB document limit without losing image quality. Remove an existing photo or upload fewer photos per product.`
        );
      }

      const balancedTarget = Math.max(
        75_000,
        Math.min(580_000, Math.floor(totalAvailableForPending / allPendingFiles.length))
      );

      const rebalanced: PendingOptimizedImage[] = [];
      let runningBytes = existingImagesBytes;

      for (const file of allPendingFiles) {
        const optimized = await optimizeProductImageForFirestore(file, balancedTarget);
        if (runningBytes + optimized.sizeBytes + 1 > FIRESTORE_SAFE_IMAGE_BUDGET_BYTES) {
          throw new Error(
            `Combined images exceed Cloud Firestore's 1 MiB document limit at minimum high-quality settings. Remove an image or upload fewer photos per product.`
          );
        }
        runningBytes += optimized.sizeBytes + 1;
        rebalanced.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          result: optimized
        });
      }

      setPendingOptimizedImages(rebalanced);
      if (rebalanced.length > 0) {
        const lastKey = `pending-${rebalanced[rebalanced.length - 1].id}`;
        setActivePreviewKey(lastKey);
        if ((formData.images || []).length === 0) {
          setPrimaryKey(`pending-${rebalanced[0].id}`);
        }
      }
    } catch (optErr: any) {
      setError(optErr?.message || 'Failed to optimize selected product image.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsOptimizingImages(false);
    }
  };

  const handleRemoveGalleryItem = (itemToRemove: GalleryDisplayItem) => {
    hasUserEditedRef.current = true;
    const remaining = galleryItems.filter((item) => item.key !== itemToRemove.key);

    if (itemToRemove.kind === 'existing' && typeof itemToRemove.existingIndex === 'number') {
      const updatedExisting = (formData.images || []).filter((_, idx) => idx !== itemToRemove.existingIndex);
      setFormData((prev) => ({
        ...prev,
        images: updatedExisting,
        image: updatedExisting[0] || ''
      }));
      // Re-index existing primary/preview keys cleanly
      if (itemToRemove.isPrimary) {
        setPrimaryKey(remaining[0] ? (remaining[0].kind === 'existing' ? 'existing-0' : remaining[0].key) : '');
      } else if (primaryKey.startsWith('existing-')) {
        const oldPrimaryIdx = parseInt(primaryKey.replace('existing-', ''), 10);
        if (oldPrimaryIdx > itemToRemove.existingIndex) {
          setPrimaryKey(`existing-${oldPrimaryIdx - 1}`);
        }
      }
      if (activePreviewKey === itemToRemove.key) {
        setActivePreviewKey(remaining[0] ? (remaining[0].kind === 'existing' ? 'existing-0' : remaining[0].key) : '');
      } else if (activePreviewKey.startsWith('existing-')) {
        const oldPreviewIdx = parseInt(activePreviewKey.replace('existing-', ''), 10);
        if (oldPreviewIdx > itemToRemove.existingIndex) {
          setActivePreviewKey(`existing-${oldPreviewIdx - 1}`);
        }
      }
    } else if (itemToRemove.kind === 'pending' && itemToRemove.pendingId) {
      setPendingOptimizedImages((prev) => prev.filter((p) => p.id !== itemToRemove.pendingId));
      if (itemToRemove.isPrimary) {
        setPrimaryKey(remaining[0]?.key || '');
      }
      if (activePreviewKey === itemToRemove.key) {
        setActivePreviewKey(remaining[0]?.key || '');
      }
    }
  };

  const handleSetActiveAsPrimary = () => {
    if (!activePreviewItem) return;
    hasUserEditedRef.current = true;
    setPrimaryKey(activePreviewItem.key);
  };

  const handleStockChange = (size: string, val: number) => {
    hasUserEditedRef.current = true;
    const currentStock = { ...(formData.stock || {}) };
    currentStock[size] = Math.max(0, val);
    setFormData({
      ...formData,
      stock: currentStock,
      inStock: Object.values(currentStock).some((n) => Number(n) > 0)
    });
  };

  const handleAddSizeToProduct = (sizeToAdd: string) => {
    const currentSizes = formData.sizes || [];
    if (currentSizes.includes(sizeToAdd)) return;

    hasUserEditedRef.current = true;
    const updatedSizes = [...currentSizes, sizeToAdd];
    const updatedStock = { ...(formData.stock || {}) };
    if (typeof updatedStock[sizeToAdd] !== 'number') {
      updatedStock[sizeToAdd] = 0;
    }

    setFormData({
      ...formData,
      sizes: updatedSizes,
      stock: updatedStock,
      inStock: Object.values(updatedStock).some((q) => Number(q) > 0)
    });
  };

  const handleRemoveSizeFromProduct = (sizeToRemove: string) => {
    const currentSizes = formData.sizes || [];
    if (currentSizes.length <= 1) {
      setError('Product must have at least one apparel size.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    hasUserEditedRef.current = true;
    const updatedSizes = currentSizes.filter((s) => s !== sizeToRemove);
    const updatedStock = { ...(formData.stock || {}) };
    delete updatedStock[sizeToRemove];

    setFormData({
      ...formData,
      sizes: updatedSizes,
      stock: updatedStock,
      inStock: Object.values(updatedStock).some((q) => Number(q) > 0)
    });
  };

  const handleCreateCustomSizeOnTheFly = () => {
    const trimmed = newCustomSizeInput.trim().toUpperCase();
    if (!trimmed) return;

    if (!availableSizes.includes(trimmed)) {
      setAvailableSizes((prev) => [...prev, trimmed]);
    }
    handleAddSizeToProduct(trimmed);
    setNewCustomSizeInput('');
    setShowAddSizeInput(false);
  };

  const handleToggleMostSelling = () => {
    const currentlyOn = Boolean(formData.mostSelling);
    if (!currentlyOn) {
      if (otherMostSellingProduct) {
        setShowMostSellingDialog(true);
      } else {
        hasUserEditedRef.current = true;
        setFormData((prev) => ({ ...prev, mostSelling: true }));
      }
    } else {
      hasUserEditedRef.current = true;
      setFormData((prev) => ({ ...prev, mostSelling: false }));
    }
  };

  const handleConfirmReplaceMostSelling = () => {
    hasUserEditedRef.current = true;
    setFormData((prev) => ({ ...prev, mostSelling: true }));
    setShowMostSellingDialog(false);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!formData.name?.trim()) {
      setError('Product title / name is required.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!formData.price || formData.price <= 0) {
      setError('Please provide a valid selling price greater than 0.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (isSaving || isOptimizingImages) {
      if (isOptimizingImages) {
        setError('Please wait for image optimization to finish before saving.');
      }
      return;
    }

    setError('');

    try {
      // Order gallery so the chosen Primary image is index 0
      const primaryItem = galleryItems.find((g) => g.isPrimary) || galleryItems[0];
      const orderedGalleryUrls = primaryItem
        ? [primaryItem.src, ...galleryItems.filter((g) => g.key !== primaryItem.key).map((g) => g.src)]
        : [];
      const primaryImage = orderedGalleryUrls[0] || '';
      const selectedCategory = formData.category || storefrontCategories[0]?.title || 'Best Sellers';
      const selectedGender: 'male' | 'female' | 'unisex' =
        formData.gender === 'male' || formData.gender === 'female' || formData.gender === 'unisex'
          ? formData.gender
          : 'unisex';

      const dataToSave: Partial<Product> = {
        ...formData,
        id: isNew ? undefined : formData.id || initialProduct.id,
        productId: isNew ? undefined : formData.productId || formData.id || initialProduct.id,
        name: formData.name.trim(),
        gender: selectedGender,
        typeLabel: formatGenderTypeLabel(selectedGender),
        category: selectedCategory,
        categories: [selectedCategory],
        mostSelling: Boolean(formData.mostSelling),
        image: primaryImage,
        images: orderedGalleryUrls,
        sizes: formData.sizes && formData.sizes.length > 0 ? formData.sizes : ['S', 'M', 'L', 'XL'],
        stock: formData.stock || {}
      };

      await onSave(dataToSave, []);
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
      }, 3000);
    } catch (err: any) {
      const codePrefix =
        err?.code && typeof err.code === 'string' && !String(err?.message || '').includes(err.code)
          ? `[${err.code}] `
          : '';
      setError(`${codePrefix}${err?.message || 'Failed to save product to Firebase'}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const activeGender: 'male' | 'female' | 'unisex' =
    formData.gender === 'male' || formData.gender === 'female' || formData.gender === 'unisex'
      ? formData.gender
      : 'unisex';

  const selectedCategory = formData.category || storefrontCategories[0]?.title || 'Best Sellers';
  const quickAddSizes = availableSizes.filter((sz) => !(formData.sizes || []).includes(sz));

  return (
    <div className="min-h-screen flex flex-col pb-24 bg-[#F9F9F9] text-[#1A1C1C] font-sans antialiased">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E2E2E2]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to products"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white text-[#1A1C1C] border border-[#E2E2E2] hover:bg-[#F3F3F3] transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#FFEDEB] text-[#930013] text-[11px] font-semibold uppercase tracking-wide shrink-0">
              {isNew ? 'New Product' : 'Edit Mode'}
            </span>
            {isLoadingFreshDoc && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5D5F5F] shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isNew && onDelete && formData.id && (
              <button
                type="button"
                onClick={() => setShowDeleteDialog(true)}
                disabled={isSaving}
                aria-label="Delete product"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white text-[#5D5F5F] border border-[#E2E2E2] hover:text-[#BA1A1A] hover:bg-[#FFDAD6]/30 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              disabled={isSaving}
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-white text-[#1A1C1C] border border-[#E2E2E2] hover:bg-[#F3F3F3] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      </header>

      {/* Main Single-Column Editor */}
      <form
        onSubmit={handleSubmit}
        onChangeCapture={() => {
          hasUserEditedRef.current = true;
        }}
        className="flex-1 w-full max-w-2xl mx-auto px-4 py-4 flex flex-col gap-4"
      >
        {/* Alerts */}
        {error && (
          <div className="p-3.5 rounded-xl bg-[#FFDAD6] border border-[#BA1A1A]/30 text-[#93000A] text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#BA1A1A] mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold">Product Save / Image Upload Error</div>
              <p className="font-mono text-[11px] break-words leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {saveSuccess && (
          <div className="p-3.5 rounded-xl bg-[#E6F4EC] border border-[#0F7B43]/30 text-[#0A542D] text-xs font-semibold flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F7B43]" />
            <span>Changes saved to Panchu catalog</span>
          </div>
        )}

        {/* 1. PRODUCT IMAGES (FIRST SECTION) */}
        <section
          aria-labelledby="section-images-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h2 id="section-images-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
                Product Images
              </h2>
              <span className="font-mono text-xs text-[#5D5F5F]">
                {galleryItems.length} {galleryItems.length === 1 ? 'Photo' : 'Photos'}
              </span>
              {totalImagesBytes > 0 && (
                <span className="font-mono text-[11px] text-[#747878]">
                  · {Math.ceil(totalImagesBytes / 1024)} / {Math.floor(FIRESTORE_SAFE_IMAGE_BUDGET_BYTES / 1024)} KB
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => triggerFilePicker('add')}
              disabled={isOptimizingImages}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#BB001B] text-white text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 shrink-0"
            >
              {isOptimizingImages ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Optimizing...</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                </>
              )}
            </button>
          </header>

          {/* Primary / Active Preview */}
          <div className="relative rounded-lg bg-[#F3F3F3] border border-[#E2E2E2] overflow-hidden aspect-square">
            {activePreviewItem ? (
              <img
                src={activePreviewItem.src}
                alt={activePreviewItem.alt}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#5D5F5F] gap-2">
                <ImageIcon className="w-10 h-10 stroke-1" />
                <p className="text-xs">No product image uploaded yet</p>
                <button
                  type="button"
                  onClick={() => triggerFilePicker('add')}
                  className="text-xs font-semibold text-[#BB001B] underline cursor-pointer"
                >
                  Tap to upload high-quality photo
                </button>
              </div>
            )}

            {activePreviewItem?.isPrimary && (
              <div className="absolute top-3 left-3 flex items-center gap-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[#1A1C1C] border border-[#E2E2E2] text-[11px] font-semibold shadow-2xs">
                  <Star className="w-3 h-3 text-[#BB001B] fill-[#BB001B]" />
                  <span>Primary Image</span>
                </span>
              </div>
            )}

            {activePreviewItem && !activePreviewItem.isPrimary && activePreviewItem.badgeText && (
              <div className="absolute top-3 left-3">
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-mono font-semibold">
                  {activePreviewItem.badgeText}
                </span>
              </div>
            )}

            {activePreviewItem && (
              <div className="absolute bottom-3 right-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerFilePicker('replace')}
                  disabled={isOptimizingImages}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#1A1C1C] border border-[#E2E2E2] hover:bg-[#F3F3F3] text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Replace</span>
                </button>
                {!activePreviewItem.isPrimary && (
                  <button
                    type="button"
                    onClick={handleSetActiveAsPrimary}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-black text-white text-xs font-semibold hover:bg-[#1C1B1B] transition-colors cursor-pointer shadow-2xs"
                  >
                    <span>Set Primary</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Gallery Thumbnails */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5F5F]">Gallery Thumbnails</span>
              <span className="font-mono text-[11px] text-[#5D5F5F]">Tap to preview</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {galleryItems.map((item) => {
                const isSelected = activePreviewItem?.key === item.key;
                return (
                  <div
                    key={item.key}
                    className={`relative aspect-square rounded-lg overflow-hidden border-2 bg-[#F3F3F3] ${
                      isSelected ? 'border-[#BB001B]' : 'border-[#E2E2E2]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePreviewKey(item.key)}
                      aria-label={`Preview ${item.alt}`}
                      className="w-full h-full block cursor-pointer"
                    >
                      <img
                        src={item.src}
                        alt={item.alt}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </button>

                    {item.isPrimary && (
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-white text-[#1A1C1C] border border-[#E2E2E2] text-[10px] font-semibold leading-none pointer-events-none">
                        Primary
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleRemoveGalleryItem(item);
                      }}
                      aria-label="Remove image"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black text-white flex items-center justify-center hover:bg-[#BB001B] transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => triggerFilePicker('add')}
                disabled={isOptimizingImages}
                className="aspect-square rounded-lg border border-dashed border-[#747878] bg-[#F3F3F3] flex flex-col items-center justify-center gap-1 text-[#5D5F5F] hover:bg-[#EEEEEE] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span className="text-[11px] font-semibold">Add</span>
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple={uploadMode === 'add'}
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
            aria-hidden="true"
          />
        </section>

        {/* 2. PRODUCT NAME */}
        <section
          aria-labelledby="section-name-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex items-center justify-between">
            <h2 id="section-name-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
              Product Name
            </h2>
            <span className="text-xs font-medium text-[#BB001B]">* Required</span>
          </header>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#1A1C1C]">Product Title</span>
            <input
              type="text"
              required
              value={formData.name || ''}
              onChange={(e) => {
                hasUserEditedRef.current = true;
                setFormData({ ...formData, name: e.target.value });
              }}
              placeholder="e.g. PANCHU SIGNATURE FULL SLEEVE"
              className="w-full rounded-lg border border-[#E2E2E2] bg-white px-3 py-2 text-sm text-[#1A1C1C] placeholder:text-[#5D5F5F] focus:outline-none focus:border-black focus:ring-1 focus:ring-black"
            />
          </label>
        </section>

        {/* 3. GENDER SELECTION */}
        <section
          aria-labelledby="section-gender-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex flex-col gap-1">
            <h2 id="section-gender-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
              Gender
            </h2>
            <p className="text-xs text-[#5D5F5F]">
              Select audience classification to control which storefront displays this product.
            </p>
          </header>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Product gender audience">
            {([
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
              { value: 'unisex', label: 'Unisex' }
            ] as const).map((opt) => {
              const isSelected = activeGender === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    hasUserEditedRef.current = true;
                    setFormData({ ...formData, gender: opt.value });
                  }}
                  className={`flex items-center justify-center px-3 py-2.5 rounded-lg border text-sm font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-black bg-black text-white'
                      : 'border-[#E2E2E2] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-[#F3F3F3] px-3 py-2 border border-[#E2E2E2]">
            <Store className="w-4 h-4 text-[#5D5F5F] shrink-0 mt-0.5" />
            <p className="text-xs text-[#1A1C1C]">{GENDER_RULE_COPY[activeGender]}</p>
          </div>
        </section>

        {/* 4. CATEGORY SELECTION */}
        <section
          aria-labelledby="section-category-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex flex-col gap-1">
            <h2 id="section-category-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
              Storefront Category
            </h2>
            <p className="text-xs text-[#5D5F5F]">
              Choose the live storefront section where this product appears.
            </p>
          </header>

          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Storefront category">
            {storefrontCategories.map((cat) => {
              const isSelected =
                selectedCategory.trim().toLowerCase() === cat.title.trim().toLowerCase();
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    hasUserEditedRef.current = true;
                    setFormData({
                      ...formData,
                      category: cat.title,
                      categories: [cat.title]
                    });
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left text-xs font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-black bg-black text-white'
                      : 'border-[#E2E2E2] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3]'
                  }`}
                >
                  <span className="leading-snug">{cat.title}</span>
                  {isSelected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* 5. MOST SELLING (EXCLUSIVE 1-MAX SLOT) */}
        <section
          aria-labelledby="section-featured-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="section-featured-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
                  Most Selling
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFEDEB] text-[#930013] text-[11px] font-semibold">
                  Exclusive Slot (1 Max)
                </span>
              </div>
              <p className="text-xs text-[#5D5F5F]">
                Assigns this product to the single featured hero position, separate from normal category placement.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(formData.mostSelling)}
              aria-labelledby="section-featured-heading"
              onClick={handleToggleMostSelling}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                formData.mostSelling ? 'bg-[#BB001B]' : 'bg-[#E2E2E2]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full transition-transform ${
                  formData.mostSelling
                    ? 'translate-x-5 bg-white'
                    : 'translate-x-0.5 bg-white border border-[#E2E2E2]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F3F3F3] px-3 py-2 border border-[#E2E2E2]">
            <span className={`text-xs ${formData.mostSelling ? 'text-[#1A1C1C] font-medium' : 'text-[#5D5F5F]'}`}>
              {formData.mostSelling
                ? otherMostSellingProduct
                  ? `Assigned to this product (replaces "${otherMostSellingProduct.name}")`
                  : 'Assigned to this product'
                : otherMostSellingProduct
                  ? `Currently featured: ${otherMostSellingProduct.name}`
                  : 'No Most Selling product currently assigned'}
            </span>
            {formData.mostSelling && (
              <span className="text-[11px] font-semibold text-[#BB001B] shrink-0">Active</span>
            )}
          </div>
        </section>

        {/* 6. PRODUCT DESCRIPTION */}
        <section
          aria-labelledby="section-details-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <h2 id="section-details-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
            Product Description
          </h2>

          <label className="flex flex-col gap-1">
            <span className="sr-only">Product Description</span>
            <textarea
              rows={3}
              value={formData.description || ''}
              onChange={(e) => {
                hasUserEditedRef.current = true;
                setFormData({ ...formData, description: e.target.value });
              }}
              placeholder="Describe the fabric weight, silhouette, finish, and styling notes..."
              className="w-full rounded-lg border border-[#E2E2E2] bg-white px-3 py-2 text-sm text-[#1A1C1C] placeholder:text-[#5D5F5F] focus:outline-none focus:border-black focus:ring-1 focus:ring-black leading-relaxed"
            />
          </label>
        </section>

        {/* 7. PRICING & VALUE */}
        <section
          aria-labelledby="section-pricing-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 id="section-pricing-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
              Pricing &amp; Value
            </h2>
            {discountPercent > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFEDEB] text-[#930013] text-xs font-semibold tabular-nums">
                {discountPercent}% OFF savings
              </span>
            )}
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-[#1A1C1C]">
                Selling Price (NPR) <span className="text-[#BB001B]">*</span>
              </span>
              <div className="relative flex items-center">
                <span aria-hidden="true" className="absolute left-3 text-sm text-[#5D5F5F]">
                  Rs.
                </span>
                <input
                  type="number"
                  required
                  min="0"
                  inputMode="numeric"
                  value={formData.price || ''}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setFormData({ ...formData, price: Number(e.target.value) });
                  }}
                  placeholder="1500"
                  className="w-full rounded-lg border border-[#E2E2E2] bg-white pl-10 pr-3 py-2 text-sm tabular-nums text-[#1A1C1C] focus:outline-none focus:border-black focus:ring-1 focus:ring-black"
                />
              </div>
              <span className="text-xs text-[#5D5F5F]">Price charged to customer</span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-[#1A1C1C]">MRP / Original Price (NPR)</span>
              <div className="relative flex items-center">
                <span aria-hidden="true" className="absolute left-3 text-sm text-[#5D5F5F]">
                  Rs.
                </span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={formData.MRP || formData.originalPrice || ''}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    const val = Number(e.target.value);
                    setFormData({
                      ...formData,
                      MRP: val,
                      originalPrice: val
                    });
                  }}
                  placeholder="1800"
                  className="w-full rounded-lg border border-[#E2E2E2] bg-white pl-10 pr-3 py-2 text-sm tabular-nums text-[#1A1C1C] focus:outline-none focus:border-black focus:ring-1 focus:ring-black"
                />
              </div>
              <span className="text-xs text-[#5D5F5F]">Strikethrough reference price</span>
            </label>
          </div>
        </section>

        {/* 8. INVENTORY & SIZE STOCK */}
        <section
          aria-labelledby="section-inventory-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4 flex flex-col gap-3"
        >
          <header className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 id="section-inventory-heading" className="text-[13px] font-bold uppercase tracking-wider text-[#1A1C1C]">
                Inventory &amp; Size Stock
              </h2>
              <p className="text-xs text-[#5D5F5F]">Manage available sizes and stock quantities.</p>
            </div>
            <span className="inline-flex items-center shrink-0 px-3 py-1 rounded-full bg-[#F3F3F3] border border-[#E2E2E2] font-mono text-xs tabular-nums text-[#1A1C1C]">
              Total: {totalStock} Units
            </span>
          </header>

          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5D5F5F]">
              Active Sizes ({(formData.sizes || []).length})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(formData.sizes || []).map((size) => {
              const qty = formData.stock?.[size] ?? 0;
              return (
                <div
                  key={`size-stock-${size}`}
                  className="bg-[#F3F3F3] border border-[#E2E2E2] rounded-lg p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase text-[#1A1C1C]">
                      SIZE {size}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSizeFromProduct(size)}
                      aria-label={`Remove size ${size}`}
                      className="text-[#5D5F5F] hover:text-[#BA1A1A] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    aria-label={`Stock for size ${size}`}
                    value={qty}
                    onChange={(e) => handleStockChange(size, parseInt(e.target.value, 10) || 0)}
                    className="w-full rounded-lg border border-[#E2E2E2] bg-white px-2 py-1.5 text-center text-sm font-medium tabular-nums text-[#1A1C1C] focus:outline-none focus:border-black focus:ring-1 focus:ring-black"
                  />

                  <span
                    className={`text-xs text-center font-medium ${
                      qty > 0 ? 'text-[#0F7B43]' : 'text-[#BA1A1A]'
                    }`}
                  >
                    {qty > 0 ? `${qty} in stock` : 'Out of stock'}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E2E2]">
            <div className="flex flex-wrap items-center gap-2">
              {quickAddSizes.map((sz) => (
                <button
                  key={`add-sz-${sz}`}
                  type="button"
                  onClick={() => handleAddSizeToProduct(sz)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white text-[#1A1C1C] border border-[#E2E2E2] hover:bg-[#F3F3F3] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{sz}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAddSizeInput((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#BB001B] hover:opacity-80 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Custom Size</span>
            </button>
          </div>

          {showAddSizeInput && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="e.g. 3XL or Free Size"
                value={newCustomSizeInput}
                onChange={(e) => setNewCustomSizeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateCustomSizeOnTheFly();
                  }
                }}
                className="flex-1 rounded-lg border border-[#E2E2E2] bg-white px-3 py-2 text-sm text-[#1A1C1C] focus:outline-none focus:border-black focus:ring-1 focus:ring-black uppercase"
                autoFocus
              />
              <button
                type="button"
                onClick={handleCreateCustomSizeOnTheFly}
                className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-semibold cursor-pointer hover:bg-[#1C1B1B]"
              >
                Add
              </button>
            </div>
          )}
        </section>

        {/* 9. CATALOG VISIBILITY */}
        <section
          aria-labelledby="section-visibility-heading"
          className="bg-white border border-[#E2E2E2] rounded-xl p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 id="section-visibility-heading" className="text-[15px] font-semibold text-[#1A1C1C]">
                Catalog Visibility
              </h2>
              <span className="text-xs text-[#5D5F5F]">Show in live store search &amp; listings</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={formData.active !== false}
              aria-labelledby="section-visibility-heading"
              onClick={() => {
                hasUserEditedRef.current = true;
                setFormData({ ...formData, active: formData.active === false });
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                formData.active !== false ? 'bg-[#0F7B43]' : 'bg-[#E2E2E2]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                  formData.active !== false
                    ? 'translate-x-5'
                    : 'translate-x-0.5 border border-[#E2E2E2]'
                }`}
              />
            </button>
          </div>
        </section>
      </form>

      {/* Fixed Bottom Save Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E2E2E2] shadow-lg">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={isSaving || isOptimizingImages}
            className="inline-flex items-center justify-center gap-2 w-full px-6 py-3 rounded-lg bg-black text-white hover:bg-[#1C1B1B] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Changes...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Changes</span>
              </>
            )}
          </button>
        </div>
      </footer>

      {/* Exclusive Most Selling Replacement Confirmation Dialog */}
      {showMostSellingDialog && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="most-selling-dialog-title"
          aria-describedby="most-selling-dialog-body"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="rounded-xl bg-white text-[#1A1C1C] border border-[#E2E2E2] p-6 max-w-sm w-full shadow-xl">
            <header className="flex items-start gap-3 mb-3">
              <div className="w-9 h-9 rounded-full bg-[#FFEDEB] text-[#930013] flex items-center justify-center shrink-0">
                <Star className="w-4 h-4 fill-[#930013]" />
              </div>
              <h2 id="most-selling-dialog-title" className="text-base font-bold text-[#1A1C1C] pt-1">
                Replace Most Selling Product
              </h2>
            </header>

            <div id="most-selling-dialog-body" className="mb-6 space-y-1.5">
              <p className="text-sm text-[#1A1C1C]">
                A Most Selling product already exists. Do you want to replace it?
              </p>
              {otherMostSellingProduct && (
                <p className="text-xs text-[#5D5F5F]">
                  Currently assigned: <span className="font-semibold text-[#1A1C1C]">{otherMostSellingProduct.name}</span>
                </p>
              )}
            </div>

            <footer className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowMostSellingDialog(false)}
                className="px-4 py-2.5 rounded-lg border border-[#E2E2E2] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3] text-sm font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReplaceMostSelling}
                className="px-4 py-2.5 rounded-lg bg-[#BB001B] text-white hover:opacity-90 text-sm font-semibold transition-opacity cursor-pointer"
              >
                Replace
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {showDeleteDialog && formData.id && onDelete && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-product-dialog-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="rounded-xl bg-white text-[#1A1C1C] border border-[#E2E2E2] p-6 max-w-sm w-full shadow-xl">
            <h2 id="delete-product-dialog-title" className="text-base font-bold text-[#1A1C1C] mb-2">
              Delete Product?
            </h2>
            <p className="text-sm text-[#5D5F5F] mb-6">
              Permanently remove &ldquo;{formData.name || 'this product'}&rdquo; from Firestore? Other products will not be affected.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteDialog(false)}
                className="px-4 py-2.5 rounded-lg border border-[#E2E2E2] bg-white text-[#1A1C1C] hover:bg-[#F3F3F3] text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowDeleteDialog(false);
                  await onDelete(formData.id!, formData.name || 'Product');
                }}
                className="px-4 py-2.5 rounded-lg bg-[#BA1A1A] text-white hover:opacity-90 text-sm font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
