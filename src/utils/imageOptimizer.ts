export interface OptimizedImageResult {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  originalWidth?: number;
  originalHeight?: number;
  originalSizeBytes?: number;
  mimeType?: 'image/webp' | 'image/jpeg';
  qualityUsed?: number;
}

export const PRODUCT_IMAGE_QUALITY_FLOOR = {
  minMaxDimension: 960,
  minQuality: 0.78,
} as const;

export const FIRESTORE_SAFE_IMAGE_BUDGET_BYTES = 820_000;

function encodeCanvasImage(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  quality: number,
  preferWebP = true
): { dataUrl: string; mimeType: 'image/webp' | 'image/jpeg'; sizeBytes: number } {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not obtain canvas 2D rendering context.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let dataUrl = '';
  let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';

  if (preferWebP) {
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    dataUrl = canvas.toDataURL('image/webp', quality);
  }

  if (!dataUrl.startsWith('data:image/webp')) {
    // Fill solid white background before JPEG export so transparent PNGs do not render black
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    ctx.restore();
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    mimeType = 'image/jpeg';
  }

  return {
    dataUrl,
    mimeType,
    sizeBytes: new TextEncoder().encode(dataUrl).length,
  };
}

function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to decode image file "${file.name}".`));
      if (typeof readerEvent.target?.result === 'string') {
        img.src = readerEvent.target.result;
      } else {
        reject(new Error(`FileReader returned empty result for "${file.name}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read image file "${file.name}" from disk.`));
    reader.readAsDataURL(file);
  });
}

function fitDimensionsPreservingAspect(
  origWidth: number,
  origHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (origWidth <= maxWidth && origHeight <= maxHeight) {
    return { width: origWidth, height: origHeight };
  }
  const ratio = Math.min(maxWidth / origWidth, maxHeight / origHeight);
  return {
    width: Math.max(1, Math.round(origWidth * ratio)),
    height: Math.max(1, Math.round(origHeight * ratio)),
  };
}

/**
 * High-definition image optimizer for banners, QR codes, and payment screenshots.
 * Preserves aspect ratio and exports crisp WebP (with optimized JPEG fallback).
 */
export async function optimizeImageForDurableStore(
  file: File,
  maxWidth = 1920,
  maxHeight = 1080,
  quality = 0.88
): Promise<OptimizedImageResult> {
  const img = await loadImageElementFromFile(file);
  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  const { width, height } = fitDimensionsPreservingAspect(origWidth, origHeight, maxWidth, maxHeight);

  const encoded = encodeCanvasImage(img, width, height, quality, true);
  return {
    dataUrl: encoded.dataUrl,
    sizeBytes: encoded.sizeBytes,
    width,
    height,
    originalWidth: origWidth,
    originalHeight: origHeight,
    originalSizeBytes: file.size,
    mimeType: encoded.mimeType,
    qualityUsed: quality,
  };
}

/**
 * Quality-first ecommerce product image optimizer for Firestore persistence.
 * - Preserves original aspect ratio without stretching, blurring, or cropping.
 * - Resizes only excessively large images to crisp ecommerce resolutions (max 1800px edge).
 * - Uses adaptive high-quality WebP (or optimized JPEG fallback) down to a strict quality floor
 *   (960px / 0.78 quality). Never crushes image quality or truncates data to squeeze an oversized batch.
 */
export async function optimizeProductImageForFirestore(
  file: File,
  targetMaxBytes = 420_000
): Promise<OptimizedImageResult> {
  const img = await loadImageElementFromFile(file);
  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  const origMaxEdge = Math.max(origWidth, origHeight);

  // Adaptive quality-first ladder: start high based on original size & target budget,
  // never upscale small images, and stop at PRODUCT_IMAGE_QUALITY_FLOOR.
  const rawLadder: Array<{ maxEdge: number; quality: number }> = [
    { maxEdge: 1800, quality: 0.92 },
    { maxEdge: 1600, quality: 0.89 },
    { maxEdge: 1400, quality: 0.86 },
    { maxEdge: 1200, quality: 0.83 },
    { maxEdge: 1080, quality: 0.80 },
    { maxEdge: PRODUCT_IMAGE_QUALITY_FLOOR.minMaxDimension, quality: PRODUCT_IMAGE_QUALITY_FLOOR.minQuality },
  ];

  // Skip oversized steps if original file is very large and budget is tighter
  const filteredSteps = rawLadder.filter((step, index) => {
    if (index === rawLadder.length - 1) return true;
    if (file.size > 3 * 1024 * 1024 && targetMaxBytes < 260_000 && step.maxEdge > 1600) {
      return false;
    }
    return true;
  });

  const seenKeys = new Set<string>();
  let lastAttempt: OptimizedImageResult | null = null;

  for (const step of filteredSteps) {
    const cappedEdge = Math.min(origMaxEdge, step.maxEdge);
    const { width, height } = fitDimensionsPreservingAspect(
      origWidth,
      origHeight,
      cappedEdge,
      cappedEdge
    );
    const dedupKey = `${width}x${height}@${step.quality}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const encoded = encodeCanvasImage(img, width, height, step.quality, true);
    const result: OptimizedImageResult = {
      dataUrl: encoded.dataUrl,
      sizeBytes: encoded.sizeBytes,
      width,
      height,
      originalWidth: origWidth,
      originalHeight: origHeight,
      originalSizeBytes: file.size,
      mimeType: encoded.mimeType,
      qualityUsed: step.quality,
    };

    lastAttempt = result;

    if (result.sizeBytes <= targetMaxBytes) {
      return result;
    }
  }

  // Reached quality floor and still exceeds target budget: throw clear error instead of ruining quality
  const attemptedKB = lastAttempt ? Math.ceil(lastAttempt.sizeBytes / 1024) : 0;
  const budgetKB = Math.floor(targetMaxBytes / 1024);
  throw new Error(
    `Image "${file.name}" (${attemptedKB} KB at minimum high-quality setting) exceeds the remaining ${budgetKB} KB Firestore document budget. Upload fewer high-resolution photos per product or remove an existing photo so image quality is not lost.`
  );
}
