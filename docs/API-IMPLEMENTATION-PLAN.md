# Customer Booking API & API Endpoint Management — Implementation and Acceptance Plan

Project: Trip Quickly Headless CMS (Node / Express / Sequelize / EJS)
Status: **approved 2026-11-29 — all six phases built and tested (269 automated checks). Waiting for your UAT run and sign-off (`docs/API-SECURITY-REVIEW.md`, section 5).**
Scope source: "Headless CMS – Customer Booking API Development & API Endpoint Management Plugin" (sections 1–9).

---

## 0. What already exists (inspection summary)

| Area | Existing implementation | How the plan uses it |
|---|---|---|
| Plugin architecture | `app/plugins/<name>/index.js` auto-discovered; `register`, `bootstrap`, `routes` (admin), `apiRoutes` + `apiMount` (public API), own models, nav, permission subjects | New plugin **API Endpoint Management** follows the same contract |
| API versioning | `ApiVersion` model + `versionService` (`/api/:version`, `default` / `latest` aliases, per-version content-type list, schema snapshot = field allow-list, per-version rate limit, deprecation / sunset headers); admin page **API Versions** | Kept as is; endpoint switches and field configurations are stored **per version** |
| Content API | `apiController` + `entryService.formatRows` (filters, sort, pagination, `populate`, `fields` top-level only) | Field-level configuration is applied inside `formatRows` (one place), so every content response follows it |
| Package booking | WooCommerce plugin: packages, prices, tiers, travel dates & seats, cart, checkout, coupons, installments, wallet, cancellation policy, reviews, waitlist (`/api/store/…`) | Reused unchanged; mounted under `/api/:version/…` and linked to the signed-in customer |
| Hotel booking | Hotel module: search, availability, quote, rate plans, stay packages, booking, Razorpay, cancellation, reviews (`/api/hotels/…`) | Reused unchanged; same mounting and customer linking |
| Coupons | `WcCoupon` + cart coupon apply / remove + hotel quote coupon | New validate endpoint calls the same validation function |
| Agents | Agents plugin: apply, agent code check, commissions (`/api/store/agents/…`) | Reused |
| Referrals | Referral plugin: programme, validate, apply, my referrals (`/api/store/referrals/…`) | Reused; "my referral" served from the customer account |
| Payments | Razorpay (orders, verify, webhook), installments, offline methods, refunds to wallet | Reused; payment history read from existing `WcPayment` / booking payments |
| Customers | `WcCustomer` (name, email, phone, `phoneE164`), linked to orders and hotel bookings | New `CustomerAccount` links to `WcCustomer` — no second customer record |
| Authentication | Admin users (sessions, MFA, password policy, reset); API JWT for admin users | Customers get a **separate** authentication system (own table, own tokens) |
| SMS | Notifications plugin: MSG91 Flow API, templates, test / live mode, daily limits | Production OTP provider = MSG91 through the same client |
| Security | API secret, CORS, rate limiters, audit log, encrypted secrets, trash (no hard deletes) | Reused; customer auth gets its own stricter limits |

Constraints carried over: `.env` files are edited by you (templates in `docs/ENVIRONMENTS.md` are updated by me); no data is deleted (Trash / paranoid models); secrets are never echoed; file deletions on your computer are done by you.

---

## 1. Target architecture

```
Website / App ──► /api/{version}/…  (API_SECRET header, customer Bearer token where needed)
                     │
                     ├─ Endpoint guard ── API Endpoint Management: is this endpoint enabled for this version?
                     ├─ Customer auth ─── access token → CustomerAccount (ownership checks)
                     ├─ Existing routers (store, hotels, referrals, agents, contact) — unchanged business logic
                     ├─ New customer routers (auth, profile, my bookings, payments, coupons, referral)
                     └─ Response shaper ─ field configuration (per version, per content type / per endpoint)
```

Addresses (example `v1`) — each module keeps its own prefix so paths never collide (e.g. the store and hotels both have `/waitlist`):

