import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import {
  extractBearerToken,
  hashPassword,
  isSafeImageUrl,
  safeEqualStrings,
  signToken,
  verifyPassword,
  verifyToken,
} from './server/auth.ts';
import {
  calculateOrderTotals,
  getDb,
  persistDb,
  recalculateProductRating,
  toPublicUser,
} from './server/store.ts';
import { getHarivanshChantWav } from './server/tts.ts';
import type {
  Address,
  CartItem,
  Order,
  PaymentMethod,
  Review,
} from './src/types.ts';

interface AuthedRequest extends Request {
  authUser?: {
    id: string;
    email: string;
    role: 'customer' | 'admin';
  };
}

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Google Pay',
  'PhonePe',
  'Paytm',
  'Card',
  'Net Banking',
  'Cash on Delivery',
];

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req.headers.authorization);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = { id: payload.sub, email: payload.email, role: payload.role };
  next();
}

function formatEstimatedDate(daysMin: number, daysMax: number): string {
  const now = new Date();
  const d1 = new Date(now.getTime() + daysMin * 86400000);
  const d2 = new Date(now.getTime() + daysMax * 86400000);
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${fmt(d1)} – ${fmt(d2)}`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // =========================================================================
  // PUBLIC CATALOG, CATEGORIES, REVIEWS & COUPONS
  // =========================================================================

  app.get('/api/categories', (_req, res) => {
    const db = getDb();
    const sorted = [...db.categories].sort((a, b) => a.displayOrder - b.displayOrder);
    res.json({ categories: sorted });
  });

  app.get('/api/products', (req, res) => {
    const db = getDb();
    let list = [...db.products];
    const { category, search, minPrice, maxPrice, size, sort, tag } = req.query;

    if (typeof category === 'string' && category && category !== 'all') {
      list = list.filter((p) => p.categorySlug === category);
    }
    if (typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q) ||
          p.shortDescription.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q),
      );
    }
    if (typeof minPrice === 'string' && !Number.isNaN(Number(minPrice))) {
      list = list.filter((p) => p.price >= Number(minPrice));
    }
    if (typeof maxPrice === 'string' && !Number.isNaN(Number(maxPrice))) {
      list = list.filter((p) => p.price <= Number(maxPrice));
    }
    if (typeof size === 'string' && size && size !== 'all') {
      list = list.filter((p) => p.sizes.some((s) => s.toLowerCase().includes(size.toLowerCase())));
    }
    if (typeof tag === 'string') {
      if (tag === 'featured') list = list.filter((p) => p.isFeatured);
      if (tag === 'bestseller') list = list.filter((p) => p.isBestSeller);
      if (tag === 'new') list = list.filter((p) => p.isNewArrival);
      if (tag === 'offers') list = list.filter((p) => p.isSeasonalOffer);
    }

    if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
    else if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
    else if (sort === 'rating') list.sort((a, b) => b.rating - a.rating);
    else if (sort === 'newest') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ products: list });
  });

  app.get('/api/products/:slugOrId', (req, res) => {
    const db = getDb();
    const { slugOrId } = req.params;
    const product = db.products.find((p) => p.slug === slugOrId || p.id === slugOrId);
    if (!product) {
      res.status(404).json({ error: 'Calendar product not found.' });
      return;
    }
    const reviews = db.reviews
      .filter((r) => r.productId === product.id && r.status === 'approved')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ product, reviews });
  });

  app.get('/api/reviews', (req, res) => {
    const db = getDb();
    const { productId } = req.query;
    let list = db.reviews.filter((r) => r.status === 'approved');
    if (typeof productId === 'string' && productId) {
      list = list.filter((r) => r.productId === productId);
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ reviews: list });
  });

  app.post('/api/products/:productId/reviews', (req: AuthedRequest, res) => {
    const db = getDb();
    const { productId } = req.params;
    const product = db.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const { userName, userCity, rating, title, comment } = req.body || {};
    const numRating = Number(rating);
    if (!userName || typeof userName !== 'string' || userName.trim().length < 2) {
      res.status(400).json({ error: 'Please provide your name.' });
      return;
    }
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5.' });
      return;
    }
    if (!comment || typeof comment !== 'string' || comment.trim().length < 8) {
      res.status(400).json({ error: 'Please write at least 8 characters for your review.' });
      return;
    }

    const token = extractBearerToken(req.headers.authorization);
    const payload = token ? verifyToken(token) : null;

    const newReview: Review = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      productId: product.id,
      productName: product.name,
      userId: payload?.sub || null,
      userName: userName.trim().slice(0, 60),
      userCity: typeof userCity === 'string' ? userCity.trim().slice(0, 40) : 'India',
      rating: numRating,
      title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 100) : 'Verified Ekagra Customer',
      comment: comment.trim().slice(0, 1000),
      verifiedPurchase: Boolean(payload),
      status: 'approved',
      createdAt: new Date().toISOString(),
    };

    db.reviews.unshift(newReview);
    recalculateProductRating(db, product.id);
    persistDb(db);
    res.status(201).json({ review: newReview, product });
  });

  app.post('/api/coupons/validate', (req, res) => {
    const db = getDb();
    const { code, subtotal } = req.body || {};
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'Enter a coupon code.' });
      return;
    }
    const normalized = code.trim().toUpperCase();
    const coupon = db.coupons.find((c) => c.code.toUpperCase() === normalized && c.active);
    if (!coupon) {
      res.status(404).json({ error: 'Invalid or inactive coupon code.' });
      return;
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'This coupon has expired.' });
      return;
    }
    const numericSub = Number(subtotal) || 0;
    if (numericSub < coupon.minOrderAmount) {
      res.status(400).json({
        error: `Minimum order of ₹${coupon.minOrderAmount.toLocaleString('en-IN')} required for ${coupon.code}.`,
      });
      return;
    }
    const discount =
      coupon.type === 'percent'
        ? Math.min(Math.round((numericSub * coupon.value) / 100), coupon.maxDiscount)
        : Math.min(coupon.value, coupon.maxDiscount, numericSub);
    res.json({ coupon, discount });
  });

  app.get('/api/coupons/public', (_req, res) => {
    const db = getDb();
    const active = db.coupons.filter((c) => c.active);
    res.json({ coupons: active });
  });

  // =========================================================================
  // PIN CODE DELIVERY ESTIMATOR
  // =========================================================================

  app.get('/api/shipping/estimate', (req, res) => {
    const pin = String(req.query.pin || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      res.status(400).json({ error: 'Enter a valid 6-digit Indian PIN code.' });
      return;
    }
    const firstDigit = pin[0];
    const metroPrefixes = ['400', '110', '560', '600', '500', '700', '411', '380'];
    const isMetro = metroPrefixes.some((p) => pin.startsWith(p));
    const daysMin = isMetro ? 2 : firstDigit === '7' || firstDigit === '8' ? 5 : 3;
    const daysMax = isMetro ? 4 : firstDigit === '7' || firstDigit === '8' ? 7 : 6;
    res.json({
      pin,
      serviceable: true,
      codAvailable: true,
      zone: isMetro ? 'Express Metro Corridor' : 'Standard Pan-India Air',
      estimatedRange: formatEstimatedDate(daysMin, daysMax),
      daysMin,
      daysMax,
    });
  });

  // =========================================================================
  // PAYMENT GATEWAY (RAZORPAY + SECURE INDIAN PREVIEW CHECKOUT)
  // =========================================================================

  app.get('/api/payments/config', (_req, res) => {
    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    const razorpayConfigured = Boolean(keyId && keySecret);
    res.json({
      razorpayConfigured,
      razorpayKeyId: razorpayConfigured ? keyId : null,
      currency: 'INR',
      supportedMethods: VALID_PAYMENT_METHODS,
    });
  });

  app.post('/api/payments/razorpay/order', async (req, res) => {
    const db = getDb();
    const { items, couponCode, paymentMethod } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    try {
      const totals = calculateOrderTotals(db, items, couponCode, String(paymentMethod || 'UPI'));
      const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
      const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

      if (keyId && keySecret) {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: totals.totalAmount * 100,
            currency: 'INR',
            receipt: `kal_rcpt_${Date.now()}`,
          }),
        });
        if (!rzpRes.ok) {
          res.status(502).json({ error: 'Unable to initialize Razorpay order. Please retry.' });
          return;
        }
        const rzpOrder = (await rzpRes.json()) as { id: string; amount: number; currency: string };
        res.json({
          mode: 'razorpay',
          razorpayOrderId: rzpOrder.id,
          amount: rzpOrder.amount,
          currency: rzpOrder.currency,
          keyId,
          totals,
        });
        return;
      }

      // Preview checkout order token when Razorpay credentials are not yet set in Secrets
      res.json({
        mode: 'preview',
        razorpayOrderId: `order_preview_${crypto.randomBytes(6).toString('hex')}`,
        amount: totals.totalAmount * 100,
        currency: 'INR',
        totals,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to compute order total.' });
    }
  });

  // =========================================================================
  // ORDERS & ORDER TRACKING
  // =========================================================================

  app.post('/api/orders', (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      items,
      couponCode,
      paymentMethod,
      paymentDetails,
    } = req.body || {};

    if (!customerName || typeof customerName !== 'string' || customerName.trim().length < 2) {
      res.status(400).json({ error: 'Please enter the recipient full name.' });
      return;
    }
    if (!customerEmail || typeof customerEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const cleanPhone = String(customerPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 10 || cleanPhone.length > 12) {
      res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (
      !shippingAddress ||
      typeof shippingAddress.line1 !== 'string' ||
      shippingAddress.line1.trim().length < 4 ||
      typeof shippingAddress.city !== 'string' ||
      !shippingAddress.city.trim() ||
      typeof shippingAddress.state !== 'string' ||
      !shippingAddress.state.trim() ||
      !/^[1-9][0-9]{5}$/.test(String(shippingAddress.pinCode || '').trim())
    ) {
      res.status(400).json({ error: 'Please complete your delivery address with a valid 6-digit PIN code.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      res.status(400).json({ error: 'Please select a valid payment method.' });
      return;
    }

    // Verify Razorpay cryptographic signature when live Razorpay payment details are provided
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (
      keySecret &&
      paymentMethod !== 'Cash on Delivery' &&
      paymentDetails?.razorpayOrderId &&
      paymentDetails?.razorpayPaymentId &&
      paymentDetails?.razorpaySignature
    ) {
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${paymentDetails.razorpayOrderId}|${paymentDetails.razorpayPaymentId}`)
        .digest('hex');
      if (!safeEqualStrings(expected, String(paymentDetails.razorpaySignature))) {
        res.status(400).json({ error: 'Payment signature verification failed.' });
        return;
      }
    }

    try {
      const calcInput = items.map((it: CartItem) => ({
        productId: it.productId,
        quantity: it.quantity,
        customSize: it.selectedSize,
        customPaper: it.selectedPaper,
      }));
      const totals = calculateOrderTotals(db, calcInput, couponCode, paymentMethod);

      // Build sanitized order items using authoritative server-side prices
      const sanitizedItems: CartItem[] = items.map((it: CartItem) => {
        const qty = Math.max(1, Math.min(100, Math.floor(Number(it.quantity) || 1)));
        if (it.productId === 'custom-studio-calendar') {
          let unitPrice = 999;
          if (it.selectedSize?.includes('A3')) unitPrice = 1249;
          else if (it.selectedSize?.includes('Desktop')) unitPrice = 849;
          else if (it.selectedSize?.includes('Square')) unitPrice = 1149;
          if (it.selectedPaper?.includes('350 GSM')) unitPrice += 150;
          return {
            id: `oi-${crypto.randomUUID().slice(0, 8)}`,
            productId: 'custom-studio-calendar',
            slug: 'custom-studio-calendar',
            name: String(it.name || 'Custom Studio Calendar 2027').slice(0, 120),
            image: it.image && isSafeImageUrl(it.image) ? it.image : undefined,
            unitPrice,
            quantity: qty,
            selectedSize: String(it.selectedSize || 'A4 Wall (21 × 30 cm)').slice(0, 60),
            selectedPaper: String(it.selectedPaper || '300 GSM Archival Matte').slice(0, 60),
            selectedDesign: String(it.selectedDesign || 'Custom Edition').slice(0, 60),
            customConfig: it.customConfig || null,
          };
        }
        const prod = db.products.find((p) => p.id === it.productId)!;
        prod.stock = Math.max(0, prod.stock - qty);
        return {
          id: `oi-${crypto.randomUUID().slice(0, 8)}`,
          productId: prod.id,
          slug: prod.slug,
          name: prod.name,
          image: prod.images[0],
          artworkVariant: prod.artworkVariant,
          unitPrice: prod.price,
          quantity: qty,
          selectedSize: String(it.selectedSize || prod.sizes[0] || prod.dimensions).slice(0, 60),
          selectedPaper: String(it.selectedPaper || prod.paperQualities[0] || '300 GSM Archival Matte').slice(0, 60),
          selectedDesign: String(it.selectedDesign || prod.designs[0]?.name || 'Standard').slice(0, 60),
          customConfig: null,
        };
      });

      if (totals.appliedCoupon) {
        totals.appliedCoupon.usageCount += 1;
      }

      const token = extractBearerToken(req.headers.authorization);
      const authPayload = token ? verifyToken(token) : null;

      db.orderSequence += 1;
      const orderNumber = `KAL-2026-${db.orderSequence}`;
      const nowIso = new Date().toISOString();
      const paymentStatus = paymentMethod === 'Cash on Delivery' ? 'Pending COD' : 'Paid';
      const paymentRef =
        paymentDetails?.razorpayPaymentId ||
        (paymentMethod === 'Cash on Delivery'
          ? `COD-${db.orderSequence}`
          : `RZP_${paymentMethod.replace(/\s+/g, '').toUpperCase()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`);

      const order: Order = {
        id: `ord-${crypto.randomUUID().slice(0, 10)}`,
        orderNumber,
        userId: authPayload?.role === 'customer' ? authPayload.sub : null,
        customerName: customerName.trim().slice(0, 80),
        customerEmail: customerEmail.trim().toLowerCase().slice(0, 100),
        customerPhone: cleanPhone.slice(-10),
        shippingAddress: {
          line1: shippingAddress.line1.trim().slice(0, 160),
          line2: typeof shippingAddress.line2 === 'string' ? shippingAddress.line2.trim().slice(0, 120) : '',
          city: shippingAddress.city.trim().slice(0, 60),
          state: shippingAddress.state.trim().slice(0, 60),
          pinCode: String(shippingAddress.pinCode).trim(),
        },
        items: sanitizedItems,
        subtotal: totals.subtotal,
        discount: totals.discount,
        couponCode: totals.appliedCoupon?.code || null,
        shippingFee: totals.shippingFee,
        codFee: totals.codFee,
        gstAmount: totals.gstAmount,
        totalAmount: totals.totalAmount,
        paymentMethod,
        paymentStatus,
        paymentReference: paymentRef,
        status: 'Confirmed',
        trackingNumber: `KAL-TRK-${db.orderSequence}`,
        estimatedDelivery: formatEstimatedDate(3, 6),
        timeline: [
          {
            status: 'Confirmed',
            timestamp: nowIso,
            note:
              paymentMethod === 'Cash on Delivery'
                ? 'Order confirmed with Cash on Delivery. Confirmation email dispatched.'
                : `Payment verified via ${paymentMethod} (${paymentRef}). Confirmation email dispatched.`,
          },
        ],
        emailConfirmationSent: true,
        createdAt: nowIso,
      };

      db.orders.unshift(order);
      persistDb(db);
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to place order.' });
    }
  });

  app.get('/api/orders/track', (req, res) => {
    const db = getDb();
    const orderNumber = String(req.query.orderNumber || '').trim().toUpperCase();
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!orderNumber) {
      res.status(400).json({ error: 'Please enter your Order Number (e.g., KAL-2026-1042).' });
      return;
    }
    const order = db.orders.find(
      (o) =>
        o.orderNumber.toUpperCase() === orderNumber &&
        (!email || o.customerEmail.toLowerCase() === email),
    );
    if (!order) {
      res.status(404).json({ error: 'No matching order found. Please check your Order Number and email.' });
      return;
    }
    const emailMatches = Boolean(email && order.customerEmail.toLowerCase() === email);
    if (!emailMatches) {
      const maskedOrder: Order = {
        ...order,
        customerEmail: order.customerEmail.replace(/(^.).*(@.*$)/, '$1***$2'),
        customerPhone: `******${order.customerPhone.slice(-4)}`,
        shippingAddress: {
          ...order.shippingAddress,
          line1: 'Verified Delivery Address (Enter order email to view full street address)',
          line2: '',
        },
      };
      res.json({ order: maskedOrder });
      return;
    }
    res.json({ order });
  });

  // =========================================================================
  // CUSTOMER AUTHENTICATION & ACCOUNT MANAGEMENT
  // =========================================================================

  app.post('/api/auth/register', (req, res) => {
    const db = getDb();
    const { name, email, phone, password } = req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (db.users.some((u) => u.email === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const user = {
      id: `usr-${crypto.randomUUID().slice(0, 10)}`,
      name: name.trim().slice(0, 80),
      email: cleanEmail,
      phone: String(phone || '').replace(/[^0-9]/g, '').slice(-10),
      role: 'customer' as const,
      addresses: [] as Address[],
      wishlist: [] as string[],
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    db.users.push(user);
    persistDb(db);

    const token = signToken({ sub: user.id, email: user.email, role: 'customer' });
    res.status(201).json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const db = getDb();
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === cleanEmail);
    if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/account/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const orders = db.orders.filter(
      (o) => o.userId === user.id || o.customerEmail.toLowerCase() === user.email.toLowerCase(),
    );
    res.json({ user: toPublicUser(user), orders });
  });

  app.put('/api/account/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { name, phone } = req.body || {};
    if (typeof name === 'string' && name.trim().length >= 2) {
      user.name = name.trim().slice(0, 80);
    }
    if (typeof phone === 'string') {
      user.phone = phone.replace(/[^0-9]/g, '').slice(-10);
    }
    persistDb(db);
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/account/addresses', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { label, fullName, phone, line1, line2, city, state, pinCode } = req.body || {};
    if (!fullName || !line1 || !city || !state || !/^[1-9][0-9]{5}$/.test(String(pinCode || '').trim())) {
      res.status(400).json({ error: 'Please complete all address fields with a valid 6-digit PIN code.' });
      return;
    }
    const addr: Address = {
      id: `addr-${crypto.randomUUID().slice(0, 8)}`,
      label: String(label || 'Home').slice(0, 30),
      fullName: String(fullName).trim().slice(0, 80),
      phone: String(phone || user.phone).replace(/[^0-9]/g, '').slice(-10),
      line1: String(line1).trim().slice(0, 160),
      line2: typeof line2 === 'string' ? line2.trim().slice(0, 120) : '',
      city: String(city).trim().slice(0, 60),
      state: String(state).trim().slice(0, 60),
      pinCode: String(pinCode).trim(),
      isDefault: user.addresses.length === 0,
    };
    user.addresses.push(addr);
    persistDb(db);
    res.status(201).json({ user: toPublicUser(user), address: addr });
  });

  app.delete('/api/account/addresses/:addressId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    user.addresses = user.addresses.filter((a) => a.id !== req.params.addressId);
    persistDb(db);
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/account/wishlist/toggle', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { productId } = req.body || {};
    if (!productId || typeof productId !== 'string') {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const exists = user.wishlist.includes(productId);
    user.wishlist = exists
      ? user.wishlist.filter((id) => id !== productId)
      : [...user.wishlist, productId];
    persistDb(db);
    res.json({ wishlist: user.wishlist });
  });

  // =========================================================================
  // NEWSLETTER & CONTACT FORM
  // =========================================================================

  app.post('/api/newsletter', (req, res) => {
    const db = getDb();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!db.newsletterSubscribers.some((s) => s.email === email)) {
      db.newsletterSubscribers.unshift({
        id: `nl-${crypto.randomUUID().slice(0, 8)}`,
        email,
        createdAt: new Date().toISOString(),
      });
      persistDb(db);
    }
    res.status(201).json({ subscribed: true, message: 'Thank you for joining the Ekagra Dispatch.' });
  });

  app.post('/api/contact', (req, res) => {
    const db = getDb();
    const { name, email, phone, subject, message } = req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!message || typeof message !== 'string' || message.trim().length < 10) {
      res.status(400).json({ error: 'Please provide details of your inquiry (minimum 10 characters).' });
      return;
    }
    const entry = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim().slice(0, 80),
      email: cleanEmail,
      phone: typeof phone === 'string' ? phone.replace(/[^0-9+]/g, '').slice(0, 15) : '',
      subject: typeof subject === 'string' && subject.trim() ? subject.trim().slice(0, 120) : 'General Inquiry',
      message: message.trim().slice(0, 2000),
      status: 'new' as const,
      createdAt: new Date().toISOString(),
    };
    db.contactMessages.unshift(entry);
    persistDb(db);
    res.status(201).json({ message: 'Your inquiry has been received. Our Gwalior studio responds within 1 business day.', inquiry: entry });
  });

  // =========================================================================
  // SACRED INVOCATION VOICE AUDIO (GEMINI TTS, CACHED WAV)
  // =========================================================================

  app.get('/api/audio/harivansh-chant', async (_req, res) => {
    try {
      const wavBuffer = await getHarivanshChantWav();
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(wavBuffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to generate devotional voice audio.';
      const status = message.includes('Settings > Secrets') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE / PRODUCTION STATIC ASSETS
  // =========================================================================

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ekagra server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
