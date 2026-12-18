# Customer API — Security Review and Final Acceptance (Phase 6)

Date: 2026-11-29 · Scope: everything built in Phases 1–5 (API Endpoint Management, customer sign-in with OTP, customer APIs, response fields, live documentation) plus the store / hotel endpoints they wrap.

Automated checks for the API work: **269** (Phase 1: 34 · downloads: 16 + 35 · Phase 2: 64 · Phase 3: 54 · Phase 4: 45 · Phase 6: 21), all passing. The older project test suite is unchanged by this work (959 passing; its 28 known failures pre-date Phase 1).

---

## 1. Findings fixed in this phase

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **High** | The same checkout sent several times at the same moment (double-tap, app retry) could create **several orders from one cart** — with or without an `Idempotency-Key`. The store checkout had no protection against simultaneous submits (existing behaviour). | One checkout per cart at a time (`409` + `Retry-After` for the others); `Idempotency-Key` requests with the same key are also serialised (first runs, others `409`, a later retry gets the first answer). Tested: 6 simultaneous same-key checkouts → 1 order; 3 simultaneous same-cart checkouts → 1 order. |
| 2 | Medium | The same hotel booking sent twice at the same moment could create two bookings. | Identical booking requests in flight at the same time → `409` for the duplicates. Tested: 3 at once → 1 booking. |
| 3 | Medium | `POST /customer/coupons/validate` had no strict rate limit (coupon codes could be guessed). | Own limit: 60 checks per 15 minutes per IP. |
| 4 | Low | Browsers could not read `Retry-After`, `Idempotency-Key`, `Idempotent-Replayed` (CORS). | Added to the exposed headers (API, store and hotel routers). |

Multi-server note: the in-flight guards of fixes 1 and 2 work inside one Node process. When several API servers run behind a load balancer, the `Idempotency-Key` stays safe through the unique `key_hash` index, but a double-tap **without** a key can still reach two servers — send an `Idempotency-Key` from the website / app on checkout, hotel booking and payment calls (the Postman collection and the docs already do).

## 2. Review checklist

| Area | Result | Evidence |
|---|---|---|
| **No private / internal fields in answers** | ✅ | Live scan of every customer answer (sign-in, profile, bookings, payments, wallet, coupons, order and booking pages) and of every documented example for password / OTP / refresh hashes, salts, token version, lock counters, secrets, IPs, user agents, admin ids, provider refs: none. Response-field configuration can never add private fields (`fields.js`). |
| **Passwords, OTP codes, refresh tokens** | ✅ | bcrypt / HMAC-SHA256 / SHA-256 only; never returned or logged (`log` provider prints the code to the console in Development / UAT only — refused in Production). |
| **OTP enforcement in Production** | ✅ | Server refuses to start unless `CUSTOMER_OTP_REQUIRED=true` and `CUSTOMER_OTP_PROVIDER=msg91`; new numbers are verified by code before any token; sign-in is phone + password, or phone + SMS code (`/login/otp` → `/login/verify`, same answer for unknown numbers). |
| **Input validation** | ✅ | Hostile bodies on every customer call (wrong types, 10 000-char strings, `{$gt:…}` operators, `__proto__`, null) → `4xx`, never `500`, nothing changed. Query strings capped (page size ≤ 50), odd booking refs → `404`. Store / hotel endpoints keep their existing validation. |
| **Ownership** | ✅ | `/customer/me/…` is filtered by the customer's store customer + verified phone; another customer's id or number → `404` (Phase 3 tests). |
| **Enumeration** | ✅ | Register (with OTP), forgot password, change number and wrong phone / password give the same answer whether or not a number has an account; unknown phone takes the same time as a wrong password. |
| **Brute force** | ✅ | Strict limit on every sign-in / code / password / booking call (`AUTH_RATE_LIMIT_MAX` per 15 min per IP); OTP: 5 tries, 60 s resend, 5 codes per number per hour; account lock after 5 wrong passwords (15 min). |
| **Tokens** | ✅ | HS256 pinned, own signing key (a CMS user token cannot be used as a customer token), audience / issuer checked, 15-minute access; refresh rotation with re-use detection (simultaneous double refresh → at most one wins, sign-in ended). Password change / reset signs out everywhere. |
| **API secret** | ✅ | Required with customer tokens when `API_SECRET` is set (always in UAT / Production). |
| **Duplicate payments** | ✅ | `Idempotency-Key` on checkout, payment verify, pay-installment and hotel booking; Razorpay confirmations record a payment id once (existing). One SMS code used 3 times at once → one sign-in. |
| **Endpoint switches** | ✅ | Unknown address in a module → `404`; switched-off endpoint → `404` on new and old addresses. |
| **Admin side** | ✅ | Every API Endpoint Management page and form is Super Admin only, enforced on the server (`403` for other roles); all changes in the Audit log. |
| **Headers / CORS** | ✅ | `Cache-Control: no-store`, `nosniff`, rate-limit headers; browsers only from `CORS_ORIGINS`; error details hidden in UAT / Production. |
| **Old addresses** | ✅ | `/api/store/…`, `/api/hotels/…`, `/api/store/referrals/…`, `/api/store/agents/…`, `/api/contact` still work, follow the switches and send `Deprecation` / `Link`. |

