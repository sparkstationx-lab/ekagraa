import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AdminAnalytics,
  Category,
  ContactMessage,
  Coupon,
  NewsletterSubscriber,
  Order,
  Product,
  Review,
  UserProfile,
} from '../src/types.ts';
import {
  INITIAL_CATEGORIES,
  INITIAL_COUPONS,
  INITIAL_ORDERS,
  INITIAL_PRODUCTS,
  INITIAL_REVIEWS,
} from './seed.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface StoreDatabase {
  categories: Category[];
  products: Product[];
  reviews: Review[];
  coupons: Coupon[];
  orders: Order[];
  users: StoredUser[];
  contactMessages: ContactMessage[];
  newsletterSubscribers: NewsletterSubscriber[];
  adminCredentialHash: string | null;
  orderSequence: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.resolve(DATA_DIR, 'kalendaria-db.json');

function createInitialDb(): StoreDatabase {
  return {
    categories: structuredClone(INITIAL_CATEGORIES),
    products: structuredClone(INITIAL_PRODUCTS),
    reviews: structuredClone(INITIAL_REVIEWS),
    coupons: structuredClone(INITIAL_COUPONS),
    orders: structuredClone(INITIAL_ORDERS),
    users: [],
    contactMessages: [],
    newsletterSubscribers: [
      { id: 'nl-1', email: 'editorial.reader@example.in', createdAt: '2026-11-10T09:00:00Z' },
    ],
    adminCredentialHash: null,
    orderSequence: 1044,
  };
}

let dbCache: StoreDatabase | null = null;

export function getDb(): StoreDatabase {
  if (dbCache) return dbCache;
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreDatabase;
      if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.categories)) {
        dbCache = parsed;
        return dbCache;
      }
    }
  } catch (err) {
    console.error('[Store] Failed to load persisted DB, initializing fresh seed:', err);
  }
  dbCache = createInitialDb();
  persistDb(dbCache);
  return dbCache;
}

