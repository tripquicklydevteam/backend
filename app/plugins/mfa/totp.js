/**
 * RFC 4226 (HOTP) / RFC 6238 (TOTP) implementation — compatible with
 * Google Authenticator, Authy, 1Password, Microsoft Authenticator.
 * Dependency-free (node:crypto only).
 */
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/=+$/, '').replace(/\s/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateSecret(bytes = 20) {
  return base32Encode(crypto.randomBytes(bytes));
}

export function hotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}

export const currentStep = (period = 30, now = Date.now()) => Math.floor(now / 1000 / period);

/**
 * Verify a TOTP token within ±window steps.
 * @returns {number|null} the matching time-step (store it to prevent replay) or null
 */
export function verifyTotp(secretBase32, token, { window = 1, period = 30, digits = 6 } = {}) {
  const t = String(token || '').replace(/\s/g, '');
  if (!/^\d{6,8}$/.test(t)) return null;
  const step = currentStep(period);
  for (let i = -window; i <= window; i += 1) {
    const candidate = hotp(secretBase32, step + i, digits);
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(t.padStart(digits, '0').slice(-digits)))) return step + i;
  }
  return null;
}

export function keyUri({ secret, label, issuer, digits = 6, period = 30 }) {
  const l = encodeURIComponent(`${issuer}:${label}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(digits), period: String(period) });
  return `otpauth://totp/${l}?${params.toString()}`;
}
