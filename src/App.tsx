import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Hero } from './components/Hero';
import { HeaderNavigation } from './components/HeaderNavigation';
import { ProductPage } from './components/ProductPage';
import { ProductDetailPage } from './components/ProductDetailPage';
import { TermsPage } from './components/TermsPage';
import { OrderTrackingPage } from './components/OrderTrackingPage';
import { AdminDashboard } from './components/AdminDashboard';
import { CustomerAccountPage } from './components/CustomerAccountPage';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { Product, CartItem, CategoryItem, PromoCode, PromoSettings } from './types';
import { ALL_PRODUCTS, APPROVED_MALE_BANNER_URL, APPROVED_FEMALE_BANNER_URL } from './data/products';
import {
  subscribeProducts,
  seedInitialProductsIfEmpty,
  subscribeBanners,
  seedInitialBannersIfEmpty,
  getCanonicalBannersSync,
  getCanonicalProductsSync,
  seedInitialHomepageSectionsIfEmpty,
  subscribePromoSettings,
  getCanonicalPromoSettingsSync,
  seedInitialPromoSettingsIfEmpty
} from './services/firebaseService';
import { auth } from './firebase';
import {
  CustomerProfile,
  getActiveCustomer,
  purgeAdminFromStorage
} from './services/customerStorage';
import { getFeaturedHeroProduct } from './utils/storefrontCatalog';

const CART_STORAGE_KEY = 'panchu_cart_items';

const BULKY_CACHE_KEYS = [
  'panchu_canonical_products',
  'panchu_canonical_banners',
  'panchu_canonical_payment_settings'
];

function compactCartItemsForStorage(items: CartItem[], stripBase64Images: boolean = true): CartItem[] {
  return items.map((item) => {
    const p = item.product;
    const rawImg = typeof p?.image === 'string' ? p.image : '';
    const keepImg =
      rawImg && (!stripBase64Images || !rawImg.startsWith('data:image/')) ? rawImg : '';

    return {
      size: item.size,
      quantity: item.quantity,
      product: {
        id: p.id,
        productId: p.productId || p.id,
        name: p.name,
        price: p.price,
        MRP: p.MRP,
        originalPrice: p.originalPrice,
        priceDisplay: p.priceDisplay,
        description: '',
        category: p.category,
        gender: p.gender,
        typeLabel: p.typeLabel,
        image: keepImg,
        sizes: p.sizes,
        inStock: p.inStock
      }
    };
  });
}

// Helper to extract product ID from pathname or hash URL
function getProductIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path.startsWith('/product/')) {
    const id = decodeURIComponent(path.replace('/product/', '').trim());
    if (id) return id;
  }
  const hash = window.location.hash.replace(/\/+$/, '');
  if (hash.startsWith('#/product/')) {
    const id = decodeURIComponent(hash.replace('#/product/', '').trim());
    if (id) return id;
  }
  return null;
}

function isTermsUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const hash = window.location.hash.toLowerCase();
  return path === '/terms' || hash === '#terms' || hash.includes('contact') || hash.includes('privacy');
}

function isAdminUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const hash = window.location.hash.toLowerCase();
  return path === '/admin' || hash === '#admin' || hash.startsWith('#/admin') || hash.startsWith('#admin');
}

function isAccountUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const hash = window.location.hash.toLowerCase();
  return path === '/account' || hash === '#account' || hash.startsWith('#/account') || hash.startsWith('#account');
}

function isTrackOrderUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/track' ||
    path.startsWith('/track/') ||
    hash === '#track' ||
    hash.startsWith('#/track')
  );
}

