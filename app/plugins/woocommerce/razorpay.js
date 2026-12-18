/**
 * Razorpay gateway (cards, UPI, netbanking, wallets).
 * Flow: server creates a Razorpay order → app opens Razorpay Checkout →
 * app posts the payment id + signature back → we verify the HMAC signature.
 * The `payment.captured` / `order.paid` webhook is the safety net when the app closes early.
 */
import crypto from 'node:crypto';
import config from '../../config/index.js';

const API = 'https://api.razorpay.com/v1';

const authHeader = (keyId, keySecret) => `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

/**
 * Development / UAT must never take real money: live keys (rzp_live_…) are refused there
 * unless PAYMENTS_ALLOW_LIVE_KEYS=true. Production with test keys only warns (once).
 */
let warnedTestKey = false;
export function checkKeyForEnvironment(keyId) {
  const k = String(keyId || '');
  if (k.startsWith('rzp_live_') && !config.payments.allowLiveKeys) {
    throw new Error(`Live Razorpay keys are blocked in ${config.envInfo.label}. Use test keys (rzp_test_…) here, or set PAYMENTS_ALLOW_LIVE_KEYS=true.`);
  }
  if (k.startsWith('rzp_test_') && config.isProd && !warnedTestKey) {
    warnedTestKey = true;
    console.warn('[razorpay] Production is using TEST keys — customers cannot really pay. Switch to live keys in Payments settings.');
  }
}

async function call(path, { keyId, keySecret, method = 'POST', body } = {}) {
  if (!keyId || !keySecret) throw new Error('Razorpay is not configured (Key ID / Key secret missing).');
  checkKeyForEnvironment(keyId);
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: authHeader(keyId, keySecret), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Razorpay: ${data?.error?.description || res.statusText}`);
  return data;
}

const hmac = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
const safeEqualHex = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const razorpay = {
  /** Create a Razorpay order for `amountPaise` (integer, smallest currency unit). */
  createOrder({ keyId, keySecret, amountPaise, currency, receipt, notes }) {
    return call('/orders', { keyId, keySecret, body: { amount: amountPaise, currency, receipt: String(receipt).slice(0, 40), notes, payment_capture: 1 } });
  },

  /** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
  verifyPayment({ razorpayOrderId, razorpayPaymentId, signature, keySecret }) {
    if (!razorpayOrderId || !razorpayPaymentId || !signature || !keySecret) return false;
    return safeEqualHex(hmac(keySecret, `${razorpayOrderId}|${razorpayPaymentId}`), signature);
  },

  /** Webhook signature: HMAC_SHA256(raw body, webhook secret). */
  verifyWebhook({ rawBody, signature, webhookSecret }) {
    if (!rawBody || !signature || !webhookSecret) return false;
    return safeEqualHex(hmac(webhookSecret, rawBody), signature);
  },

  /**
   * Payment link (Razorpay hosts the page). notify: { sms, email } — Razorpay sends the link to the customer.
   * Paid → webhook `payment_link.paid` (payload.payment_link.entity.id + payload.payment.entity).
   */
  createPaymentLink({ keyId, keySecret, amountPaise, currency, description, referenceId, customer, notify, notes, expireBy }) {
    const body = { amount: amountPaise, currency, accept_partial: false, description, reference_id: referenceId, customer, notify, reminder_enable: true, notes };
    if (expireBy) body.expire_by = expireBy;
    return call('/payment_links', { keyId, keySecret, body });
  },

  refund({ keyId, keySecret, paymentId, amountPaise, notes }) {
    return call(`/payments/${encodeURIComponent(paymentId)}/refund`, { keyId, keySecret, body: { amount: amountPaise, notes } });
  },
};

export default razorpay;
