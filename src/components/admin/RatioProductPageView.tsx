import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Eye,
  Shuffle,
  RotateCcw,
  Sparkles,
  ShoppingBag,
  Layers,
  Smartphone,
  Monitor
} from 'lucide-react';
import { useProductImageRatio } from '../../hooks/useProductImageRatio';
import { updateProductImageRatio, subscribeProducts } from '../../services/firebaseService';
import { ALL_PRODUCTS } from '../../data/products';
import { Product } from '../../types';
import { ProductImage } from '../ProductImage';

export const RatioProductPageView: React.FC = () => {
  const currentRatio = useProductImageRatio();
  const [tempWidth, setTempWidth] = useState<number | string>(1000);
  const [tempHeight, setTempHeight] = useState<number | string>(1000);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Real store products for sample preview
  const [productsList, setProductsList] = useState<Product[]>(ALL_PRODUCTS);
  const [selectedProductIndex, setSelectedProductIndex] = useState<number>(0);
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [previewLayout, setPreviewLayout] = useState<'card' | 'detail'>('card');

  // Subscribe to real store products so sample image is always an existing real product
  useEffect(() => {
    const unsub = subscribeProducts((liveProducts) => {
      if (liveProducts && liveProducts.length > 0) {
        setProductsList(liveProducts);
      }
    });
    return () => unsub();
  }, []);

  // Pick a random product on initial mount
  useEffect(() => {
    const valid = productsList.filter((p) => Boolean(p.image || (p.images && p.images.length > 0)));
    if (valid.length > 0) {
      const randomIndex = Math.floor(Math.random() * valid.length);
      setSelectedProductIndex(randomIndex);
    }
  }, [productsList.length]);

  // Sync initial inputs when current saved ratio loads
  useEffect(() => {
    if (currentRatio) {
      setTempWidth(currentRatio.width || 1000);
      setTempHeight(currentRatio.height || 1000);
    }
  }, [currentRatio]);

  // Active sample product from website
  const sampleProduct = useMemo<Product>(() => {
    const valid = productsList.filter((p) => Boolean(p.image || (p.images && p.images.length > 0)));
    if (valid.length === 0) return ALL_PRODUCTS[0];
    return valid[selectedProductIndex % valid.length] || valid[0];
  }, [productsList, selectedProductIndex]);

  // Pick next random product
  const handleShuffleProduct = () => {
    const valid = productsList.filter((p) => Boolean(p.image || (p.images && p.images.length > 0)));
    if (valid.length <= 1) return;
    let nextIndex = Math.floor(Math.random() * valid.length);
    if (nextIndex === selectedProductIndex) {
      nextIndex = (nextIndex + 1) % valid.length;
    }
    setSelectedProductIndex(nextIndex);
  };

  // Safe numerical calculations for instant preview
  const numWidth = Math.max(1, Number(tempWidth) || 1000);
  const numHeight = Math.max(1, Number(tempHeight) || 1000);

  const calculateRatioDisplay = (w: number, h: number) => {
    if (!w || !h || h <= 0) return 'Custom';
    const ratio = w / h;
    if (Math.abs(ratio - 1) < 0.02) return '1:1 (Square)';
    if (Math.abs(ratio - 4 / 5) < 0.02) return '4:5 (Portrait)';
    if (Math.abs(ratio - 3 / 4) < 0.02) return '3:4 (Standard Portrait)';
    if (Math.abs(ratio - 16 / 9) < 0.02) return '16:9 (Widescreen)';
    if (Math.abs(ratio - 9 / 16) < 0.02) return '9:16 (Vertical)';
    if (Math.abs(ratio - 1000 / 1110) < 0.02) return '1000:1110 (~0.90:1)';
    return `${w}:${h} (${ratio.toFixed(2)}:1)`;
  };

  const ratioDisplayName = calculateRatioDisplay(numWidth, numHeight);
  const isDirty = numWidth !== currentRatio.width || numHeight !== currentRatio.height;

  // Handle Save
  const handleSaveRatio = async () => {
    if (numWidth <= 0 || numHeight <= 0) {
      setStatusMessage({ type: 'error', text: 'Width and Height must be positive numbers.' });
      return;
    }

    setIsSaving(true);
    try {
      const ratioName = calculateRatioDisplay(numWidth, numHeight);
      await updateProductImageRatio({ width: numWidth, height: numHeight, ratioName });
      setStatusMessage({ type: 'success', text: `Product image ratio saved globally as ${ratioName}!` });
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to update product image ratio.' });
    } finally {
      setIsSaving(false);
    }
  };

  // Reset to currently saved values
  const handleResetToSaved = () => {
    setTempWidth(currentRatio.width || 1000);
    setTempHeight(currentRatio.height || 1000);
  };

  const handleApplyPreset = (w: number, h: number) => {
    setTempWidth(w);
    setTempHeight(h);
  };

  const sampleCategoryLabel =
    sampleProduct.typeLabel ||
    sampleProduct.category ||
    (sampleProduct.categories && sampleProduct.categories[0]) ||
    (sampleProduct.gender === 'female' ? "Women's" : sampleProduct.gender === 'male' ? "Men's" : 'Unisex');

  const samplePriceDisplay =
    sampleProduct.price > 0 ? `Rs ${sampleProduct.price.toLocaleString()}` : (sampleProduct.priceDisplay || 'Rs 1,850');

  const sampleOriginalPrice = sampleProduct.MRP || sampleProduct.originalPrice;

  return (
    <div className="space-y-6 pt-2 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-sans text-stone-900 flex items-center gap-2.5">
            <span>Ratio Product Page</span>
            <span className="text-[11px] font-mono font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Global Product Display
            </span>
          </h1>
          <p className="text-xs text-stone-500 font-sans mt-0.5">
            Configure the global aspect ratio for all storefront product cards and detail views with instant live preview.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-xs font-mono font-semibold px-3 py-1.5 rounded-xl bg-stone-100 text-stone-800 border border-stone-200">
            Current Active: {currentRatio.ratioName || `${currentRatio.width}:${currentRatio.height}`}
          </span>
        </div>
      </div>

      {/* Status Feedback Toast */}
      {statusMessage && (
        <div
          className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 text-xs font-medium transition-all shadow-sm ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {statusMessage.type === 'success' ? (
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            onClick={() => setStatusMessage(null)}
            className="text-stone-400 hover:text-stone-600 text-xs font-bold px-1.5 py-0.5 rounded cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* SECTION 1: RATIO CONFIGURATION CONTROLS */}
      <div className="p-6 rounded-3xl bg-white border border-stone-200 shadow-2xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
          <div>
            <h2 className="text-sm font-bold font-sans text-stone-900 uppercase">1. Aspect Ratio Configuration</h2>
            <p className="text-xs text-stone-500 font-sans">
              Enter any custom Width and Height values. The live product preview directly below updates instantly on every change.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                Unsaved Preview ({numWidth}×{numHeight})
              </span>
            )}
          </div>
        </div>

        {/* Quick Presets */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-stone-700">Quick Presets</label>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '1:1 Square (Default)', w: 1000, h: 1000 },
              { label: '4:5 Portrait', w: 1000, h: 1250 },
              { label: '3:4 Classic', w: 900, h: 1200 },
              { label: '16:9 Landscape', w: 1600, h: 900 },
              { label: '1000 × 1110 Custom', w: 1000, h: 1110 }
            ].map((preset) => {
              const isSelected = numWidth === preset.w && numHeight === preset.h;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleApplyPreset(preset.w, preset.h)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-mono transition-all cursor-pointer border ${
                    isSelected
                      ? 'bg-stone-900 text-white border-stone-900 font-semibold shadow-xs'
                      : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dimension Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-stone-700">Width (px)</label>
              <span className="text-[10px] text-stone-400 font-mono">Horizontal</span>
            </div>
            <input
              type="number"
              min={100}
              max={4000}
              value={tempWidth}
              onChange={(e) => setTempWidth(e.target.value)}
              placeholder="1000"
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-none focus:border-stone-900 focus:bg-white transition-colors"
            />
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-stone-700">Height (px)</label>
              <span className="text-[10px] text-stone-400 font-mono">Vertical</span>
            </div>
            <input
              type="number"
              min={100}
              max={4000}
              value={tempHeight}
              onChange={(e) => setTempHeight(e.target.value)}
              placeholder="1000"
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-none focus:border-stone-900 focus:bg-white transition-colors"
            />
          </div>

          <div className="md:col-span-4 flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveRatio}
              disabled={isSaving || !isDirty}
              className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2 ${
                isDirty
                  ? 'bg-stone-900 hover:bg-stone-800 text-white'
                  : 'bg-stone-100 text-stone-400 cursor-not-allowed'
              }`}
              title={isDirty ? 'Click to apply this ratio globally' : 'No changes to save'}
            >
              {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Save Changes</span>
            </button>

            {isDirty && (
              <button
                type="button"
                onClick={handleResetToSaved}
                className="px-3 py-2.5 border border-stone-200 text-stone-600 hover:text-stone-900 hover:bg-stone-50 rounded-xl text-xs font-medium transition-colors cursor-pointer"
                title="Revert to currently active saved ratio"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2: LIVE SAMPLE PRODUCT PREVIEW (DIRECTLY BELOW) */}
      <div className="p-6 rounded-3xl bg-white border border-stone-200 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
          <div>
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-stone-900" />
              <h2 className="text-sm font-bold font-sans text-stone-900 uppercase">2. Live Sample Product Preview</h2>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-stone-900 text-white">
                Ratio: {numWidth}×{numHeight}
              </span>
            </div>
            <p className="text-xs text-stone-500 font-sans mt-0.5">
              Live storefront preview using an existing product photo from the website. Updates instantly as you adjust dimensions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Shuffle Real Product */}
            <button
              type="button"
              onClick={handleShuffleProduct}
              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 border border-stone-200"
              title="Test with another real product from your website"
            >
              <Shuffle className="w-3.5 h-3.5 text-stone-600" />
              <span>Shuffle Sample ({productsList.length} items)</span>
            </button>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-stone-100 p-0.5 rounded-xl border border-stone-200">
              <button
                type="button"
                onClick={() => setPreviewLayout('card')}
                className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-all cursor-pointer ${
                  previewLayout === 'card' ? 'bg-white text-stone-900 shadow-2xs font-semibold' : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Store Card
              </button>
              <button
                type="button"
                onClick={() => setPreviewLayout('detail')}
                className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-all cursor-pointer ${
                  previewLayout === 'detail' ? 'bg-white text-stone-900 shadow-2xs font-semibold' : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Product Page
              </button>
            </div>

            {/* Theme Toggle for Preview */}
            <button
              type="button"
              onClick={() => setPreviewTheme(previewTheme === 'light' ? 'dark' : 'light')}
              className="px-2.5 py-1 text-xs rounded-xl border border-stone-200 text-stone-600 hover:text-stone-900 hover:bg-stone-50 font-medium transition-colors cursor-pointer"
            >
              {previewTheme === 'light' ? '🌙 Dark Mode' : '☀️ Light Mode'}
            </button>
          </div>
        </div>

        {/* Live Preview Display Canvas */}
        <div
          className={`p-6 sm:p-10 rounded-2xl border transition-colors flex flex-col items-center justify-center ${
            previewTheme === 'dark'
              ? 'bg-neutral-950 border-neutral-800 text-white'
              : 'bg-stone-50/70 border-stone-200/80 text-stone-900'
          }`}
        >
          {previewLayout === 'card' ? (
            /* STOREFRONT PRODUCT CARD SIMULATION (Exact match with ProductCard.tsx) */
            <div className="w-full max-w-[280px] flex flex-col">
              {/* Product Image Frame with Instant Dynamic Ratio */}
              <div
                className={`relative w-full overflow-hidden border transition-all duration-300 group ${
                  previewTheme === 'dark'
                    ? 'bg-neutral-900 border-neutral-800 hover:border-neutral-600'
                    : 'bg-stone-100 border-stone-200 hover:border-black'
                }`}
                style={{
                  aspectRatio: `${numWidth} / ${numHeight}`
                }}
              >
                {/* Real Existing Product Image */}
                <ProductImage
                  src={sampleProduct.image || sampleProduct.images?.[0]}
                  alt={sampleProduct.name}
                  className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-105"
                />

                {/* Dimension Overlay Badge */}
                <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[9px] font-mono tracking-wider z-10 pointer-events-none">
                  {numWidth} × {numHeight}
                </div>

                {/* Quick View Button matching storefront hover */}
                <div className="absolute top-2.5 right-2.5 z-10 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                  <div
                    className={`p-1.5 border shadow-md inline-flex items-center justify-center ${
                      previewTheme === 'dark'
                        ? 'bg-neutral-800 text-white border-neutral-600'
                        : 'bg-white text-black border-black'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Hover tint overlay */}
                <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
              </div>

              {/* Content & Details matching storefront ProductCard.tsx */}
              <div className="mt-2.5 sm:mt-3 flex flex-col text-left">
                {/* Product Type / Fit Label */}
                <div className="mb-0.5">
                  <span
                    className={`text-[10px] font-montserrat tracking-widest uppercase font-semibold ${
                      previewTheme === 'dark' ? 'text-neutral-400' : 'text-stone-500'
                    }`}
                  >
                    {sampleCategoryLabel}
                  </span>
                </div>

                {/* Product Name */}
                <h3
                  className={`text-xs sm:text-sm font-montserrat font-semibold tracking-tight uppercase leading-snug truncate ${
                    previewTheme === 'dark' ? 'text-white' : 'text-black'
                  }`}
                >
                  {sampleProduct.name}
                </h3>

                {/* Price Display */}
                <div className="flex items-center gap-2 mt-1">
                  <span
                    className={`text-sm sm:text-base font-montserrat font-semibold ${
                      previewTheme === 'dark' ? 'text-white' : 'text-black'
                    }`}
                  >
                    {samplePriceDisplay}
                  </span>
                  {sampleOriginalPrice && (
                    <span className="text-xs text-stone-400 line-through font-mono">
                      Rs {sampleOriginalPrice}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* STOREFRONT PRODUCT DETAIL PAGE SHOWCASE (Exact match with ProductPage.tsx gallery) */
            <div className="w-full max-w-xl grid grid-cols-1 md:grid-cols-12 gap-6 items-start text-left">
              {/* Product Gallery Showcase */}
              <div className="md:col-span-7 flex flex-col gap-2">
                <div
                  className={`relative w-full overflow-hidden border rounded-sm transition-all duration-300 ${
                    previewTheme === 'dark'
                      ? 'bg-neutral-900 border-neutral-800'
                      : 'bg-stone-100 border-stone-200'
                  }`}
                  style={{
                    aspectRatio: `${numWidth} / ${numHeight}`
                  }}
                >
                  <ProductImage
                    src={sampleProduct.image || sampleProduct.images?.[0]}
                    alt={sampleProduct.name}
                    className="w-full h-full object-cover object-center"
                  />
                  <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[9px] font-mono tracking-wider z-10">
                    {numWidth} × {numHeight}
                  </div>
                </div>

                {/* Sample thumbnails row */}
                <div className="flex gap-2 pt-1">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className={`w-11 h-11 border overflow-hidden shrink-0 ${
                        idx === 0
                          ? previewTheme === 'dark'
                            ? 'border-white'
                            : 'border-black'
                          : 'opacity-40 border-stone-200'
                      }`}
                    >
                      <ProductImage
                        src={sampleProduct.images?.[idx] || sampleProduct.image}
                        alt="Thumbnail"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Product Info Mockup */}
              <div className="md:col-span-5 space-y-3 pt-1">
                <div>
                  <span
                    className={`text-[10px] font-montserrat font-bold tracking-widest uppercase ${
                      previewTheme === 'dark' ? 'text-neutral-400' : 'text-stone-500'
                    }`}
                  >
                    {sampleCategoryLabel}
                  </span>
                  <h3
                    className={`text-sm sm:text-base font-montserrat font-bold uppercase leading-snug mt-1 ${
                      previewTheme === 'dark' ? 'text-white' : 'text-black'
                    }`}
                  >
                    {sampleProduct.name}
                  </h3>
                  <div
                    className={`text-base font-montserrat font-bold mt-1.5 ${
                      previewTheme === 'dark' ? 'text-white' : 'text-black'
                    }`}
                  >
                    {samplePriceDisplay}
                  </div>
                </div>

                <div className="pt-2 border-t border-stone-200 dark:border-neutral-800 space-y-2">
                  <span className="text-[10px] font-montserrat uppercase font-semibold text-stone-400">
                    Sizes: S • M • L • XL
                  </span>
                  <div className="w-full py-2 bg-black dark:bg-white text-white dark:text-black text-center text-[10px] font-montserrat font-bold uppercase tracking-wider">
                    Add To Cart
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Real-time Indicator Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-stone-500 pt-2 border-t border-stone-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>
              Real-time Preview active: <strong>{sampleProduct.name}</strong> ({sampleCategoryLabel})
            </span>
          </div>

          <div className="font-mono text-[11px] text-stone-400">
            Calculated: {ratioDisplayName}
          </div>
        </div>
      </div>

      {/* SECTION 3: SYSTEM CONSTRAINTS NOTE */}
      <div className="p-4 rounded-2xl bg-stone-100/80 border border-stone-200/80 text-xs text-stone-600 space-y-1">
        <p className="font-semibold text-stone-800">Safety & Isolation</p>
        <p>
          Before saving, modifications only update the live preview above. When you click <strong>Save Changes</strong>, the ratio is saved to Firestore and applied globally to storefront product listings. The <strong>"You May Like"</strong> recommendation sections and <strong>Hero Banners</strong> have their own isolated aspect ratios and are never affected.
        </p>
      </div>
    </div>
  );
};