export default function App() {
  const [products, setProducts] = useState<Product[]>(() => getCanonicalProductsSync());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeCustomer, setActiveCustomer] = useState<CustomerProfile | null>(() => getActiveCustomer());
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(() => isAdminUrl());
  const [isTermsOpen, setIsTermsOpen] = useState<boolean>(() => isTermsUrl());
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(() => isAccountUrl());
  const [isTrackOpen, setIsTrackOpen] = useState<boolean>(() => isTrackOrderUrl());

  const [activeProduct, setActiveProduct] = useState<Product | null>(() => {
    const id = getProductIdFromUrl();
    if (!id) return null;
    const initialProducts = getCanonicalProductsSync();
    return initialProducts.find(p => p.id === id || p.id.toLowerCase() === id.toLowerCase()) || null;
  });

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [banners, setBanners] = useState<{ male: string; female: string }>(() => getCanonicalBannersSync());

  // Store Promo Settings & Live applied promo
  const [promoSettings, setPromoSettings] = useState<PromoSettings>(() => getCanonicalPromoSettingsSync());
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);

  const catalogRef = useRef<HTMLDivElement>(null);
  const preloadedImagesRef = useRef<Set<string>>(new Set());

  // Auto-seed initial homepage section placements & promo settings if empty
  useEffect(() => {
    seedInitialHomepageSectionsIfEmpty().catch(err => {
      console.warn('Initial homepage sections check/seed:', err);
    });
    seedInitialPromoSettingsIfEmpty().catch(err => {
      console.warn('Initial promo settings check/seed:', err);
    });
  }, []);

  // Subscribe to real-time Promo Settings from Firestore
  useEffect(() => {
    const unsubscribe = subscribePromoSettings((live) => {
      setPromoSettings(live);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to real-time Firebase banners collection
  useEffect(() => {
    const unsubscribe = subscribeBanners((liveBanners) => {
      setBanners((prev) => {
        if (prev.male === liveBanners.male && prev.female === liveBanners.female) {
          return prev;
        }
        return {
          male: liveBanners.male,
          female: liveBanners.female
        };
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Subscribe to real-time Firebase products collection & auto-seed if empty
  useEffect(() => {
    // Seed initial products to Firestore if empty
    seedInitialProductsIfEmpty(ALL_PRODUCTS).catch(err => {
      console.warn('Initial product check/seed:', err);
    });

    const unsubscribe = subscribeProducts((liveProducts) => {
      if (liveProducts && liveProducts.length > 0) {
        setProducts(liveProducts);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Update active product and cart items when real-time Firestore products refresh
  useEffect(() => {
    if (activeProduct) {
      const updated = products.find(p => p.id === activeProduct.id);
      if (updated) {
        setActiveProduct(updated);
      }
    }
    if (products.length > 0) {
      setCartItems(prev => {
        if (prev.length === 0) return prev;
        let changed = false;
        const synced = prev.map(item => {
          const live = products.find(
            p => p.id === item.product.id || p.productId === item.product.id
          );
          if (live && live !== item.product) {
            changed = true;
            return { ...item, product: live };
          }
          return item;
        });
        return changed ? synced : prev;
      });
    }
  }, [products]);

  // Global Firebase Auth state listener (strictly for Admin / Owner)
  useEffect(() => {
    purgeAdminFromStorage();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribe();
  }, []);

  // Preload critical images first (Hero Banners & Active Product), then idle-preload other catalog images
  useEffect(() => {
    // 1. Critical immediate preloads (Hero Banners & Active/Featured Product)
    const priorityImages: string[] = [
      banners.male || APPROVED_MALE_BANNER_URL,
      banners.female || APPROVED_FEMALE_BANNER_URL
    ];

    if (activeProduct) {
      if (activeProduct.image) priorityImages.push(activeProduct.image);
      if (activeProduct.additionalImages) {
        activeProduct.additionalImages.forEach(img => {
          if (img) priorityImages.push(img);
        });
      }
    } else {
      // Preload the default featured / Most Selling products for male and female
      const defaultMale = getFeaturedHeroProduct(products, 'male');
      const defaultFemale = getFeaturedHeroProduct(products, 'female');
      if (defaultMale?.image) priorityImages.push(defaultMale.image);
      if (defaultFemale?.image) priorityImages.push(defaultFemale.image);
    }

    priorityImages.forEach(src => {
      if (src && !preloadedImagesRef.current.has(src)) {
        preloadedImagesRef.current.add(src);
        const img = new Image();
        img.src = src;
      }
    });

    // 2. Non-critical catalog images: preload progressively during browser idle time
    const remainingImages: string[] = [];
    products.forEach(p => {
      if (p.image && !preloadedImagesRef.current.has(p.image)) {
        remainingImages.push(p.image);
      }
    });

    if (remainingImages.length > 0) {
      const preloadRemaining = () => {
        remainingImages.slice(0, 12).forEach(src => {
          if (src && !preloadedImagesRef.current.has(src)) {
            preloadedImagesRef.current.add(src);
            const img = new Image();
            img.src = src;
          }
        });
      };

      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        (window as any).requestIdleCallback(preloadRemaining, { timeout: 2000 });
      } else {
        setTimeout(preloadRemaining, 1000);
      }
    }
  }, [activeProduct, products, banners]);

  // Sync cart items to localStorage cleanly without exceeding quota with large base64 image payloads
  useEffect(() => {
    const payload = JSON.stringify(compactCartItemsForStorage(cartItems, true));
    try {
      localStorage.setItem(CART_STORAGE_KEY, payload);
    } catch {
      try {
        BULKY_CACHE_KEYS.forEach((key) => localStorage.removeItem(key));
        localStorage.setItem(CART_STORAGE_KEY, payload);
      } catch (retryErr) {
        console.warn('Could not persist cart to localStorage:', retryErr);
      }
    }
  }, [cartItems]);

  const prevActiveProductRef = useRef<Product | null>(activeProduct);

  // Set manual scroll restoration to prevent browser from auto-jumping on popstate
  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  // Synchronous scroll positioning before paint
  useLayoutEffect(() => {
    const isReturningFromProduct = prevActiveProductRef.current !== null && activeProduct === null;
    prevActiveProductRef.current = activeProduct;

    if (activeProduct || isTermsOpen || isAdminOpen || isAccountOpen || isTrackOpen) {
      // Opening product detail, admin, terms, account, or track order: start at top of page
      window.scrollTo(0, 0);
    } else if (isReturningFromProduct) {
      // Returning from product page to homepage catalog: restore exact saved position
      const savedScroll = sessionStorage.getItem('panchu_homepage_scroll');
      if (savedScroll !== null) {
        const scrollY = parseInt(savedScroll, 10);
        window.scrollTo(0, scrollY);
        sessionStorage.removeItem('panchu_homepage_scroll');
      } else {
        window.scrollTo(0, 0);
      }
    } else {
      // Fresh initial page load or page refresh: ALWAYS start at very top (main hero banner)
      sessionStorage.removeItem('panchu_homepage_scroll');
      window.scrollTo(0, 0);
    }
  }, [activeProduct, isTermsOpen, isAdminOpen, isAccountOpen, isTrackOpen]);

  // Synchronize URL changes on back/forward browser buttons
  useEffect(() => {
    const handleUrlChange = () => {
      if (isAdminUrl()) {
        setIsAdminOpen(true);
        setIsAccountOpen(false);
        setIsTermsOpen(false);
        setIsTrackOpen(false);
        setActiveProduct(null);
        return;
      }
      setIsAdminOpen(false);

      if (isAccountUrl()) {
        setIsAccountOpen(true);
        setIsAdminOpen(false);
        setIsTermsOpen(false);
        setIsTrackOpen(false);
        setActiveProduct(null);
        return;
      }
      setIsAccountOpen(false);

      if (isTrackOrderUrl()) {
        setIsTrackOpen(true);
        setIsTermsOpen(false);
        setActiveProduct(null);
        return;
      }
      setIsTrackOpen(false);

      if (isTermsUrl()) {
        setIsTermsOpen(true);
        setActiveProduct(null);
        return;
      }
      setIsTermsOpen(false);

      const id = getProductIdFromUrl();
      if (id) {
        const found = products.find(p => p.id === id || p.id.toLowerCase() === id.toLowerCase());
        if (found) {
          setActiveProduct(found);
        }
      } else {
        setActiveProduct(null);
      }
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, [products]);

  // Select product and navigate to /product/:id on same page
  const handleSelectProduct = (product: Product) => {
    // Record current scroll position before leaving homepage
    if (!activeProduct) {
      sessionStorage.setItem('panchu_homepage_scroll', window.scrollY.toString());
    }
    const targetPath = '/product/' + product.id;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ productId: product.id }, '', targetPath);
    }
    setIsTermsOpen(false);
    setIsAdminOpen(false);
    setIsAccountOpen(false);
    setIsTrackOpen(false);
    setActiveProduct(product);
  };

  // Back to catalog / homepage
  const handleBackToCatalog = () => {
    if (window.location.pathname !== '/' || window.location.hash || window.location.search) {
      window.history.pushState(null, '', '/');
    }
    setIsTermsOpen(false);
    setIsAdminOpen(false);
    setIsAccountOpen(false);
    setIsTrackOpen(false);
    setActiveProduct(null);
  };

  const handleOpenTerms = (section?: string) => {
    const hash = section ? `#${section}` : '';
    if (window.location.pathname !== '/terms' || window.location.hash !== hash) {
      window.history.pushState(null, '', `/terms${hash}`);
    }
    setActiveProduct(null);
    setIsAdminOpen(false);
    setIsAccountOpen(false);
    setIsTrackOpen(false);
    setIsTermsOpen(true);
  };

  const handleOpenAdmin = () => {
    if (window.location.pathname !== '/admin') {
      window.history.pushState(null, '', '/admin');
    }
    setActiveProduct(null);
    setIsTermsOpen(false);
    setIsAccountOpen(false);
    setIsTrackOpen(false);
    setIsAdminOpen(true);
  };

  const handleOpenContact = () => {
    handleOpenTerms('contact');
  };

  const handleOpenPrivacy = () => {
    handleOpenTerms('privacy');
  };

  const handleOpenAccount = () => {
    if (window.location.pathname !== '/account') {
      window.history.pushState(null, '', '/account');
    }
    setActiveProduct(null);
    setIsTermsOpen(false);
    setIsAdminOpen(false);
    setIsTrackOpen(false);
    setIsAccountOpen(true);
  };

  const handleOpenTrackOrder = () => {
    if (window.location.pathname !== '/track') {
      window.history.pushState(null, '', '/track');
    }
    setActiveProduct(null);
    setIsTermsOpen(false);
    setIsAdminOpen(false);
    setIsAccountOpen(false);
    setIsTrackOpen(true);
  };

  // Scroll into view for catalog or return from product detail
  const handleScrollToCatalog = () => {
    if (activeProduct || isTermsOpen || isAdminOpen || isAccountOpen || isTrackOpen) {
      handleBackToCatalog();
    } else {
      catalogRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleGoToHero = () => {
    if (activeProduct || isTermsOpen || isAdminOpen || isAccountOpen || isTrackOpen) {
      handleBackToCatalog();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Cart operations - "Add to Cart" adds item silently WITHOUT opening cart/checkout
  const handleAddToCart = (product: Product, size: string, quantity: number) => {
    setCartItems(prev => {
      const existingIndex = prev.findIndex(
        item => item.product.id === product.id && item.size === size
      );

      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex].quantity += quantity;
        return updated;
      } else {
        return [...prev, { product, size, quantity }];
      }
    });
  };

  const handleUpdateQuantity = (productId: string, size: string, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveItem(productId, size);
      return;
    }

    setCartItems(prev =>
      prev.map(item =>
        item.product.id === productId && item.size === size
          ? { ...item, quantity }
          : item
      )
    );
  };

  const handleRemoveItem = (productId: string, size: string) => {
    setCartItems(prev =>
      prev.filter(item => !(item.product.id === productId && item.size === size))
    );
  };

  const handleBuyNow = (product: Product, size: string, quantity: number) => {
    handleAddToCart(product, size, quantity);
    setIsCartOpen(false);
    setIsCheckoutOpen(true);
  };

  const handleClearCart = () => {
    setCartItems([]);
    setAppliedPromo(null);
  };

  const totalCartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotal = cartItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  // Authoritative promo discount calculation
  const promoDiscountAmount = React.useMemo(() => {
    if (!appliedPromo || !promoSettings.cartPromoEnabled || cartSubtotal <= 0) return 0;
    if (appliedPromo.minOrderAmount && cartSubtotal < appliedPromo.minOrderAmount) return 0;

    let rawVal = 0;
    if (appliedPromo.discountType === 'percentage') {
      const pct = Math.max(0, Math.min(100, Number(appliedPromo.discountValue) || 0));
      rawVal = Math.round((cartSubtotal * pct) / 100);
    } else {
      rawVal = Math.max(0, Number(appliedPromo.discountValue) || 0);
    }

    return Math.min(cartSubtotal, Math.max(0, rawVal));
  }, [appliedPromo, promoSettings.cartPromoEnabled, cartSubtotal]);

  const heroImage = gender === 'male'
    ? (banners.male || APPROVED_MALE_BANNER_URL)
    : (banners.female || APPROVED_FEMALE_BANNER_URL);

  const alternateHeroImage = gender === 'male'
    ? (banners.female || APPROVED_FEMALE_BANNER_URL)
    : (banners.male || APPROVED_MALE_BANNER_URL);

  return (
    <div className={`w-full min-h-screen font-sans selection:bg-black selection:text-white transition-colors duration-300 ${
      theme === 'dark' ? 'bg-neutral-950 text-white' : 'bg-white text-stone-900'
    }`}>
      {/* Sticky Header Navigation (hidden on standalone auth/admin pages for immersive full-screen cloud view) */}
      {!isAdminOpen && !isAccountOpen && (
        <HeaderNavigation
          cartCount={totalCartCount}
          onOpenCart={() => setIsCartOpen(true)}
          onGoToHero={handleGoToHero}
          onScrollToCatalog={handleScrollToCatalog}
          onOpenAccount={handleOpenAccount}
          currentUser={currentUser}
          activeCustomer={activeCustomer}
          theme={theme}
          gender={gender}
          onThemeChange={setTheme}
          onGenderChange={setGender}
          isHeroVisible={false}
        />
      )}

      {/* Dedicated Admin / Owner Portal View */}
      {isAdminOpen && (
        <AdminDashboard
          onBack={handleBackToCatalog}
          onBackToStore={handleBackToCatalog}
          theme={theme}
        />
      )}

      {/* Dedicated Customer Account Page View (Matching Reference Cloud Design) */}
      {isAccountOpen && (
        <CustomerAccountPage
          onBackToStore={handleBackToCatalog}
          onCustomerSessionChange={setActiveCustomer}
          theme={theme}
        />
      )}

      {/* Dedicated Terms Page View */}
      {!isAdminOpen && !isAccountOpen && isTermsOpen && (
        <TermsPage
          onBack={handleBackToCatalog}
          theme={theme}
        />
      )}

      {/* Dedicated Order Tracking Page View */}
      {!isAdminOpen && !isAccountOpen && !isTermsOpen && isTrackOpen && (
        <OrderTrackingPage
          onBack={handleBackToCatalog}
          theme={theme}
          onOpenTerms={handleOpenTerms}
          onOpenContact={handleOpenContact}
          onOpenPrivacy={handleOpenPrivacy}
        />
      )}

      {/* Dedicated Product Detail View */}
      {!isAdminOpen && !isAccountOpen && !isTermsOpen && !isTrackOpen && activeProduct && (
        <ProductDetailPage
          product={activeProduct}
          products={products}
          onBack={handleBackToCatalog}
          onSelectProduct={handleSelectProduct}
          onAddToCart={handleAddToCart}
          onBuyNow={handleBuyNow}
          theme={theme}
          gender={gender}
          onOpenTerms={handleOpenTerms}
          onOpenContact={handleOpenContact}
          onOpenPrivacy={handleOpenPrivacy}
          onOpenAdmin={handleOpenAdmin}
          onOpenAccount={handleOpenAccount}
          onOpenTrackOrder={handleOpenTrackOrder}
        />
      )}

      {/* Main Homepage View (preserved in DOM to avoid back button banner flash) */}
      <div className={(activeProduct || isTermsOpen || isAdminOpen || isAccountOpen || isTrackOpen) ? 'hidden' : 'block'}>
        {/* Hero Section Banner */}
        <div className="relative">
          <Hero
            image={heroImage}
            alternateImage={alternateHeroImage}
            theme={theme}
            gender={gender}
            onThemeChange={setTheme}
            onGenderChange={setGender}
            onShopNow={handleScrollToCatalog}
          />
        </div>

        {/* Product Catalog Page Section */}
        <div ref={catalogRef}>
          <ProductPage
            products={products}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            onSelectProduct={handleSelectProduct}
            theme={theme}
            gender={gender}
            onOpenTerms={handleOpenTerms}
            onOpenContact={handleOpenContact}
            onOpenPrivacy={handleOpenPrivacy}
            onOpenAdmin={handleOpenAdmin}
            onOpenAccount={handleOpenAccount}
            onOpenTrackOrder={handleOpenTrackOrder}
          />
        </div>
      </div>

      {/* Slide-over Shopping Cart Drawer */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onCheckout={() => setIsCheckoutOpen(true)}
        appliedPromo={appliedPromo}
        discountAmount={promoDiscountAmount}
        promoSettings={promoSettings}
      />

      {/* Instant Checkout Modal with Promo Code Entry */}
      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        items={cartItems}
        onClearCart={handleClearCart}
        appliedPromo={appliedPromo}
        discountAmount={promoDiscountAmount}
        promoSettings={promoSettings}
        onClearPromo={() => setAppliedPromo(null)}
        onApplyPromo={(promo) => setAppliedPromo(promo)}
        theme={theme}
      />
    </div>
  );
}
