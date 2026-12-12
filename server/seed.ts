import type {
  Category,
  Coupon,
  Order,
  Product,
  Review,
} from '../src/types.ts';

export const IMG_HERO = '/src/assets/images/hero_calendar_editorial_1796902377290.jpg';
export const IMG_WALL = '/src/assets/images/product_wall_calendar_1796902378160.jpg';
export const IMG_DESK = '/src/assets/images/product_desk_calendar_1796902376165.jpg';
export const IMG_PHOTO = '/src/assets/images/product_photo_calendar_1796902379561.jpg';
export const IMG_NATURE = '/src/assets/images/product_nature_calendar_1796902378611.jpg';
export const IMG_CORPORATE = '/src/assets/images/product_corporate_calendar_1796902378220.jpg';

export const INITIAL_CATEGORIES: Category[] = [];

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_REVIEWS: Review[] = [];

export const INITIAL_COUPONS: Coupon[] = [
  {
    id: 'cpn-1',
    code: 'WELCOME15',
    description: '15% off on orders above ₹799 (up to ₹400 off)',
    type: 'percent',
    value: 15,
    minOrderAmount: 799,
    maxDiscount: 400,
    active: true,
    usageCount: 0,
    expiresAt: '2027-03-31',
  },
  {
    id: 'cpn-2',
    code: 'FESTIVE20',
    description: '20% off on seasonal & festival orders above ₹1,499 (up to ₹600 off)',
    type: 'percent',
    value: 20,
    minOrderAmount: 1499,
    maxDiscount: 600,
    active: true,
    usageCount: 0,
    expiresAt: '2027-02-28',
  },
  {
    id: 'cpn-3',
    code: 'CORP25',
    description: 'Flat ₹500 off on corporate & bulk orders above ₹2,500',
    type: 'flat',
    value: 500,
    minOrderAmount: 2500,
    maxDiscount: 500,
    active: true,
    usageCount: 0,
    expiresAt: '2027-06-30',
  },
];

export const INITIAL_ORDERS: Order[] = [];