export function persistDb(db: StoreDatabase): void {
  dbCache = db;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = path.resolve(DATA_DIR, `kalendaria-db.${crypto.randomBytes(4).toString('hex')}.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.error('[Store] Failed to persist DB:', err);
  }
}

export function toPublicUser(user: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}

export function recalculateProductRating(db: StoreDatabase, productId: string): void {
  const product = db.products.find((p) => p.id === productId);
  if (!product) return;
  const approved = db.reviews.filter((r) => r.productId === productId && r.status === 'approved');
  if (approved.length === 0) return;
  const sum = approved.reduce((acc, r) => acc + r.rating, 0);
  product.rating = Number((sum / approved.length).toFixed(1));
  product.reviewCount = approved.length;
}

export function calculateOrderTotals(
  db: StoreDatabase,
  items: { productId: string; quantity: number; customSize?: string; customPaper?: string }[],
  couponCode: string | null | undefined,
  paymentMethod: string,
) {
  let subtotal = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.min(100, Math.floor(Number(item.quantity) || 1)));
    if (item.productId === 'custom-studio-calendar') {
      let base = 999;
      if (item.customSize?.includes('A3')) base = 1249;
      else if (item.customSize?.includes('Desktop')) base = 849;
      else if (item.customSize?.includes('Square')) base = 1149;
      if (item.customPaper?.includes('350 GSM')) base += 150;
      subtotal += base * qty;
    } else {
      const product = db.products.find((p) => p.id === item.productId);
      if (!product) {
        throw new Error(`Product not found: ${item.productId}`);
      }
      subtotal += product.price * qty;
    }
  }

  let discount = 0;
  let appliedCoupon: Coupon | null = null;
  if (couponCode && couponCode.trim()) {
    const normalized = couponCode.trim().toUpperCase();
    const coupon = db.coupons.find((c) => c.code.toUpperCase() === normalized && c.active);
    if (coupon) {
      const expired = coupon.expiresAt ? new Date(coupon.expiresAt).getTime() < Date.now() : false;
      if (!expired && subtotal >= coupon.minOrderAmount) {
        appliedCoupon = coupon;
        if (coupon.type === 'percent') {
          discount = Math.min(Math.round((subtotal * coupon.value) / 100), coupon.maxDiscount);
        } else {
          discount = Math.min(coupon.value, coupon.maxDiscount, subtotal);
        }
      }
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discount);
  const shippingFee = discountedSubtotal >= 999 || discountedSubtotal === 0 ? 0 : 79;
  const codFee = paymentMethod === 'Cash on Delivery' ? 49 : 0;
  const totalAmount = discountedSubtotal + shippingFee + codFee;
  // Prices are inclusive of 12% GST on printed stationery in India
  const gstAmount = Math.round((discountedSubtotal * 12) / 112);

  return {
    subtotal,
    discount,
    appliedCoupon,
    shippingFee,
    codFee,
    gstAmount,
    totalAmount,
  };
}

export function buildAdminAnalytics(db: StoreDatabase): AdminAnalytics {
  const validOrders = db.orders.filter((o) => o.status !== 'Cancelled');
  const totalRevenue = validOrders.reduce((acc, o) => acc + o.totalAmount, 0);
  const totalOrders = db.orders.length;
  const averageOrderValue = validOrders.length > 0 ? Math.round(totalRevenue / validOrders.length) : 0;
  const totalCustomers = Math.max(
    db.users.filter((u) => u.role === 'customer').length,
    new Set(db.orders.map((o) => o.customerEmail.toLowerCase())).size,
  );

  const lowStockProducts = db.products.filter((p) => p.stock <= 25).sort((a, b) => a.stock - b.stock);

  const ordersByStatus: Record<string, number> = {
    Confirmed: 0,
    'In Production': 0,
    'Quality Check': 0,
    Shipped: 0,
    'Out for Delivery': 0,
    Delivered: 0,
    Cancelled: 0,
  };
  for (const o of db.orders) {
    ordersByStatus[o.status] = (ordersByStatus[o.status] || 0) + 1;
  }

  // Monthly sales baseline + live orders
  const baselineMonths = [
    { key: '2026-07', month: 'Jul', revenue: 42800, orders: 26 },
    { key: '2026-08', month: 'Aug', revenue: 58400, orders: 34 },
    { key: '2026-09', month: 'Sep', revenue: 84200, orders: 51 },
    { key: '2026-10', month: 'Oct', revenue: 136500, orders: 78 },
    { key: '2026-11', month: 'Nov', revenue: 184900, orders: 109 },
    { key: '2026-12', month: 'Dec', revenue: 0, orders: 0 },
  ];

  const decOrders = validOrders.filter((o) => o.createdAt.startsWith('2026-12'));
  const decLiveRevenue = decOrders.reduce((acc, o) => acc + o.totalAmount, 0);
  const monthlySales = baselineMonths.map((m) =>
    m.key === '2026-12'
      ? { month: m.month, revenue: 142000 + decLiveRevenue, orders: 84 + decOrders.length }
      : { month: m.month, revenue: m.revenue, orders: m.orders },
  );

  const productSalesMap = new Map<
    string,
    { productId: string; name: string; categoryName: string; unitsSold: number; revenue: number; stock: number }
  >();
  const categoryMap = new Map<string, { category: string; revenue: number; units: number }>();

  for (const o of validOrders) {
    for (const item of o.items) {
      const prod = db.products.find((p) => p.id === item.productId);
      const catName = prod?.categoryName || 'Personalized Photo Calendars';
      const entry = productSalesMap.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        categoryName: catName,
        unitsSold: 0,
        revenue: 0,
        stock: prod?.stock ?? 99,
      };
      entry.unitsSold += item.quantity;
      entry.revenue += item.unitPrice * item.quantity;
      productSalesMap.set(item.productId, entry);

      const catEntry = categoryMap.get(catName) || { category: catName, revenue: 0, units: 0 };
      catEntry.revenue += item.unitPrice * item.quantity;
      catEntry.units += item.quantity;
      categoryMap.set(catName, catEntry);
    }
  }

  const bestSellers = Array.from(productSalesMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const categoryBreakdown = Array.from(categoryMap.values()).sort((a, b) => b.revenue - a.revenue);

  return {
    totalRevenue,
    totalOrders,
    averageOrderValue,
    totalCustomers,
    lowStockProducts,
    monthlySales,
    categoryBreakdown,
    bestSellers,
    ordersByStatus,
  };
}