| Group | Address |
|---|---|
| Customer auth (Phase 2) | `/api/v1/customer/register`, `/register/verify`, `/login` (phone + password), `/login/otp` → `/login/verify` (phone + SMS code), `/otp/resend`, `/token/refresh`, `/logout`, `/password/forgot`, `/password/reset` |
| Customer profile & history (Phase 3) | `/api/v1/customer/me`, `/me/package-bookings`, `/me/hotel-bookings`, `/me/payments`, `/me/wallet`, `/me/coupons`, `/me/referral` |
| Packages, cart, checkout, orders, payments (WooCommerce) | `/api/v1/store/packages`, `/store/packages/{type}/{idOrSlug}`, `/store/cart…`, `/store/checkout`, `/store/orders/{key}…`, `/store/payments/razorpay/verify` |
| Hotels and hotel bookings | `/api/v1/hotels`, `/hotels/{idOrSlug}`, `/hotels/{idOrSlug}/availability`, `/hotels/quote`, `/hotels/bookings…` |
| Coupons (Phase 3) | `/api/v1/store/coupons/validate` |
| Agents / referrals / contact | `/api/v1/agents/…`, `/api/v1/referrals/…`, `/api/v1/contact` |
| Content types | `/api/v1/{plural}` (existing) |

Old addresses (`/api/store/…`, `/api/hotels/…`) keep working for backward compatibility and follow the same enable / disable switches.

No admin-dashboard APIs are added.

---

## 2. Phases

Each phase ends with a demo on your local server, the automated test suite, and your sign-off before the next phase starts. Every phase is committed separately so it can be reverted on its own.

### Phase 1 — Plugin foundation: API Endpoint Management (Super Admin only) — ✅ built 2026-11-29, 34 automated checks

Build:
- Plugin **API Endpoint Management** (`app/plugins/api-endpoint-management`), sidebar group with *Endpoints*, *Response fields*, *Documentation*, and links to the existing *API Versions* / *API Tokens*.
- Endpoint registry: every customer-facing endpoint declared once (method, path, group, auth, request / response description).
- Table `api_endpoint_settings` (version × endpoint → enabled, notes, updatedBy). Default: enabled.
- Guard on every customer-facing route: disabled → `404` with the standard error body (old and new addresses alike); unknown routes inside a section → `404`.
- Mount the existing store / hotel / referral / agent / contact routers under `/api/{version}/…`, old addresses unchanged.
- Super Admin only, enforced in the routes (not just hidden in the menu); every change in the Audit log.

Acceptance:
1. Admin, Editor and Author get `403` on every plugin page and form post, also when calling the URLs directly.
2. Super Admin sees every endpoint grouped by module, with version selector, status and last change.
3. Disabling an endpoint returns `404` within one request on both `/api/v1/…` and the old address; enabling restores it.
4. A setting for `v1` does not change `v2`.
5. Existing admin dashboard, existing API calls and the full existing test suite behave exactly as before.

### Phase 2 — Customer authentication with environment-controlled OTP — ✅ built 2026-11-29, 64 automated checks

Build:
- Models: `CustomerAccount` (phone E.164 unique, password hash (bcrypt), phone verified at, status, link to `WcCustomer`, token version, failed-login counter / lock), `CustomerOtp` (purpose, phone, code **hash** (HMAC-SHA256 with a server secret), expires at, attempts, resend-after, consumed at, IP), `CustomerSession` (refresh token **hash**, device, expires, revoked).
- Config (env, read once at start, documented in `docs/ENVIRONMENTS.md`):

  | Variable | Development default | Production |
  |---|---|---|
  | `CUSTOMER_OTP_REQUIRED` | `false` | must be `true` |
  | `CUSTOMER_OTP_PROVIDER` | `none` (or `log` = code printed to the server console) | `msg91` |
  | `CUSTOMER_OTP_LENGTH` | 6 | 6 |
  | `CUSTOMER_OTP_TTL_SECONDS` | 300 | 300 |
  | `CUSTOMER_OTP_RESEND_SECONDS` | 60 | 60 |
  | `CUSTOMER_OTP_MAX_ATTEMPTS` | 5 | 5 |
  | `CUSTOMER_OTP_MAX_PER_HOUR` | 5 per phone | 5 per phone |
  | `CUSTOMER_ACCESS_TOKEN_MINUTES` / `CUSTOMER_REFRESH_TOKEN_DAYS` | 15 / 30 | 15 / 30 |

