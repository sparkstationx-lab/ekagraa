import { useCallback, useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { CartItem, Category, Order, Product, Review } from './types';
import { apiRequest } from './lib/api';
import { updateSeoForPage } from './lib/format';
import { Header, type ActivePage } from './components/Header';
import { HomeView } from './components/HomeView';
import { ProductsView } from './components/ProductsView';
import { EditionDetailView } from './components/EditionDetailView';
import { PRODUCT_SHOWCASE_EDITIONS, type ShowcaseEditionItem } from './components/ProductEditionGallery';
import { QrCatalogPage } from './components/QrCatalogPage';
import { QrPaymentPage } from './components/QrPaymentPage';
import { PurchaseFormPage } from './components/PurchaseFormPage';
import { CatalogView } from './components/CatalogView';
import { ProductDetailView } from './components/ProductDetailView';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutView } from './components/CheckoutView';
import { InfoCenterView } from './components/TrackAndInfoViews';
import { Footer } from './components/Footer';
import { ThemeBackground } from './components/ThemeBackground';

const CART_STORAGE_KEY = 'kalendaria_cart_v1';
const WISHLIST_STORAGE_KEY = 'kalendaria_wishlist_v1';

function resolveInitialRoute(): { page: ActivePage; edition: ShowcaseEditionItem | null; qty: number } {
  try {
    const params = new URLSearchParams(window.location.search);
    const productParam = params.get('product');
    const matched = productParam
      ? PRODUCT_SHOWCASE_EDITIONS.find((e) => e.id === productParam) ?? null
      : null;
    const rawQty = Number(params.get('qty') || 1);
    const qty = Number.isFinite(rawQty) && rawQty >= 1 ? Math.min(100, Math.floor(rawQty)) : 1;
    const pageParam = params.get('page');

    if (pageParam === 'pay-qr' || pageParam === 'purchase-form') {
      return { page: pageParam, edition: matched, qty };
    }
    if (matched) {
      return { page: 'edition', edition: matched, qty };
    }
    if (pageParam === 'products' || pageParam === 'qr' || pageParam === 'info' || pageParam === 'catalog') {
      return { page: pageParam, edition: null, qty: 1 };
    }
  } catch {}
  return { page: 'home', edition: null, qty: 1 };
}

