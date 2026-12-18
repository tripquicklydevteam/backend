/**
 * Idempotency-Key — duplicate protection for checkout, hotel booking and payment calls (endpoints marked
 * `idempotent: true` in the registry; applied by the endpoint guard, also on the old addresses).
 *
 *   Same key + same request, first one finished OK  → the stored answer is sent again (header Idempotent-Replayed: true);
 *                                                      no second order, booking or payment is made.
 *   Same key + same request, first one still running → 409 (Retry-After: 2).
 *   Same key + a different request                  → 422.
 *   First one failed (4xx / 5xx)                     → the key can be used again (the client fixes the request and retries).
 * The header is optional; without it a call behaves as before. Keys live 24 hours and belong to the caller
 * (the Authorization header and Cart-Token), so one caller can never receive another caller's answer.
 */
import { HttpError } from '../../services/errors.js';
import { sha256 } from '../../services/crypto.js';

const TTL_MS = 24 * 3600_000;
const KEY_RE = /^[A-Za-z0-9_\-:.]{8,200}$/;

/** Stable JSON (sorted keys) so the same body always gives the same hash. */
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function createIdempotency({ models, now = () => new Date() }) {
  const { ApiIdempotencyKey } = models;
  // Requests with the same key that arrive at the same moment: the first one runs, the others get 409 at once
  // (in this server process; across several servers the unique key_hash index does the same).
  const inflight = new Set();
  const busy = (res) => { res.set('Retry-After', '2'); return new HttpError(409, 'A request with this Idempotency-Key is still being processed. Try again in a moment.'); };

  return {
    async handle(req, res, next, ep) {
      const raw = req.get?.('idempotency-key') ?? req.headers?.['idempotency-key'];
      if (raw === undefined || raw === '') return next();
      const key = String(raw).trim();
      if (!KEY_RE.test(key)) throw new HttpError(400, 'Idempotency-Key must be 8–200 letters, digits, - _ : or . (a UUID is ideal).');
      const caller = sha256(`${req.get?.('authorization') || ''}|${req.get?.('cart-token') || req.query?.cart_token || ''}`);
      const keyHash = sha256(`${ep.id}|${caller}|${key}`);
      const requestHash = sha256(`${req.method} ${req.originalUrl?.split('?')[0] || req.path}|${stable(req.body || {})}`);
      const t = now();
      if (inflight.has(keyHash)) throw busy(res);
      inflight.add(keyHash);
      let released = false;
      const release = () => { if (!released) { released = true; inflight.delete(keyHash); } };
      try {
        return await this.run(req, res, next, { ep, key, keyHash, requestHash, t, release });
      } catch (e) { release(); throw e; }
    },

    async run(req, res, next, { ep, key, keyHash, requestHash, t, release }) {
      let row = await ApiIdempotencyKey.findOne({ where: { keyHash } });
      if (row && new Date(row.expiresAt) > t && row.status !== 'failed') {
        if (row.requestHash !== requestHash) throw new HttpError(422, 'This Idempotency-Key was already used for a different request. Use a new key for a new request.');
        if (row.status === 'processing') { res.set('Retry-After', '2'); throw new HttpError(409, 'A request with this Idempotency-Key is still being processed. Try again in a moment.'); }
        res.set('Idempotent-Replayed', 'true');
        release();
        return res.status(row.statusCode || 200).json(JSON.parse(row.response || 'null'));
      }
      const fresh = { endpointId: ep.id, requestHash, status: 'processing', statusCode: null, response: null, expiresAt: new Date(t.getTime() + TTL_MS) };
      if (row) {
        // Expired or failed earlier: start again (only if nobody else took it in the meantime).
        const [n] = await ApiIdempotencyKey.update(fresh, { where: { id: row.id, status: row.status, requestHash: row.requestHash } });
        if (!n) throw busy(res);
      } else {
        try { row = await ApiIdempotencyKey.create({ keyHash, ...fresh }); } catch {
          throw busy(res); // unique key_hash: a parallel request (another server) with the same key won
        }
      }
      const id = row.id;
      // Store the answer before it is sent, so a retry right after it sees "done".
      const json = res.json.bind(res);
      let saved = false;
      res.json = (body) => {
        if (saved) return json(body);
        saved = true;
        const code = res.statusCode || 200;
        const text = JSON.stringify(body ?? null);
        const ok = code >= 200 && code < 300 && text.length <= 60_000; // TEXT column (MySQL 64 KB)
        ApiIdempotencyKey.update(ok ? { status: 'done', statusCode: code, response: text } : { status: 'failed', statusCode: code, response: null }, { where: { id } })
          .catch(() => ApiIdempotencyKey.update({ status: 'failed' }, { where: { id } }).catch(() => {}))
          .finally(() => { release(); json(body); });
        return res;
      };
      // Answer sent another way (or the connection dropped): the key may be used again.
      res.on?.('close', () => { release(); if (!saved) ApiIdempotencyKey.update({ status: 'failed' }, { where: { id, status: 'processing' } }).catch(() => {}); });
      res.set('Idempotency-Key', key);
      return next();
    },
  };
}

export default createIdempotency;
