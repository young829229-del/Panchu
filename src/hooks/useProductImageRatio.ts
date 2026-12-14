import { useState, useEffect } from 'react';
import {
  subscribeProductImageRatio,
  getCanonicalProductImageRatioSync,
  seedInitialProductImageRatioIfEmpty,
  ProductImageRatioSettings
} from '../services/firebaseService';

export function useProductImageRatio(): ProductImageRatioSettings {
  const [ratio, setRatio] = useState<ProductImageRatioSettings>(getCanonicalProductImageRatioSync());

  useEffect(() => {
    seedInitialProductImageRatioIfEmpty().catch(() => {});
    const unsubscribe = subscribeProductImageRatio((settings) => {
      setRatio(settings);
    });
    return () => unsubscribe();
  }, []);

  return ratio;
}