export default function App() {
  const [initialRoute] = useState(resolveInitialRoute);
  const [page, setPage] = useState<ActivePage>(initialRoute.page);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [infoTab, setInfoTab] = useState<string>('faq');

  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedEdition, setSelectedEdition] = useState<ShowcaseEditionItem | null>(initialRoute.edition);
  const [purchaseQty, setPurchaseQty] = useState<number>(initialRoute.qty);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);

  const [wishlist, setWishlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(WISHLIST_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const fetchStoreData = useCallback(async () => {
    try {
      const [catRes, prodRes, revRes] = await Promise.all([
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ reviews: Review[] }>('/api/reviews'),
      ]);
      setCategories(catRes.categories);
      setProducts(prodRes.products);
      setReviews(revRes.reviews);
    } catch (err) {
      console.error('Failed to load storefront data:', err);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    fetchStoreData();
  }, [fetchStoreData]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {}
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlist));
    } catch {}
  }, [wishlist]);

  // Sync browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const resolved = resolveInitialRoute();
      setPage(resolved.page);
      setSelectedEdition(resolved.edition);
      setPurchaseQty(resolved.qty);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Dynamic SEO per active page
  useEffect(() => {
    if (page === 'product' && selectedProduct) return; // handled by ProductDetailView
    if (page === 'edition' && selectedEdition) return; // handled by EditionDetailView
    const metaMap: Record<ActivePage, [string, string]> = {
      home: [
        'Ekagra — Fine Calendar Publishing & Online Store',
        'Make every month special with Ekagra. Create and order archival custom calendars online in India.',
      ],
      products: [
        'Products — Ekagra',
        'Browse all published calendar editions in the dedicated Ekagra products column.',
      ],
      edition: [
        '2027 Calendar Edition — Ekagra',
        'Archival 14-page 2027 devotional calendar edition printed in Gwalior.',
      ],
      qr: [
        'Scan Catalog QR Code — Ekagra',
        'Scan the Ekagra product QR code for 2027 calendar pricing and direct ordering.',
      ],
      'pay-qr': [
        'Scan and Continue to Pay — Ekagra',
        'Scan the Ekagra QR code and continue to your purchase.',
      ],
      'purchase-form': [
        'Complete Purchase — Ekagra',
        'Enter your name, delivery address, and phone number to send your order.',
      ],
      catalog: [
        'Calendar Store — Ekagra',
        'Browse published calendar editions available in the Ekagra online store.',
      ],
      product: ['Calendar Edition — Ekagra', 'Archival calendar edition printed in Gwalior.'],
      checkout: ['Secure Checkout — Ekagra', 'Pay via UPI, Google Pay, PhonePe, Paytm, Card, Net Banking, or COD.'],
      info: ['Customer Care, FAQ & Studio Contact — Ekagra', 'Frequently asked questions, shipping policy, and studio contact.'],
    };
    const [t, d] = metaMap[page];
    updateSeoForPage(t, d);
  }, [page, selectedProduct, selectedEdition]);

  const syncUrl = (nextUrl: string) => {
    try {
      window.history.pushState({}, '', nextUrl);
    } catch {}
  };

  const handleNavigate = (
    nextPage: ActivePage,
    params?: { category?: string; search?: string; infoTab?: string },
  ) => {
    if (params?.category !== undefined) setSelectedCategory(params.category);
    if (params?.search !== undefined) setSearchQuery(params.search);
    if (params?.infoTab !== undefined) setInfoTab(params.infoTab);
    setPage(nextPage);
    if (nextPage === 'home') syncUrl(window.location.pathname);
    else if (nextPage !== 'edition' && nextPage !== 'pay-qr' && nextPage !== 'purchase-form') {
      syncUrl(`${window.location.pathname}?page=${nextPage}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleScanAndPay = (edition: ShowcaseEditionItem, quantity: number) => {
    setSelectedEdition(edition);
    setPurchaseQty(quantity);
    setPage('pay-qr');
    syncUrl(
      `${window.location.pathname}?page=pay-qr&product=${encodeURIComponent(edition.id)}&qty=${quantity}`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleContinueToPurchaseForm = () => {
    setPage('purchase-form');
    const productQuery = selectedEdition ? `&product=${encodeURIComponent(selectedEdition.id)}` : '';
    syncUrl(`${window.location.pathname}?page=purchase-form${productQuery}&qty=${purchaseQty}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectEdition = (edition: ShowcaseEditionItem) => {
    setSelectedEdition(edition);
    setPage('edition');
    syncUrl(`${window.location.pathname}?product=${encodeURIComponent(edition.id)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectProduct = (product: Product) => {
    setSelectedProduct(product);
    setPage('product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addItemToCart = (newItem: CartItem, openDrawer = true) => {
    setCart((prev) => {
      const existing = prev.find(
        (it) =>
          it.productId === newItem.productId &&
          it.selectedSize === newItem.selectedSize &&
          it.selectedPaper === newItem.selectedPaper &&
          it.selectedDesign === newItem.selectedDesign &&
          !newItem.customConfig,
      );
      if (existing) {
        return prev.map((it) =>
          it.id === existing.id ? { ...it, quantity: it.quantity + newItem.quantity } : it,
        );
      }
      return [...prev, newItem];
    });
    if (openDrawer) {
      setCartOpen(true);
    }
    showToast(`Added "${newItem.name}" to your bag.`);
  };

  const handleQuickAdd = (product: Product) => {
    addItemToCart({
      id: `${product.id}-${Date.now()}`,
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: product.images[0],
      artworkVariant: product.artworkVariant,
      unitPrice: product.price,
      quantity: 1,
      selectedSize: product.sizes[0] || product.dimensions,
      selectedPaper: product.paperQualities[0] || '300 GSM Archival Matte',
      selectedDesign: product.designs[0]?.name || 'Standard',
    });
  };

  const handleDetailedAdd = (opts: {
    product: Product;
    quantity: number;
    selectedSize: string;
    selectedPaper: string;
    selectedDesign: string;
  }) => {
    addItemToCart({
      id: `${opts.product.id}-${Date.now()}`,
      productId: opts.product.id,
      slug: opts.product.slug,
      name: opts.product.name,
      image: opts.product.images[0],
      artworkVariant: opts.product.artworkVariant,
      unitPrice: opts.product.price,
      quantity: opts.quantity,
      selectedSize: opts.selectedSize,
      selectedPaper: opts.selectedPaper,
      selectedDesign: opts.selectedDesign,
    });
  };

  const handleBuyNow = (opts: {
    product: Product;
    quantity: number;
    selectedSize: string;
    selectedPaper: string;
    selectedDesign: string;
  }) => {
    addItemToCart(
      {
        id: `${opts.product.id}-${Date.now()}`,
        productId: opts.product.id,
        slug: opts.product.slug,
        name: opts.product.name,
        image: opts.product.images[0],
        artworkVariant: opts.product.artworkVariant,
        unitPrice: opts.product.price,
        quantity: opts.quantity,
        selectedSize: opts.selectedSize,
        selectedPaper: opts.selectedPaper,
        selectedDesign: opts.selectedDesign,
      },
      false,
    );
    setPage('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleWishlist = (productId: string) => {
    const exists = wishlist.includes(productId);
    const next = exists ? wishlist.filter((id) => id !== productId) : [...wishlist, productId];
    setWishlist(next);
    showToast(exists ? 'Removed from wishlist.' : 'Saved to your wishlist.');
  };

  const handleUpdateQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((it) => (it.id === itemId ? { ...it, quantity: it.quantity + delta } : it))
        .filter((it) => it.quantity > 0),
    );
  };

  const handleRemoveCartItem = (itemId: string) => {
    setCart((prev) => prev.filter((it) => it.id !== itemId));
  };

  const handleOrderSuccess = (_order: Order) => {
    setCart([]);
    fetchStoreData();
  };

  return (
    <div className="min-h-screen flex flex-col text-[#18181B] relative">
      <ThemeBackground />

      <div className="relative z-10 min-h-screen flex flex-col">
        <Header
          activePage={page}
          onNavigate={handleNavigate}
        />

        <main className="flex-1">
          {loadingCatalog ? (
            <div className="max-w-[1320px] mx-auto px-6 py-24 text-center">
              <div className="font-serif text-2xl text-[#18181B]">Preparing the Ekagra Press...</div>
            </div>
          ) : (
            <>
              {page === 'home' && (
                <HomeView
                  categories={categories}
                  products={products}
                  reviews={reviews}
                  wishlist={wishlist}
                  onNavigate={handleNavigate}
                  onSelectProduct={handleSelectProduct}
                  onSelectEdition={handleSelectEdition}
                  onQuickAdd={handleQuickAdd}
                  onToggleWishlist={handleToggleWishlist}
                />
              )}

              {page === 'products' && (
                <ProductsView
                  products={products}
                  wishlist={wishlist}
                  onNavigate={handleNavigate}
                  onSelectProduct={handleSelectProduct}
                  onSelectEdition={handleSelectEdition}
                  onQuickAdd={handleQuickAdd}
                  onToggleWishlist={handleToggleWishlist}
                />
              )}

              {page === 'edition' && selectedEdition && (
                <EditionDetailView
                  edition={selectedEdition}
                  onBack={() => handleNavigate('products')}
                  onSelectEdition={handleSelectEdition}
                  onScanAndPay={handleScanAndPay}
                  onNavigate={handleNavigate}
                />
              )}

              {page === 'pay-qr' && (
                <QrPaymentPage
                  edition={selectedEdition}
                  quantity={purchaseQty}
                  onBack={() =>
                    selectedEdition ? handleSelectEdition(selectedEdition) : handleNavigate('products')
                  }
                  onContinueToPurchase={handleContinueToPurchaseForm}
                />
              )}

              {page === 'purchase-form' && (
                <PurchaseFormPage
                  edition={selectedEdition}
                  quantity={purchaseQty}
                  onBack={() =>
                    selectedEdition
                      ? handleScanAndPay(selectedEdition, purchaseQty)
                      : handleNavigate('products')
                  }
                />
              )}

              {page === 'qr' && <QrCatalogPage onNavigate={handleNavigate} />}

            {page === 'catalog' && (
              <CatalogView
                categories={categories}
                products={products}
                initialCategory={selectedCategory}
                initialSearch={searchQuery}
                wishlist={wishlist}
                onCategoryChange={(slug) => setSelectedCategory(slug)}
                onSelectProduct={handleSelectProduct}
                onQuickAdd={handleQuickAdd}
                onToggleWishlist={handleToggleWishlist}
              />
            )}

            {page === 'product' && selectedProduct && (
              <ProductDetailView
                product={selectedProduct}
                relatedProducts={products.filter(
                  (p) => p.id !== selectedProduct.id && (p.categorySlug === selectedProduct.categorySlug || p.isBestSeller),
                )}
                isWished={wishlist.includes(selectedProduct.id)}
                userName={undefined}
                authToken={null}
                onBack={() => handleNavigate('catalog')}
                onSelectProduct={handleSelectProduct}
                onAddToCart={handleDetailedAdd}
                onBuyNow={handleBuyNow}
                onToggleWishlist={handleToggleWishlist}
                onProductUpdated={(updated) => {
                  setSelectedProduct(updated);
                  setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                }}
              />
            )}

            {page === 'checkout' && (
              <CheckoutView
                items={cart}
                user={null}
                authToken={null}
                onOrderSuccess={handleOrderSuccess}
                onBackToShop={() => handleNavigate('catalog', { category: 'all' })}
              />
            )}

            {page === 'info' && <InfoCenterView initialTab={infoTab} />}
          </>
        )}
        </main>

        <Footer categories={categories} onNavigate={handleNavigate} />
      </div>

      <CartDrawer
        open={cartOpen}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveCartItem}
        onCheckout={() => handleNavigate('checkout')}
        onBrowseCatalog={() => handleNavigate('catalog', { category: 'all' })}
      />

      {/* Subtle Bottom-Right Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 right-5 z-50 bg-[#18181B] text-white px-4 py-3 rounded-md shadow-lg text-xs font-medium flex items-center gap-2 no-print"
        >
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
