import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  Mail,
  Smartphone,
  Tag,
  Truck,
} from 'lucide-react';
import type { CartItem, Coupon, Order, PaymentMethod, UserProfile } from '../types';
import { INDIAN_STATES, downloadOrderInvoiceHtml, formatINR } from '../lib/format';
import { apiRequest } from '../lib/api';
import { CalendarVisual } from './CalendarVisual';

interface CheckoutViewProps {
  items: CartItem[];
  user: UserProfile | null;
  authToken: string | null;
  onOrderSuccess: (order: Order) => void;
  onBackToShop: () => void;
}

const PAYMENT_OPTIONS: {
  id: PaymentMethod;
  label: string;
  sub: string;
  group: 'upi' | 'card' | 'netbanking' | 'cod';
}[] = [
  { id: 'UPI', label: 'UPI ID / QR', sub: 'Instant verification via any UPI app', group: 'upi' },
  { id: 'Google Pay', label: 'Google Pay', sub: 'Fast one-tap UPI checkout', group: 'upi' },
  { id: 'PhonePe', label: 'PhonePe', sub: 'Instant PhonePe UPI payment', group: 'upi' },
  { id: 'Paytm', label: 'Paytm UPI', sub: 'Paytm UPI & linked bank accounts', group: 'upi' },
  { id: 'Card', label: 'Credit / Debit Card', sub: 'RuPay, Visa, Mastercard via Razorpay', group: 'card' },
  { id: 'Net Banking', label: 'Net Banking', sub: 'HDFC, ICICI, SBI, Axis, Kotak & 40+ banks', group: 'netbanking' },
  { id: 'Cash on Delivery', label: 'Cash on Delivery (COD)', sub: 'Pay at doorstep (+₹49 handling fee)', group: 'cod' },
];

const BANKS = ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank'];