- **Production lock:** the server refuses to start in Production when `CUSTOMER_OTP_REQUIRED` is not `true` or the provider is `none` / `log`. With OTP required, `register` never returns tokens — only `register/verify` does, after a correct code. Sign-in has two ways: phone + password (`login` → tokens) or phone + SMS code (`login/otp` → `login/verify` → tokens). No request field can skip the code of the SMS way.
- Flows: register (phone + password + name) → OTP → account active; login (phone + password) → OTP → tokens (Development without OTP: tokens directly); resend with cooldown; forgot / reset password by OTP; refresh-token rotation (reuse of an old refresh token revokes the session family); logout.
- Password rules from the existing password policy; constant-time comparisons; generic messages that do not reveal whether a phone is registered; rate limits per IP and per phone.
- Linking: a verified phone is linked to the existing `WcCustomer` with the same phone (created if missing), so past guest bookings with that phone appear in the account.
- As built: endpoints `/api/{version}/customer/auth/config`, `/register`, `/register/verify`, `/login`, `/login/otp`, `/login/verify`, `/otp/resend`, `/token/refresh`, `/password/forgot`, `/password/reset`, `/logout`, `/me` (registry section *customer*: switches, docs, Postman). Code in `app/plugins/api-endpoint-management/customer/`. Customer access tokens are accepted by the API secret check (`Authorization: Bearer` + `x-api-secret`), ready for Phase 3. Outside Production, MSG91 OTP SMS go only to the test numbers of Email & SMS settings.

Acceptance:
1. Development (`REQUIRED=false`): register and log in with phone + password, no SMS sent, tokens returned.
2. Production (`REQUIRED=true`): register / login without a valid OTP never returns a token — tested by calling every endpoint directly with forged fields.
3. Server does not start with Production + `REQUIRED=false` or provider `none`.
4. Expired code, wrong code (attempt counter, lock after max), resend before cooldown, more than the hourly limit → correct `4xx` with a clear message.
5. OTP codes, password hashes and refresh tokens are stored only as hashes and never appear in responses or logs.
6. Access token expires; refresh works once; reuse of a used refresh token revokes the session.

### Phase 3 — Customer APIs on the existing booking logic — ✅ built 2026-11-29, 54 automated checks

Build:
- Profile: view / update name, email, password change (old password), phone change (OTP on the new phone).
- My package bookings and hotel bookings (list, detail, status), cancellation preview and cancel (existing cancellation policy), payments / transaction history, wallet, applicable coupons (customer-specific and public active ones), my referral code and rewards.
- Package / hotel listing, details, availability; cart, checkout, hotel quote and booking; coupon validation; agent code; referral validate / apply; Razorpay verify; installment payment — all calling the existing services. A signed-in customer's checkout or hotel booking is linked to their account.
- **Ownership:** every `/me/…` query is filtered by the customer's own `WcCustomer` id; ids of other customers return `404`.
- **Duplicate protection:** `Idempotency-Key` header on checkout, hotel booking and payment verification (same key → same result, no second order / payment); database transactions around booking + payment writes (reusing the existing ones and adding where missing); Razorpay payment ids are unique.
- As built: `/api/{version}/customer/me` (PATCH), `/me/password`, `/me/phone` + `/verify`, `/me/package-bookings` (list, detail, cancellation, cancel, pay), `/me/hotel-bookings` (list, detail, cancellation, cancel), `/me/payments`, `/me/wallet`, `/me/coupons`, `/me/referral`, `/coupons/validate` — code in `customer/account.js`, all through the existing store / hotel / wallet / cancellation / referral services. Signed-in `POST /store/checkout` and `POST /hotels/bookings` link to the account and use its own wallet. Idempotency in `idempotency.js` (table `api_idempotency_keys`), applied by the endpoint guard to registry entries marked `idempotent`. Existing order / booking creation already runs in database transactions, and Razorpay confirmations were already safe to repeat (a payment id is recorded once), so no change was needed there. Coupons: only coupons chosen for the customer's email are listed — there is no "show publicly" flag, so general promo codes are checked one by one with `/coupons/validate` instead of being listed.

Acceptance:
1. A customer sees only their own bookings, payments and wallet; another customer's id → `404`.
2. Booking made while signed in appears in the history immediately; guest bookings with the same verified phone appear too.
3. Sending the same checkout / booking / verify request twice with one `Idempotency-Key` creates one order / booking / payment.
4. Cancellation follows the existing policy (same fee and refund as the admin and the old API).
5. Prices, seats, coupons, tiers, stay packages and wallet behave exactly as in the existing API (shared tests).

### Phase 4 — Field-level response configuration — ✅ built 2026-11-29, 45 automated checks

