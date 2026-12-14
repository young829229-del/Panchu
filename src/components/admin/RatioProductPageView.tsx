import React, { useState, useEffect } from 'react';
import { CheckCircle, AlertCircle, RefreshCw, Eye } from 'lucide-react';
import { useProductImageRatio } from '../../hooks/useProductImageRatio';
import { updateProductImageRatio } from '../../services/firebaseService';

export const RatioProductPageView: React.FC = () => {
  const currentRatio = useProductImageRatio();
  const [tempWidth, setTempWidth] = useState<number>(1000);
  const [tempHeight, setTempHeight] = useState<number>(1000);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (currentRatio) {
      setTempWidth(currentRatio.width || 1000);
      setTempHeight(currentRatio.height || 1000);
    }
  }, [currentRatio]);

  const calculateRatioDisplay = (w: number, h: number) => {
    if (!w || !h || h <= 0) return 'Custom';
    const ratio = w / h;
    if (Math.abs(ratio - 1) < 0.02) return '1:1 (Square)';
    if (Math.abs(ratio - 4 / 5) < 0.02) return '4:5 (Portrait)';
    if (Math.abs(ratio - 3 / 4) < 0.02) return '3:4 (Standard Portrait)';
    if (Math.abs(ratio - 16 / 9) < 0.02) return '16:9 (Widescreen)';
    if (Math.abs(ratio - 9 / 16) < 0.02) return '9:16 (Vertical)';
    return `${w}:${h} (${ratio.toFixed(2)}:1)`;
  };

  const handleSaveRatio = async () => {
    const w = Number(tempWidth);
    const h = Number(tempHeight);
    if (!w || w <= 0 || !h || h <= 0) {
      setStatusMessage({ type: 'error', text: 'Width and Height must be positive numbers.' });
      return;
    }

    setIsSaving(true);
    try {
      const ratioName = calculateRatioDisplay(w, h);
      await updateProductImageRatio({ width: w, height: h, ratioName });
      setStatusMessage({ type: 'success', text: `Product image ratio successfully saved as ${ratioName}!` });
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to update product image ratio.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyPreset = (w: number, h: number) => {
    setTempWidth(w);
    setTempHeight(h);
  };

  const ratioDisplayName = calculateRatioDisplay(tempWidth, tempHeight);

  return (
    <div className="space-y-6 pt-2 max-w-5xl">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold font-sans text-stone-900 flex items-center gap-2.5">
          <span>Ratio Product Page</span>
          <span className="text-[11px] font-mono font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            Global Product Display
          </span>
        </h1>
        <p className="text-xs text-stone-500 font-sans mt-0.5">
          Configure and preview the global aspect ratio applied across all product cards, catalogs, and detail pages.
        </p>
      </div>

      {/* Status feedback */}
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

      {/* Main Ratio Card */}
      <div className="p-6 rounded-3xl bg-white border border-stone-200 shadow-2xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
          <div>
            <h2 className="text-sm font-bold font-sans text-stone-900 uppercase">Aspect Ratio Configuration</h2>
            <p className="text-xs text-stone-500 font-sans">
              Enter custom dimensions or pick a standard preset. The preview updates instantly.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold px-3 py-1 rounded-xl bg-stone-100 text-stone-800 border border-stone-200 self-start sm:self-auto">
            Saved Ratio: {currentRatio.ratioName || `${currentRatio.width}:${currentRatio.height}`}
          </span>
        </div>

        {/* Quick Presets */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-stone-700">Quick Presets</label>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '1:1 Square (Default)', w: 1000, h: 1000 },
              { label: '4:5 Portrait', w: 1000, h: 1250 },
              { label: '3:4 Classic', w: 900, h: 1200 },
              { label: '16:9 Landscape', w: 1600, h: 900 }
            ].map((preset) => {
              const isSelected = tempWidth === preset.w && tempHeight === preset.h;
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
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-stone-700">Width (px)</label>
            <input
              type="number"
              min={100}
              max={4000}
              value={tempWidth}
              onChange={(e) => setTempWidth(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-none focus:border-stone-900"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-stone-700">Height (px)</label>
            <input
              type="number"
              min={100}
              max={4000}
              value={tempHeight}
              onChange={(e) => setTempHeight(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-none focus:border-stone-900"
            />
          </div>

          <div>
            <button
              type="button"
              onClick={handleSaveRatio}
              disabled={isSaving}
              className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Save Ratio Settings</span>
            </button>
          </div>
        </div>

        {/* Live Storefront Product Card Preview */}
        <div className="pt-6 border-t border-stone-100 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-stone-800 flex items-center gap-2">
                <Eye className="w-4 h-4 text-stone-500" />
                <span>Live Storefront Product Card Preview</span>
              </span>
              <p className="text-[11px] text-stone-500">
                Previewing sample product card with ratio <span className="font-mono font-semibold">{tempWidth}×{tempHeight}</span> ({ratioDisplayName})
              </p>
            </div>
            <span className="text-[10px] font-mono text-stone-400 bg-stone-50 px-2.5 py-1 rounded-md border border-stone-200">
              Proportional • Non-distorting
            </span>
          </div>

          <div className="p-6 rounded-2xl bg-stone-50/70 border border-stone-200/80 flex items-center justify-center">
            {/* Sample Storefront Product Card */}
            <div className="w-[260px] p-3.5 rounded-2xl bg-white border border-stone-200 shadow-sm flex flex-col justify-between">
              <div className="space-y-2.5">
                <div
                  className="relative bg-stone-100 rounded-xl overflow-hidden border border-stone-200"
                  style={{
                    aspectRatio: `${tempWidth || 1000} / ${tempHeight || 1000}`
                  }}
                >
                  <img
                    src="https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&q=80&w=600"
                    alt="Sample Product Preview"
                    className="w-full h-full object-cover object-center"
                  />
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[9px] font-mono">
                    {tempWidth}×{tempHeight}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-montserrat uppercase tracking-widest text-stone-500 font-semibold">
                    Men's Apparel
                  </span>
                  <h4 className="text-xs font-montserrat font-bold uppercase text-stone-900 truncate">
                    Sample Oversized Tee
                  </h4>
                  <div className="text-xs font-montserrat font-semibold text-stone-900 mt-0.5">
                    Rs 1,850
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Informative Note */}
      <div className="p-4 rounded-2xl bg-stone-100/80 border border-stone-200/80 text-xs text-stone-600 space-y-1">
        <p className="font-semibold text-stone-800">Global Storefront Consistency</p>
        <p>
          Saving here updates the ratio globally across all standard product cards, grids, and detail pages. The <strong>"You May Like"</strong> recommendation sections and <strong>Hero Banners</strong> have their own isolated ratios and remain completely unaffected.
        </p>
      </div>
    </div>
  );
};
