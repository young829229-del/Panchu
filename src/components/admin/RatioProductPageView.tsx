import React, { useState, useEffect, useMemo } from 'react';
import { CheckCircle, AlertCircle, RefreshCw } from 'lucide-react';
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
  const [selectedProductIndex, setSelectedProductIndex] = useState<number>(() => {
    return Math.floor(Math.random() * ALL_PRODUCTS.length);
  });

  // Subscribe to real store products so sample image is always an existing real product
  useEffect(() => {
    const unsub = subscribeProducts((liveProducts) => {
      if (liveProducts && liveProducts.length > 0) {
        setProductsList(liveProducts);
        const valid = liveProducts.filter((p) => Boolean(p.image || (p.images && p.images.length > 0)));
        if (valid.length > 0) {
          setSelectedProductIndex(Math.floor(Math.random() * valid.length));
        }
      }
    });
    return () => unsub();
  }, []);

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

  // Safe numerical calculations for instant reactive preview
  const numWidth = Math.max(1, Number(tempWidth) || 1000);
  const numHeight = Math.max(1, Number(tempHeight) || 1000);

  const calculateRatioDisplay = (w: number, h: number) => {
    if (!w || !h || h <= 0) return 'Custom';
    const ratio = w / h;
    if (Math.abs(ratio - 1) < 0.02) return '1:1 (Square)';
    if (Math.abs(ratio - 4 / 5) < 0.02) return '4:5 (Portrait)';
    if (Math.abs(ratio - 3 / 4) < 0.02) return '3:4 (Standard Portrait)';
    if (Math.abs(ratio - 16 / 9) < 0.02) return '16:9 (Widescreen)';
    return `${w}:${h}`;
  };

  // Handle Save Changes
  const handleSaveRatio = async () => {
    if (numWidth <= 0 || numHeight <= 0) {
      setStatusMessage({ type: 'error', text: 'Width and Height must be positive numbers.' });
      return;
    }

    setIsSaving(true);
    try {
      const ratioName = calculateRatioDisplay(numWidth, numHeight);
      await updateProductImageRatio({ width: numWidth, height: numHeight, ratioName });
      setStatusMessage({ type: 'success', text: `Product image ratio saved successfully as ${ratioName}!` });
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to update product image ratio.' });
    } finally {
      setIsSaving(false);
    }
  };

  const sampleCategoryLabel =
    sampleProduct.typeLabel ||
    sampleProduct.category ||
    (sampleProduct.categories && sampleProduct.categories[0]) ||
    (sampleProduct.gender === 'female' ? "Women's" : sampleProduct.gender === 'male' ? "Men's" : 'Unisex');

  const samplePriceDisplay =
    sampleProduct.price > 0 ? `Rs ${sampleProduct.price.toLocaleString()}` : (sampleProduct.priceDisplay || 'Rs 1,850');

  return (
    <div className="space-y-6 pt-2 max-w-4xl">
      {/* 1. PRODUCT RATIO PAGE HEADING AT THE TOP */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold font-sans text-stone-900">
          Product Ratio
        </h1>
        <p className="text-xs text-stone-500 font-sans mt-0.5">
          Configure the global aspect ratio for product images across the website.
        </p>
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

      {/* 2. APPROXIMATELY 5 CM OF VERTICAL SPACING FOLLOWED BY ONE THIN HORIZONTAL DIVIDER */}
      <div style={{ height: '5cm' }} className="flex items-center">
        <div className="w-full border-t border-stone-200" />
      </div>

      {/* 3. BELOW THE DIVIDER: LIVE SAMPLE PRODUCT PREVIEW */}
      <div className="space-y-4">
        <h2 className="text-base font-bold font-sans text-stone-900">
          Live Sample Product Preview
        </h2>

        {/* Clean sample product card matching storefront design */}
        <div className="w-full max-w-[280px] flex flex-col">
          {/* Product Image Frame with Instant Dynamic Ratio */}
          <div
            className="relative w-full overflow-hidden border border-stone-200 bg-stone-100 group transition-all duration-300"
            style={{
              aspectRatio: `${numWidth} / ${numHeight}`
            }}
          >
            <ProductImage
              src={sampleProduct.image || sampleProduct.images?.[0]}
              alt={sampleProduct.name}
              className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-105"
            />
          </div>

          {/* Product Metadata */}
          <div className="mt-2.5 sm:mt-3 flex flex-col text-left">
            <div className="mb-0.5">
              <span className="text-[10px] font-montserrat tracking-widest uppercase text-stone-500 font-semibold">
                {sampleCategoryLabel}
              </span>
            </div>

            <h3 className="text-xs sm:text-sm font-montserrat font-semibold tracking-tight uppercase leading-snug truncate text-black">
              {sampleProduct.name}
            </h3>

            <div className="mt-1 text-sm sm:text-base font-montserrat font-semibold text-black">
              {samplePriceDisplay}
            </div>
          </div>
        </div>
      </div>

      {/* 4. DIRECTLY BELOW THE PRODUCT PREVIEW: WIDTH, HEIGHT AND SAVE CHANGES BUTTON */}
      <div className="p-6 rounded-3xl bg-white border border-stone-200 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4 space-y-1.5">
            <label className="block text-xs font-semibold text-stone-700">Width (px)</label>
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
            <label className="block text-xs font-semibold text-stone-700">Height (px)</label>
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

          <div className="md:col-span-4">
            <button
              type="button"
              onClick={handleSaveRatio}
              disabled={isSaving}
              className="w-full py-2.5 rounded-xl text-xs font-semibold bg-stone-900 hover:bg-stone-800 text-white transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Save Changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