## 3. Recommendations (not blocking)

1. **Behind a proxy / load balancer** set `TRUST_PROXY=true`, otherwise every visitor shares one IP for the rate limits.
2. **Send `Idempotency-Key`** from the website / app on every checkout, hotel booking and payment call (see the multi-server note above).
3. **Housekeeping:** `customer_otps`, `customer_sessions` and `api_idempotency_keys` only grow (nothing is deleted, as agreed). A monthly archive of rows older than 90 days keeps them small — ask before setting it up.
4. **MSG91 DLT template** for the OTP must be approved before UAT sign-in with codes works.
5. Keep `API_SECRET` on the website server / app back end where possible; never in public browser code.

## 4. Load and concurrency

In the test environment: 40 simultaneous "my bookings" reads and 25 simultaneous hotel quotes return identical answers; the concurrency cases of section 1 pass.

On a real server (database, network): **`npm run loadtest`** (`scripts/api-load-test.mjs`). It runs package list, hotel search, hotel availability and sign-in settings with N requests at C at a time (p50 / p95 / max, status codes), and with `--checkout` sends one cart's checkout 8 times at once with one `Idempotency-Key` (expects exactly one order). It refuses any server other than localhost unless `--allow-remote` is given — never run it against Production.

```bash
npm run loadtest -- --secret <API_SECRET> --hotel pine-view-resort
npm run loadtest -- --secret <API_SECRET> --checkout --package kerala-backwaters --date 2027-01-10   # creates 1 test order — cancel it afterwards
```

Guide values on a small server: p95 under ~300 ms for lists and availability at 20 at a time; 429s mean the rate limit worked (raise `RATE_LIMIT_MAX` only for the test or lower `--requests`).

## 4b. Invoices and hotel pay-later (added 2026-11-29)

- Invoice PDFs are served only with the secret order / booking key, or to the signed-in owner (`/customer/me/…`; someone else's booking answers `404`). They can be switched off for customers. Answers are `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`; the file name is built from the invoice and booking numbers only.
- Invoice numbers are given one at a time (in-process queue + unique index, retried on a clash); pending / failed bookings get no number. Rows are never deleted.
- `POST …/pay` (hotels) uses the strict limit and `Idempotency-Key`; the amount is checked against what is due (≥ ₹1). The Razorpay key secret is never in the answer. Verification checks the signature and that the Razorpay order belongs to that booking key; the checkout reply and the webhook are serialised per booking so a payment is recorded once. Money arriving after a cancellation is not counted (team alerted).

## 4c. Reads as POST + JSON body (added 2026-11-29)

- Keys, booking numbers and filters no longer travel in URLs (so they stay out of proxy / access logs and browser history) when apps use the POST form.
- A POST read is rewritten to the same GET request before any API router: same API-secret / token checks, endpoint switch, version, response fields and limits — it cannot reach anything the GET could not. Path values must be plain strings / numbers (objects → 422) and are URL-encoded into one path segment (`../` cannot change the address). A non-object body → 400. Real POST routes (checkout, create …) are never matched.

## 5. Final acceptance on UAT (your sign-off)

1. Set the UAT `.env.uat` from the UAT block in `docs/ENVIRONMENTS.md` (`CUSTOMER_OTP_*`, `CUSTOMER_OTP_SECRET`, MSG91 template id; your test mobile in Email & SMS settings → Test numbers). Restart: the new tables are created.
2. Admin: API Endpoint Management → API endpoints / Response fields / Documentation & Postman open for the Super Admin only.
3. Download the Postman collection + environment for v1; fill `api_secret`, `customer_phone`, `customer_password`.
4. Postman: Register → (SMS code into `otp_code`) Verify → Sign in → Verify → Checkout with the token → My package bookings → Cancel → My wallet; then a hotel booking → My hotel bookings.
5. Switch an endpoint off → `404`; tick / untick a response field → the answer and the next download change.
6. `npm run loadtest -- --allow-remote --base https://<uat-host> --secret … --checkout …` → "Result: OK"; cancel the test order.
7. Sign off — then Production: the Production block in `docs/ENVIRONMENTS.md`, MSG91 live template, `TRUST_PROXY` if behind a proxy.
