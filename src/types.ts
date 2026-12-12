export interface Category {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  imageUrl?: string;
  artworkVariant?: ArtworkVariant;
  displayOrder: number;
}

export type ArtworkVariant =
  | 'desk-minimal'
  | 'monthly-swiss'
  | 'monthly-pad'
  | 'yearly-chart'
  | 'yearly-linear'
  | 'business-slate'
  | 'motivational-stoic'
  | 'motivational-type'
  | 'festival-heritage'
  | 'festival-miniature';

export interface ProductDesignOption {
  name: string;
  hex: string;
}

export interface Product {
  id: string;
  slug: string;
  sku: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  shortDescription: string;
  description: string;
  price: number;
  compareAtPrice: number;
  dimensions: string;
  sizes: string[];
  paperQualities: string[];
  pageCount: number;
  designs: ProductDesignOption[];
  images: string[];
  artworkVariant?: ArtworkVariant;
  rating: number;
  reviewCount: number;
  stock: number;
  isFeatured: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isSeasonalOffer: boolean;
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  createdAt: string;
}

export interface Review {
  id: string;
  productId: string;
  productName: string;
  userId?: string | null;
  userName: string;
  userCity?: string;
  rating: number;
  title: string;
  comment: string;
  verifiedPurchase: boolean;
  status: 'approved' | 'pending' | 'hidden';
  createdAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  description: string;
  type: 'percent' | 'flat';
  value: number;
  minOrderAmount: number;
  maxDiscount: number;
  active: boolean;
  usageCount: number;
  expiresAt: string;
}

export interface ImportantDate {
  id: string;
  month: number; // 0-11
  day: number; // 1-31
  label: string;
  color: string;
}

export type CustomTemplateId = 'editorial' | 'classic' | 'executive' | 'heritage';

export interface CustomCalendarConfig {
  title: string;
  subtitle: string;
  template: CustomTemplateId;
  size: string;
  paperQuality: string;
  accentColor: string;
  fontFamily: 'serif' | 'sans' | 'mono';
  year: number;
  coverPhotoDataUrl?: string;
  monthPhotos: Record<number, string>;
  logoDataUrl?: string;
  importantDates: ImportantDate[];
}

export interface CartItem {
  id: string;
  productId: string;
  slug: string;
  name: string;
  image?: string;
  artworkVariant?: ArtworkVariant;
  unitPrice: number;
  quantity: number;
  selectedSize: string;
  selectedPaper: string;
  selectedDesign: string;
  customConfig?: CustomCalendarConfig | null;
}

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pinCode: string;
  isDefault?: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'customer' | 'admin';
  addresses: Address[];
  wishlist: string[];
  createdAt: string;
}

export type OrderStatus =
  | 'Confirmed'
  | 'In Production'
  | 'Quality Check'
  | 'Shipped'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled';

export type PaymentMethod =
  | 'UPI'
  | 'Google Pay'
  | 'PhonePe'
  | 'Paytm'
  | 'Card'
  | 'Net Banking'
  | 'Cash on Delivery';

export interface OrderTimelineEntry {
  status: string;
  timestamp: string;
  note: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    pinCode: string;
  };
  items: CartItem[];
  subtotal: number;
  discount: number;
  couponCode?: string | null;
  shippingFee: number;
  codFee: number;
  gstAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: 'Paid' | 'Pending COD' | 'Failed';
  paymentReference: string;
  status: OrderStatus;
  trackingNumber: string;
  estimatedDelivery: string;
  timeline: OrderTimelineEntry[];
  emailConfirmationSent: boolean;
  createdAt: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  status: 'new' | 'resolved';
  createdAt: string;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  createdAt: string;
}

export interface AdminAnalytics {
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  totalCustomers: number;
  lowStockProducts: Product[];
  monthlySales: { month: string; revenue: number; orders: number }[];
  categoryBreakdown: { category: string; revenue: number; units: number }[];
  bestSellers: {
    productId: string;
    name: string;
    categoryName: string;
    unitsSold: number;
    revenue: number;
    stock: number;
  }[];
  ordersByStatus: Record<string, number>;
}