Build:
- Admin screen **Response fields** (per API version): choose a content type / single type or a booking module response, then tick fields in a tree:
  normal fields · components (nested, repeatable) · dynamic zones (per component) · media (choose which formats: url, alt, sizes) · relations (choose the related type's fields, nested up to a configurable depth, default 3) · cycles are detected.
- Stored as JSON per version × target (`api_field_configs`), validated against the live schema; fields removed from a schema are dropped from the config with a notice.
- Applied in one place: `entryService.formatRows` (content) and a response shaper on module endpoints (packages, hotels, bookings, profile). Configured relations are populated automatically; anything not ticked is never sent. Private fields (passwords, internal notes, admin-only fields) can never be ticked.
- Works with API Versions: a version snapshot still limits what can be ticked; new versions can copy the configuration of another version.
- As built: admin **API Endpoint Management → Response fields**; code `fields.js`, table `api_field_configs`. Content types use an allow-list applied in the content API (`apiController` → `useResponseFields`), loading configured relations fully (their own media, components and relations) to depth 3; module responses (packages, hotels, bookings, profile and other documented answers) use a hide-list applied by the endpoint guard — their tree comes from the documented response, because those answers are built by code, not by a schema. Ids, keys, tokens and status cannot be hidden; sign-in / token / cart / checkout / payment answers are not shaped. The relation itself (id only) may be ticked even where its fields would be a cycle. The content type has no relation from packages to hotels today, so acceptance 2 and 3 were checked with Hotel → categories (name) and Hotel → location → destination (name, code); the package price (acceptance 1) is a module field (*Package (list and details) → price*).

Acceptance:
1. Untick *Package Price* → the package endpoints stop returning it (list and detail), no code change.
2. Tick *Hotels* relation with *name, star rating, city* → package responses include hotels with exactly those three fields.
3. Two-level relation (package → hotel → hotel category name) works; a cycle cannot be configured.
4. Repeatable component and dynamic zone sub-fields can be included / excluded independently.
5. A `v1` configuration does not affect `v2`.

### Phase 5 — Live documentation and Postman downloads — ⏩ built early (2026-11-29); follows endpoint switches, customer APIs and response fields

Build (generated on each download from the registry + current switches + current field configuration — never static):
- **DOCX** (professional layout: overview, architecture, base URLs, versioning, auth & OTP, each module's endpoints with path / query params, required / optional fields, validation rules, examples, status codes, errors, headers, security notes). Written by the plugin itself (`docx.js`, Node zlib) — no extra npm package.
- **Markdown** — same content, developer layout, environment configuration section.
- **Postman Collection v2.1** — folders per module, variables `base_url`, `api_version`, `customer_phone`, `customer_password`, `access_token`, `refresh_token`, `customer_id`, `package_id`, `hotel_id`, `booking_id`, `coupon_code`, `referral_code`, `agent_id`, `payment_id` (+ `api_secret`, `cart_token`, `otp_code`); pre-request script adds `x-api-secret` and the Bearer token and refreshes an expired token; test scripts check status and save `access_token`, `refresh_token`, `customer_id`, `booking_id`, `payment_id`, etc.
- **Postman Environment** — same variables, secrets typed as secret, values empty.
- Download section in the plugin (Super Admin only), per API version; disabled endpoints and unticked fields are left out.

Acceptance:
1. Disable an endpoint or untick a field → the next download no longer contains it.
2. Postman: import both files, fill phone / password / secret, run *Register → Verify → Login → Book → My bookings → Cancel* end-to-end on the local server without editing any request.
3. DOCX opens cleanly in Word and Google Docs; Markdown renders on GitHub.

### Phase 6 — Hardening and final acceptance — ✅ built 2026-11-29, 21 automated checks · review: `docs/API-SECURITY-REVIEW.md`

- Security review: input validation on every endpoint, no admin / private fields in any response (automated scan of all example responses), rate limits, CORS, headers, audit log entries.
- Load sanity check on availability and checkout; transaction / idempotency tests under concurrent requests.
- Final regression of the admin dashboard and old API addresses.
- README sections and `docs/ENVIRONMENTS.md` updated.

Final acceptance = all phase criteria re-run on UAT with the UAT `.env`, plus your end-to-end run in Postman.

As built: leak scan of every customer answer and documented example, hostile-input tests on every customer call, limit / auth / CORS wiring checks, concurrency tests (same Idempotency-Key, same cart, same hotel booking, same refresh token, same SMS code — each at once). Fixed: simultaneous checkouts of one cart could create several orders (now one per cart at a time + serialised Idempotency-Key), simultaneous identical hotel bookings, no limit on the coupon check, CORS headers. Load test script `npm run loadtest` (`scripts/api-load-test.mjs`) for the local / UAT server; `TRUST_PROXY` added to the UAT / Production templates.

---

## 2b. API coverage scan (2026-11-29)

Every route served by the plugins (store 25, hotels 13, referrals 4, agents 2, contact 2) and by the core API is in the endpoint registry — so all are guarded, switchable, documented and in Postman (104 endpoints). The signed-in customer area was missing features the existing logic already supports; added (28 automated checks): review my package trip / hotel stay, my reviews (status + reply), wallet withdrawal without a key, use a friend's referral code, my waitlist (list, join with my details, leave). `GET /api/{version}` (API information) is now documented. Not added at the time because the logic did not exist yet: order / booking invoices (PDF), paying the rest of a hotel booking online after booking — both added since (see 2c).

Staff tools (same day): role permission *Customer sign-in accounts* — change a customer's password, share a one-time reset / set-password link (`/account/password`, or the website via `POST /customer/password/link/check` and `/password/link`).

## 2c. Invoices (PDF) and paying the rest of a hotel booking online (2026-11-29)

Both gaps named in 2b are now built on the existing logic (79 automated checks, regression unchanged):

- **Invoices (PDF)** for package orders (items, GST as CGST + SGST or IGST, TCS, the installment schedule with paid / due / overdue, payments with receipt numbers, refunds, balance, next payment) and hotel bookings (rooms × nights, stay packages, GST per slab, payments, refunds, cancellation charge, balance, policy). Numbers `INV/2026-27/0001` per Indian financial year, given once and kept (`wc_invoices`); optional separate hotel series. Business details, GSTIN, prefixes, footer and terms in WooCommerce → Settings → Invoices. The PDF writer is part of the app (no new package).
- **Pay the rest of a hotel booking online later** (Razorpay): whole balance or part, verify or webhook (recorded once), late / extra payments flagged for refund, switch in Hotel settings (`hotel_payment_orders`).
- **API:** `GET /store/orders/{key}/invoice`, `GET /hotels/bookings/{key}/invoice`, `POST /hotels/bookings/{key}/pay` (Idempotency-Key), `GET /customer/me/package-bookings/{ref}/invoice`, `GET /customer/me/hotel-bookings/{ref}/invoice`, `POST /customer/me/hotel-bookings/{ref}/pay` (Idempotency-Key). Order / booking answers add `invoice` and (hotels) `payOnline`. Registry 110 endpoints; the Markdown / Word / Postman downloads mark PDF answers (`curl -o`, Postman PDF example and test).
- **Admin:** *Invoice (PDF)* button on the order page and the hotel booking page (read permission, audit-logged).

## 2d. Totals add up: Subtotal − Discount + GST (+ TCS) = Total (2026-11-29)

With prices that include GST, the admin form showed *Subtotal ₹43,999 + GST ₹2,095.19 = Total ₹43,999*. Now every place shows the subtotal and discount **before GST** when the GST is inside the price (₹41,903.81 + ₹2,095.19 = ₹43,999), for packages and hotels: admin order / booking pages, New booking forms, emails, invoices (columns Price · Taxable value · GST · Amount), orders CSV and the API. API `totals` (cart, order, hotel quote, hotel booking, `/customer/me/…`): `subtotal`, `discount` before GST, plus `taxIncluded`, `subtotalInclTax`, `discountInclTax`; hotel quotes also `rooms`, `extras` and `stayPackages[].amountBeforeTax`; lines get `beforeTax`. Documented in the downloads (*Prices, tax and totals*). Nothing charged or stored changes (32 automated checks, regression unchanged).

## 2e. Every price shown as “Price ₹x + GST ₹y” (2026-11-29)

Pick lists (packages, hotels, travel dates, tiers, rate plans, stay packages), New booking form hints and line totals, order / hotel booking page lines, order emails and invoices (*Price excl. GST*) show each price before GST plus the GST. API: `{ price, tax, total, taxRate }` objects next to each price — `priceSplit`, `regularPriceSplit`, `fixedDates[].priceSplit`, `variants[].priceSplit`, `unitPriceSplit`, hotel `perNightSplit` / `totalSplit`, `availableStayPackages[].priceSplit`, `nightly[].totalSplit`; documented under *Prices, tax and totals*. Existing price fields are unchanged (26 automated checks).

## 2f. Every request POST with a JSON body (2026-11-29)

All 47 read endpoints (store, hotels, customer, referrals, agents, contact, core, content types, media, invoice PDFs) are served as POST with every path value and query parameter in the JSON body, e.g. `POST /store/orders/get { key }`, `POST /hotels/search { city, page }`, `POST /{plural}/list { filters, pagination, populate }`. Decided with you: GET keeps working (one switch for both); path values move into the body too; all sections included. Implemented as one layer in front of the API (`postAliases.js`) that hands the request to the existing GET handler — no business logic changed. Endpoints page, Markdown / Word docs and Postman show POST + JSON body (old GET noted). 52 automated checks; regression unchanged.

## 2g. Full check, fresh test database, documentation check (2026-11-29)

- **Code check:** every JS file parses; every import resolves to a real export (189 files); every API route of every plugin matches the endpoint registry and the reverse (store 26, hotels 15, customer 42, referrals 4, agents 2, contact 2); all 164 templates compile; full regression unchanged. Fixed: `scripts/build-api-docs.mjs` still pointed at the removed API Endpoint plugin (now `npm run docs:api`, built on the live generator); `docs/API.md`, `API.docx`, the Postman files and `openapi.json` were out of date (regenerated from the code).
- **Added (existing logic):** OpenAPI 3 download (admin + `docs/openapi.json`); dummy data for the newer sections (customer sign-in accounts for API testing, invoices + invoice details, hotel festival price, package time offer, waitlist, wallet withdrawal); `npm run reset:dummy` — Development-only fresh database (keeps logins, roles, settings, API setup; backup copy first) + dummy data.
- **Docs:** README (reset, dummy data, docs files, OpenAPI), ARCHITECTURE.md (current plugins, scripts, API request flow), env templates (`CUSTOMER_MAX_LOGIN_ATTEMPTS`, `CUSTOMER_LOCK_MINUTES`).

## 2h. Response fields for every collection type and every single type (2026-11-29)

- The **Response fields** picker now lists **all** content types in two groups, **Collection types** and **Single types** (with counts, sorted by name), not only the types the chosen API version serves. The default selection is the first collection type.
- A type the version does not serve (not in its content types, or added after the version's snapshot) is marked *not in this version*. Its fields can still be set: they are checked against the current schema and apply as soon as the type is added to the version. The page and the save message say so.
- Single types are shaped by the content API the same way as collection types (`GET/POST /api/:version/:singular`).
- Test `t152` (20 checks); regression unchanged.

## 2i. Switched-off endpoints that still answered (2026-12-04)

Reported: an endpoint switched off in the admin still answered in Postman. Checked end to end through the real routers and plugin loader (every endpoint × versioned address, POST read and old address, 229 addresses):
- **Fixed — API information** (`GET /api/{version}`, `POST /api/{version}/info/get`) ignored its switch (the guard skipped the `/` path).
- **Fixed — other server processes:** switches and response fields were cached in memory until restart in every process except the one that saved. Now kept 3 seconds, so every process on the same database follows a change.
- **Clearer:** 404 answers name the endpoint and version (`error.details`), answers at old addresses now also carry `X-API-Version`, and the Endpoints page has **Check an address** — paste a Postman / app address to see which endpoint and which version's switch applies (switches are per version; old addresses and `default` use the default version, `latest` the newest active one).
- Test `t153` (24 checks, all 229 addresses off → 404); regression unchanged.

## 3. Decisions (agreed 2026-11-29)

1. Customer identity: customer accounts are linked to the existing store customer (`WcCustomer`) by **verified phone**; past guest bookings with that phone appear in the account.
2. Production SMS provider: **MSG91** through the existing Notifications integration (an OTP template with its DLT id is created in MSG91).
3. Tokens: **15-minute access token + 30-day rotating refresh token**.
4. Old addresses (`/api/store`, `/api/hotels`, `/api/store/referrals`, `/api/store/agents`, `/api/contact`) keep working and follow the same endpoint switches (default API version).

## 4. Risks and how they are handled

| Risk | Handling |
|---|---|
| Breaking the admin dashboard or existing apps | No changes to existing business logic; old addresses kept; full regression each phase; each phase revertible |
| OTP bypass in Production | Enforced server-side in the auth service; start-up check; tests that call verify-less paths |
| SMS cost / abuse | Per-phone and per-IP limits, cooldown, max attempts, MSG91 daily limits from Notifications |
| Data leaks through field configuration | Private / admin fields cannot be selected; ownership filter on every `/me` query |
| Double bookings / payments | Idempotency keys, transactions, unique payment ids |
| Documentation going stale | Generated live from the registry and configuration on every download |