export function CheckoutView({
  items,
  user,
  authToken,
  onOrderSuccess,
  onBackToShop,
}: CheckoutViewProps) {
  const defaultAddr = user?.addresses.find((a) => a.isDefault) || user?.addresses[0];

  const [customerName, setCustomerName] = useState(defaultAddr?.fullName || user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(defaultAddr?.phone || user?.phone || '');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [line1, setLine1] = useState(defaultAddr?.line1 || '');
  const [line2, setLine2] = useState(defaultAddr?.line2 || '');
  const [city, setCity] = useState(defaultAddr?.city || '');
  const [stateName, setStateName] = useState(defaultAddr?.state || 'Maharashtra');
  const [pinCode, setPinCode] = useState(defaultAddr?.pinCode || '');

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [publicCoupons, setPublicCoupons] = useState<Coupon[]>([]);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [upiId, setUpiId] = useState('');
  const [selectedBank, setSelectedBank] = useState(BANKS[0]);
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  useEffect(() => {
    apiRequest<{ coupons: Coupon[] }>('/api/coupons/public')
      .then((res) => setPublicCoupons(res.coupons))
      .catch(() => {});
    apiRequest<{ razorpayConfigured: boolean }>('/api/payments/config')
      .then((res) => setRazorpayConfigured(res.razorpayConfigured))
      .catch(() => {});
  }, []);

  const subtotal = items.reduce((acc, it) => acc + it.unitPrice * it.quantity, 0);
  const discount = appliedCoupon ? appliedCoupon.discount : 0;
  const discountedSub = Math.max(0, subtotal - discount);
  const shippingFee = discountedSub >= 999 || discountedSub === 0 ? 0 : 79;
  const codFee = paymentMethod === 'Cash on Delivery' ? 49 : 0;
  const gstAmount = Math.round((discountedSub * 12) / 112);
  const finalPayable = discountedSub + shippingFee + codFee;

  const applyCouponCode = async (codeToTry: string) => {
    setCouponError('');
    try {
      const res = await apiRequest<{ coupon: Coupon; discount: number }>('/api/coupons/validate', {
        method: 'POST',
        body: { code: codeToTry, subtotal },
      });
      setAppliedCoupon({ code: res.coupon.code, discount: res.discount });
      setCouponInput(res.coupon.code);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof Error ? err.message : 'Unable to apply coupon.');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (paymentMethod === 'UPI' && upiId.trim() && !upiId.includes('@')) {
      setError('Enter a valid UPI ID (for example: name@okhdfcbank).');
      return;
    }

    setSubmitting(true);
    try {
      let paymentDetails: Record<string, string> | undefined;

      if (paymentMethod !== 'Cash on Delivery') {
        const initRes = await apiRequest<{
          mode: 'razorpay' | 'preview';
          razorpayOrderId: string;
          amount: number;
          keyId?: string;
        }>('/api/payments/razorpay/order', {
          method: 'POST',
          body: {
            items: items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              customSize: i.selectedSize,
              customPaper: i.selectedPaper,
            })),
            couponCode: appliedCoupon?.code || null,
            paymentMethod,
          },
        });

        paymentDetails = {
          razorpayOrderId: initRes.razorpayOrderId,
          paymentChannel: paymentMethod === 'Net Banking' ? selectedBank : upiId || paymentMethod,
        };
      }

      const orderRes = await apiRequest<{ order: Order }>('/api/orders', {
        method: 'POST',
        token: authToken,
        body: {
          customerName,
          customerEmail,
          customerPhone,
          shippingAddress: {
            line1,
            line2,
            city,
            state: stateName,
            pinCode,
          },
          items,
          couponCode: appliedCoupon?.code || null,
          paymentMethod,
          paymentDetails,
        },
      });

      setCompletedOrder(orderRes.order);
      onOrderSuccess(orderRes.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete order.');
    } finally {
      setSubmitting(false);
    }
  };

  // Order Confirmation State
  if (completedOrder) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-7 sm:p-10 space-y-6">
          <div className="flex items-start gap-4">
            <CheckCircle2 className="w-9 h-9 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-mono font-semibold text-emerald-700">
                ORDER CONFIRMED · {completedOrder.orderNumber}
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#18181B] mt-1">
                Thank you, {completedOrder.customerName}
              </h1>
              <p className="text-sm text-[#52525B] mt-2">
                Your calendars are queued at our Gwalior print studio. Estimated delivery:{' '}
                <span className="font-semibold text-[#18181B]">{completedOrder.estimatedDelivery}</span>.
              </p>
            </div>
          </div>

          <div className="p-4 bg-[#FAFAF9] border border-[#E4E4E7] rounded-md flex items-start gap-3 text-xs text-[#52525B]">
            <Mail className="w-4 h-4 text-[#1E3A8A] shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-[#18181B]">Order Confirmation Sent: </span>
              A GST receipt for <span className="font-mono">{completedOrder.orderNumber}</span>{' '}
              has been prepared for <span className="font-medium text-[#18181B]">{completedOrder.customerEmail}</span>.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-[#18181B]">Delivery Address</div>
              <p className="text-[#52525B]">{completedOrder.shippingAddress.line1}</p>
              {completedOrder.shippingAddress.line2 && (
                <p className="text-[#52525B]">{completedOrder.shippingAddress.line2}</p>
              )}
              <p className="text-[#52525B]">
                {completedOrder.shippingAddress.city}, {completedOrder.shippingAddress.state} –{' '}
                {completedOrder.shippingAddress.pinCode}
              </p>
              <p className="text-[#52525B]">+91 {completedOrder.customerPhone}</p>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="font-semibold text-[#18181B]">Payment Summary</div>
              <p className="text-[#52525B]">Method: {completedOrder.paymentMethod}</p>
              <p className="text-[#52525B]">Status: {completedOrder.paymentStatus}</p>
              <p className="font-mono text-[#71717A]">Ref: {completedOrder.paymentReference}</p>
              <p className="font-mono text-base font-semibold text-[#18181B] pt-1">
                Total: {formatINR(completedOrder.totalAmount)}
              </p>
            </div>
          </div>

          <div className="border-t border-[#E4E4E7] pt-5 space-y-2.5">
            {completedOrder.items.map((it) => (
              <div key={it.id} className="flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium text-[#18181B]">{it.name}</span>
                  <span className="text-xs text-[#71717A] ml-2">× {it.quantity}</span>
                </div>
                <span className="font-mono tabular-nums text-[#18181B]">
                  {formatINR(it.unitPrice * it.quantity)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => downloadOrderInvoiceHtml(completedOrder)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#18181B] hover:bg-[#1E3A8A] rounded-md transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download GST Invoice</span>
            </button>
            <button
              type="button"
              onClick={onBackToShop}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#52525B] hover:text-[#18181B]"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-3xl font-semibold text-[#18181B]">Your bag is empty</h1>
        <p className="text-sm text-[#52525B] mt-2">Add a calendar to your bag before checking out.</p>
        <button
          type="button"
          onClick={onBackToShop}
          className="mt-6 px-6 py-3 text-xs font-semibold text-white bg-[#18181B] hover:bg-[#1E3A8A] rounded-md"
        >
          Browse Calendars
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button
        type="button"
        onClick={onBackToShop}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#52525B] hover:text-[#18181B] mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Return to Store</span>
      </button>

      <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#18181B] mb-8">
        Secure Checkout
      </h1>

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Delivery & Payment */}
        <div className="lg:col-span-7 space-y-6">
          {/* Saved Address Quick Fill */}
          {user && user.addresses.length > 0 && (
            <div className="bg-white border border-[#E4E4E7] rounded-lg p-5">
              <div className="text-xs font-semibold text-[#18181B] mb-3">Saved Delivery Addresses</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {user.addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setCustomerName(addr.fullName);
                      setCustomerPhone(addr.phone);
                      setLine1(addr.line1);
                      setLine2(addr.line2 || '');
                      setCity(addr.city);
                      setStateName(addr.state);
                      setPinCode(addr.pinCode);
                    }}
                    className="p-3 text-left text-xs border border-[#E4E4E7] hover:border-[#18181B] rounded-md transition-colors"
                  >
                    <div className="font-semibold text-[#18181B]">{addr.label} · {addr.fullName}</div>
                    <div className="text-[#52525B] mt-0.5 truncate">
                      {addr.line1}, {addr.city} – {addr.pinCode}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1. Customer & Delivery Address */}
          <div className="bg-white border border-[#E4E4E7] rounded-lg p-6 space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-[#18181B]">
              1. Delivery Information
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#52525B] mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Recipient full name"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52525B] mb-1">Mobile Number (+91) *</label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="10-digit Indian mobile"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md font-mono focus:outline-none focus:border-[#18181B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52525B] mb-1">Email Address *</label>
              <input
                type="email"
                required
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="For order confirmation & GST invoice"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52525B] mb-1">
                Flat / House No., Building, Street *
              </label>
              <input
                type="text"
                required
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                placeholder="e.g., 402 Lotus Residency, Linking Road"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52525B] mb-1">
                Landmark / Area (Optional)
              </label>
              <input
                type="text"
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
                placeholder="Near park, metro station, etc."
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#52525B] mb-1">City *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Mumbai"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52525B] mb-1">State *</label>
                <select
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[#D4D4D8] rounded-md bg-white focus:outline-none focus:border-[#18181B]"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52525B] mb-1">PIN Code *</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="400001"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D4D4D8] rounded-md font-mono focus:outline-none focus:border-[#18181B]"
                />
              </div>
            </div>
          </div>

          {/* 2. Indian Payment Gateway Options */}
          <div className="bg-white border border-[#E4E4E7] rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-semibold text-[#18181B]">
                2. Payment Method
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-[#52525B]">
                <Lock className="w-3.5 h-3.5 text-[#1E3A8A]" />
                {razorpayConfigured ? 'Razorpay Live' : 'Razorpay Checkout'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PAYMENT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMethod(opt.id)}
                  className={`p-3.5 text-left rounded-md border transition-colors ${
                    paymentMethod === opt.id
                      ? 'border-[#1E3A8A] bg-[#1E3A8A]/5'
                      : 'border-[#E4E4E7] hover:border-[#A1A1AA]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#18181B]">{opt.label}</span>
                    {opt.group === 'upi' && <Smartphone className="w-4 h-4 text-[#1E3A8A]" />}
                    {opt.group === 'card' && <CreditCard className="w-4 h-4 text-[#1E3A8A]" />}
                    {opt.group === 'netbanking' && <Building2 className="w-4 h-4 text-[#1E3A8A]" />}
                    {opt.group === 'cod' && <Truck className="w-4 h-4 text-[#1E3A8A]" />}
                  </div>
                  <p className="text-[11px] text-[#71717A] mt-1">{opt.sub}</p>
                </button>
              ))}
            </div>

            {/* Contextual Payment Details (Never stores raw card details) */}
            {(paymentMethod === 'UPI' ||
              paymentMethod === 'Google Pay' ||
              paymentMethod === 'PhonePe' ||
              paymentMethod === 'Paytm') && (
              <div className="p-4 bg-[#FAFAF9] border border-[#E4E4E7] rounded-md space-y-2">
                <label className="block text-xs font-semibold text-[#18181B]">
                  {paymentMethod === 'UPI' ? 'Enter your UPI ID' : `${paymentMethod} Linked UPI ID (Optional)`}
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@okhdfcbank or mobile@ybl"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
                />
                <p className="text-[11px] text-[#71717A]">
                  Zero convenience fee on UPI, Google Pay, PhonePe, and Paytm.
                </p>
              </div>
            )}

            {paymentMethod === 'Card' && (
              <div className="p-4 bg-[#FAFAF9] border border-[#E4E4E7] rounded-md text-xs text-[#52525B] space-y-1">
                <p className="font-semibold text-[#18181B]">Tokenized Razorpay Card Processing</p>
                <p>
                  For your security, Ekagra never collects or stores card numbers or CVV on our
                  servers. Card payments are processed directly via PCI-DSS compliant Razorpay
                  tokenization.
                </p>
              </div>
            )}

            {paymentMethod === 'Net Banking' && (
              <div className="p-4 bg-[#FAFAF9] border border-[#E4E4E7] rounded-md space-y-2">
                <label className="block text-xs font-semibold text-[#18181B]">Select Bank</label>
                <select
                  value={selectedBank}
                  onChange={(e) => setSelectedBank(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D4D8] rounded-md"
                >
                  {BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Right: Order Summary & Coupons */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 bg-white border border-[#E4E4E7] rounded-lg p-6 space-y-5">
          <h2 className="font-serif text-2xl font-semibold text-[#18181B]">Order Summary</h2>

          <div className="divide-y divide-[#F4F4F5] max-h-64 overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.id} className="py-3 flex gap-3">
                <div className="w-14 h-14 rounded overflow-hidden bg-[#EFEFF1] shrink-0">
                  <CalendarVisual
                    imageUrl={item.image}
                    artworkVariant={item.artworkVariant}
                    alt={item.name}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#18181B] truncate">{item.name}</div>
                  <div className="text-[11px] text-[#71717A] truncate">
                    {item.selectedSize} · Qty {item.quantity}
                  </div>
                </div>
                <div className="font-mono text-xs font-semibold tabular-nums text-[#18181B]">
                  {formatINR(item.unitPrice * item.quantity)}
                </div>
              </div>
            ))}
          </div>

          {/* Discount Coupon Box */}
          <div className="pt-4 border-t border-[#E4E4E7] space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18181B]">
              <Tag className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>Discount Coupon</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Enter code (e.g. WELCOME15)"
                className="flex-1 px-3 py-2 text-xs font-mono uppercase border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#18181B]"
              />
              <button
                type="button"
                onClick={() => applyCouponCode(couponInput)}
                className="px-4 py-2 text-xs font-semibold bg-[#18181B] text-white hover:bg-[#1E3A8A] rounded-md transition-colors"
              >
                Apply
              </button>
            </div>
            {appliedCoupon && (
              <div className="flex items-center justify-between text-xs text-emerald-700">
                <span>
                  Applied <strong className="font-mono">{appliedCoupon.code}</strong> (−
                  {formatINR(appliedCoupon.discount)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                  }}
                  className="underline text-[#71717A]"
                >
                  Remove
                </button>
              </div>
            )}
            {couponError && <p className="text-xs text-rose-600">{couponError}</p>}

            {publicCoupons.length > 0 && !appliedCoupon && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {publicCoupons.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => applyCouponCode(c.code)}
                    className="px-2.5 py-1 text-[11px] font-mono bg-[#F4F4F5] hover:bg-[#E4E4E7] text-[#18181B] rounded transition-colors"
                    title={c.description}
                  >
                    Use {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="pt-4 border-t border-[#E4E4E7] space-y-2 text-sm">
            <div className="flex justify-between text-[#52525B]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums text-[#18181B]">{formatINR(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Coupon Discount</span>
                <span className="font-mono tabular-nums">−{formatINR(discount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#52525B]">
              <span>Shipping</span>
              <span className="font-mono tabular-nums text-[#18181B]">
                {shippingFee === 0 ? 'Free' : formatINR(shippingFee)}
              </span>
            </div>
            {codFee > 0 && (
              <div className="flex justify-between text-[#52525B]">
                <span>COD Handling Fee</span>
                <span className="font-mono tabular-nums text-[#18181B]">{formatINR(codFee)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-[#71717A]">
              <span>Included GST (12%)</span>
              <span className="font-mono tabular-nums">{formatINR(gstAmount)}</span>
            </div>
            <div className="flex justify-between text-lg font-semibold text-[#18181B] pt-3 border-t border-[#E4E4E7]">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums">{formatINR(finalPayable)}</span>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 px-5 text-sm font-semibold text-white bg-[#18181B] hover:bg-[#1E3A8A] rounded-md transition-colors disabled:opacity-60"
          >
            {submitting
              ? 'Processing Secure Order...'
              : paymentMethod === 'Cash on Delivery'
                ? `Place COD Order · ${formatINR(finalPayable)}`
                : `Pay ${formatINR(finalPayable)} via ${paymentMethod}`}
          </button>
        </div>
      </form>
    </div>
  );
}
