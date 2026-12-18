# Trip Quickly CMS

A headless CMS for the **Trip Quickly** project built on Node.js 24, Express 5 and Sequelize 6, with a server-rendered MVC admin panel.

- **Content-Type Builder** in the style of Strapi 5. You can build collection types, single types and reusable components with 19 field types, including a Strapi-style **Dynamic zone** (page-builder blocks). Changes create or alter prefixed tables at runtime and publish REST endpoints straight away, with no restart.
- **Versioned REST API** (`/api/v1`, `/api/v2` and so on) that you manage from the admin panel. You can deprecate versions, add sunset headers, freeze a version's schema, set rate limits per version, and choose which content types each version exposes.
- **Security:** Helmet CSP, CORS, rate limiting, CSRF, bcrypt, JWT in HTTP-only cookies, an API-secret header, and scoped API tokens with expiry, IP allowlists and usage logs.
- **RBAC** with the roles Super Admin, Admin, Editor, Author and Authenticated Public. Permissions are set per content type and system feature, and can be limited to entries the user owns.
- **Media library** with drag-and-drop upload, folders, search, alt text and captions, automatic WebP thumbnails, and an asset picker inside every editor.
- **Admin UX:** search with Cmd/Ctrl+K, light, dark and system modes, and a theme customiser that saves to the database and is applied through CSS variables.
- **Plugins:** MFA (TOTP), Audit Log, Error Log, Content History and Password Policy.

For the design (prefixing, schema engine, ER diagram, plugin contract) see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Setup and verification

### 1. Prerequisites
- **Node.js 24.x** (`node -v`)
- One database:
  - **SQLite**, the default with no setup. `sqlite3` is an optional dependency and ships prebuilt binaries for Windows, macOS and Linux.
  - **MySQL 8+ / MariaDB 10.5+**, or
  - **PostgreSQL 13+**

### 2. Install
```bash
cd D:\TripQuickly\website\backend
npm install
```
> `sharp` (thumbnails) and `sqlite3` are optional. If either fails to install, the CMS still runs. Without sharp, image thumbnails fall back to the original file. Without sqlite3, you need MySQL or PostgreSQL.

### 3. Configure
```bash
copy .env.example .env        # Windows (cmd / PowerShell)
cp .env.example .env          # macOS / Linux
```
Edit `.env`. These are the keys that matter most:

| Key | Purpose |
|---|---|
| `DB_DIALECT` | `sqlite` \| `mysql` \| `postgres` |
| `DB_TABLE_PREFIX` | Prefix for **every** table (default `tq_`) |
| `JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `API_TOKEN_SALT` | Long random strings (required in production) |
| `API_SECRET` | If set, every `/api` call must send `x-api-secret` or a Bearer credential |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | First Super Admin |

Generate secrets with:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

For MySQL, create the database first:
```sql
CREATE DATABASE trip_quickly CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 4. Seed
```bash
npm run seed          # idempotent: safe to re-run
npm run seed:fresh    # DROPS every prefixed table, then seeds from scratch
```
Seeding creates:
- the five roles and their default permissions
- the Super Admin
- the theme and settings
- API `v1` (the default version)
- the components `shared.seo`, `shared.faq-item`, `travel.itinerary-day` and `travel.pricing-tier`
- the **Page** and **Blog** collection types (tables `tq_pages` and `tq_blogs`)
- a stricter password policy for Super Admins
- sample content

With `AUTO_SEED=true`, an empty database is also seeded automatically the first time you run `npm start`.

### 5. Run
```bash
npm run dev     # node --watch (restarts on file changes)
npm start       # production
```
Open **http://localhost:1337/admin** and sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

> **First sign-in:** MFA is mandatory for Super Admin and Admin by default. Scan the QR code with Google Authenticator or Authy, then **save the backup codes**. You can change which roles must use MFA under *Plugins → MFA → Configure*.

### 6. Verify the dynamic API
```bash
npm run smoke                       # runs automated checks against the running server
```

Manual checks with **curl** (macOS/Linux/Git Bash). If `API_SECRET` is empty, leave out the `-H "x-api-secret: …"` header:
```bash
curl http://localhost:1337/api
curl -H "x-api-secret: $API_SECRET" http://localhost:1337/api/v1
curl -H "x-api-secret: $API_SECRET" "http://localhost:1337/api/v1/pages?sort=title:asc"
curl -H "x-api-secret: $API_SECRET" http://localhost:1337/api/v1/pages/home
curl -H "x-api-secret: $API_SECRET" "http://localhost:1337/api/v1/blogs?filters[title][\$contains]=Monsoon&populate=*"
curl -i -H "x-api-secret: $API_SECRET" http://localhost:1337/api/latest/blogs
```

**PowerShell:**
```powershell
$h = @{ "x-api-secret" = $env:API_SECRET }
Invoke-RestMethod http://localhost:1337/api/v1/pages -Headers $h
Invoke-RestMethod "http://localhost:1337/api/v1/blogs?populate=*&pagination[pageSize]=10" -Headers $h
```

**Writing with an API token.** Create one under *API Tokens → Create token → Full access*:
```bash
TOKEN=tq_xxxxxxxx
curl -X POST http://localhost:1337/api/v1/pages \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"data":{"title":"Contact","content":"<p>Say hello</p>"},"publish":true}'
curl -X PUT http://localhost:1337/api/v1/pages/3 -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"data":{"title":"Contact us"}}'
curl -X POST http://localhost:1337/api/v1/pages/3/unpublish -H "Authorization: Bearer $TOKEN"
curl -X DELETE http://localhost:1337/api/v1/pages/3 -H "Authorization: Bearer $TOKEN"
```

**Testing the runtime schema engine**
1. Go to *Content-Type Builder* and click **＋** next to *Collection types*. Name it **Destination**.
2. Add the fields `name` (Short text, required), `slug` (UID from `name`), `country` (Enumeration), `hero` (Media, single) and `faqs` (Component `shared.faq-item`, repeatable). Under **Blocks**, add a `sections` **Dynamic zone** and allow `shared.faq-item`, `shared.seo` and `travel.pricing-tier`. Click **Create**.
3. Without restarting, run `curl -H "x-api-secret: …" http://localhost:1337/api/v1/destinations`. You should get `{"data":[],"meta":{…}}`. The table `tq_destinations` now exists.
4. Create a **v2** version under *API Versions*. On **v1**, click *Freeze schema*. Fields you add to Destination after that will show up in `/api/v2/destinations` only.

### Every API request is POST with a JSON body

Reads are POST too: ids, keys, slugs, filters and paging go in the JSON body, never in the address (`Content-Type: application/json`; send `{}` when there is nothing to send). Path values marked * are required — a missing one answers `422` with `error.details.errors.<name>`. Objects and lists work as before: `{ "filters": { "slug": { "$eq": "kerala" } }, "pagination": { "page": 1, "pageSize": 25 }, "populate": ["cover"] }`. Old addresses (`/api/store/…`, `/api/hotels/…`) take the same POST paths.

The old `GET` addresses keep answering the same for apps that still use them; the POST read is handed to the same handler, so the endpoint switch (one switch covers both), API version, response fields, tokens, `Cart-Token`, rate limits and the answer are identical (header `X-API-Read-Via: POST`). Invoice PDFs come back as files from POST too (`"inline": true` to open in the browser). Writes (cart, checkout, bookings, payments, cancel, content create / update …) are unchanged. The Endpoints page, the Markdown / Word documentation and the Postman collection show the POST form, with the old GET noted. Code: `app/plugins/api-endpoint-management/postAliases.js` (mounted on `/api` in `app.js`), table `POST_ALIASES` in `registry.js`.

| POST (use this) | JSON body | Old GET (still works) |
|---|---|---|
| `POST /api/{v}/customer/auth/config/get` | `{}` | `GET /api/{v}/customer/auth/config` |
| `POST /api/{v}/customer/me/get` | `{}` | `GET /api/{v}/customer/me` |
| `POST /api/{v}/customer/me/package-bookings/list` | `{ status, page, pageSize }` | `GET /api/{v}/customer/me/package-bookings` |
| `POST /api/{v}/customer/me/package-bookings/get` | `{ ref* }` | `GET /api/{v}/customer/me/package-bookings/:ref` |
| `POST /api/{v}/customer/me/package-bookings/cancellation` | `{ ref* }` | `GET /api/{v}/customer/me/package-bookings/:ref/cancellation` |
| `POST /api/{v}/customer/me/package-bookings/invoice` | `{ ref*, inline }` | `GET /api/{v}/customer/me/package-bookings/:ref/invoice` |
| `POST /api/{v}/customer/me/hotel-bookings/list` | `{ status, when, page, pageSize }` | `GET /api/{v}/customer/me/hotel-bookings` |
| `POST /api/{v}/customer/me/hotel-bookings/get` | `{ ref* }` | `GET /api/{v}/customer/me/hotel-bookings/:ref` |
| `POST /api/{v}/customer/me/hotel-bookings/cancellation` | `{ ref* }` | `GET /api/{v}/customer/me/hotel-bookings/:ref/cancellation` |
| `POST /api/{v}/customer/me/hotel-bookings/invoice` | `{ ref*, inline }` | `GET /api/{v}/customer/me/hotel-bookings/:ref/invoice` |
| `POST /api/{v}/customer/me/payments/list` | `{ page, pageSize }` | `GET /api/{v}/customer/me/payments` |
| `POST /api/{v}/customer/me/wallet/get` | `{}` | `GET /api/{v}/customer/me/wallet` |
| `POST /api/{v}/customer/me/coupons/list` | `{}` | `GET /api/{v}/customer/me/coupons` |
| `POST /api/{v}/customer/me/referral/get` | `{}` | `GET /api/{v}/customer/me/referral` |
| `POST /api/{v}/customer/me/reviews/list` | `{ page, pageSize }` | `GET /api/{v}/customer/me/reviews` |
| `POST /api/{v}/customer/me/waitlist/list` | `{}` | `GET /api/{v}/customer/me/waitlist` |
| `POST /api/{v}/info/get` | `{}` | `GET /api/{v}` |
| `POST /api/{v}/auth/password-rules/get` | `{}` | `GET /api/{v}/auth/password-rules` |
| `POST /api/{v}/users/me/get` | `{}` | `GET /api/{v}/users/me` |
| `POST /api/{v}/media/list` | `{ q, kind, folder, page, pageSize }` | `GET /api/{v}/media` |
| `POST /api/{v}/media/get` | `{ id* }` | `GET /api/{v}/media/:id` |
| `POST /api/{v}/:plural/list` | `{ filters, sort, pagination, populate, fields, q, richText, status }` | `GET /api/{v}/:plural` |
| `POST /api/{v}/:plural/get` | `{ idOrSlug*, populate, fields, q, richText, status }` | `GET /api/{v}/:plural/:idOrSlug` |
| `POST /api/{v}/:singular/get` | `{}` | `GET /api/{v}/:singular` |
| `POST /api/{v}/store/info/get` | `{}` | `GET /api/{v}/store` |
| `POST /api/{v}/store/packages/list` | `{ type, q, featured, page, pageSize }` | `GET /api/{v}/store/packages` |
| `POST /api/{v}/store/offers/list` | `{}` | `GET /api/{v}/store/offers` |
| `POST /api/{v}/store/packages/get` | `{ type*, idOrSlug* }` | `GET /api/{v}/store/packages/:type/:idOrSlug` |
| `POST /api/{v}/store/packages/get-by-slug` | `{ slug* }` | `GET /api/{v}/store/packages/by-slug/:slug` |
| `POST /api/{v}/store/packages/reviews/list` | `{ type*, idOrSlug*, page, perPage, sort }` | `GET /api/{v}/store/packages/:type/:idOrSlug/reviews` |
| `POST /api/{v}/store/cart/get` | `{}` | `GET /api/{v}/store/cart` |
| `POST /api/{v}/store/orders/get` | `{ key* }` | `GET /api/{v}/store/orders/:key` |
| `POST /api/{v}/store/orders/invoice` | `{ key*, inline }` | `GET /api/{v}/store/orders/:key/invoice` |
| `POST /api/{v}/store/orders/cancellation` | `{ key* }` | `GET /api/{v}/store/orders/:key/cancellation` |
| `POST /api/{v}/store/wallet/get` | `{ key* }` | `GET /api/{v}/store/wallet/:key` |
| `POST /api/{v}/hotels/meta/get` | `{}` | `GET /api/{v}/hotels/meta` |
| `POST /api/{v}/hotels/search` | `{ q, city, location, category, stars, amenities, featured, checkIn, checkOut, adults, children, rooms, sort, page, pageSize }` | `GET /api/{v}/hotels` |
| `POST /api/{v}/hotels/bookings/get` | `{ key* }` | `GET /api/{v}/hotels/bookings/:key` |
| `POST /api/{v}/hotels/bookings/invoice` | `{ key*, inline }` | `GET /api/{v}/hotels/bookings/:key/invoice` |
| `POST /api/{v}/hotels/get` | `{ idOrSlug*, checkIn, checkOut, adults, children, rooms }` | `GET /api/{v}/hotels/:idOrSlug` |
| `POST /api/{v}/hotels/availability` | `{ idOrSlug*, checkIn, checkOut }` | `GET /api/{v}/hotels/:idOrSlug/availability` |
| `POST /api/{v}/hotels/offers/list` | `{ idOrSlug* }` | `GET /api/{v}/hotels/:idOrSlug/offers` |
| `POST /api/{v}/hotels/reviews/list` | `{ idOrSlug*, page, perPage, sort }` | `GET /api/{v}/hotels/:idOrSlug/reviews` |
| `POST /api/{v}/referrals/program/get` | `{}` | `GET /api/{v}/referrals/program` |
| `POST /api/{v}/referrals/me/get` | `{ walletKey* }` | `GET /api/{v}/referrals/me/:walletKey` |
| `POST /api/{v}/agents/code/check` | `{ code* }` | `GET /api/{v}/agents/code/:code` |
| `POST /api/{v}/contact/form/get` | `{}` | `GET /api/{v}/contact` |

`{v}` = `v1`, `default` or `latest`. `:plural` / `:singular` = the content type's API ID (stays in the address).

### API reference (summary)

| Method & path | Description |
|---|---|
| `GET /api` | List versions |
| `GET /api/:v` | Version info and exposed endpoints/fields |
| `GET /api/:v/:plural` | List. Supports `filters[field][$op]=`, `sort=field:asc,…`, `pagination[page]`, `pagination[pageSize]`, `populate=*` or `populate=a,b`, `q=`, and `status=draft\|all` (requires write access) |
| `GET /api/:v/:plural/:idOrSlug` | Fetch one entry by id or UID |
| `POST /api/:v/:plural` | Create, with body `{ data, publish? }` |
| `PUT\|PATCH /api/:v/:plural/:id` | Update |
| `DELETE /api/:v/:plural/:id` | Move to the Trash (soft delete, restorable) |
| `POST /api/:v/:plural/:id/restore` | Restore from the Trash (needs the `delete` permission) |
| `POST /api/:v/:plural/:id/publish` and `/unpublish` | Draft and publish. Body `{ "publishAt": "2026-12-01T09:00:00+05:30" }` on `/publish` **schedules** instead; `/unpublish` also cancels a schedule. `POST /api/:v/:plural` accepts `publishAt` too. |
| `GET\|PUT\|DELETE /api/:v/:singular` | Single types |
| `POST /api/:v/auth/local` | `{ identifier, password, otp? }` returns `{ jwt, user }` |
| `POST /api/:v/auth/register` | Public sign-up (turn on in *Settings*) |
| `GET /api/:v/users/me` | Current end-user (Bearer JWT) |
| `GET /api/:v/media[/:id]` | Media metadata |

Dynamic zones are returned (and written) as an ordered array: `[{ "__component": "shared.faq-item", "question": "…" }, …]`.

**Dynamic Pricing** (`travel.dynamic-pricing`, built in): `package_booking_date`, `start_date` and `end_date` (the booking window: start ≤ end, and both strictly **before** the package booking date). Personal Package uses the identical `travel.dynamic-pricing-pp`. There are no price fields in the rows. Add it to any content type as a **Repeatable** Component field. When repeatable, rows must go forward in time: each row's `start_date` must be **after the previous row's `end_date`** (no overlap); a new row's start date is pre-filled with the day after the last end date. Any date field in a component can use this rule in the builder (*When repeatable: must be after the previous item's …*). Date fields support two builder rules: *Must be on or after* and *Must be before*.

**Duplicate in the builder:** the ⧉ button on any field (including Dynamic zone and Component fields) opens a pre-filled copy named `<field>_copy`, inserted below the original — all settings are copied (components, max uses, enum values, validation). **⧉ Duplicate** in the header copies a whole component or content type into a new unsaved draft (`<name>-copy`); review the name and click *Create*. Entries are never copied.

**Export / import fields (builder):** *⇪ Export fields* downloads the current type's or component's field definitions as `<uid>-fields.json`. *⇩ Import fields* copies fields into the type you are editing — straight from another collection type, single type or component, or from an exported/pasted JSON file. Tick the fields you want; name clashes are imported as `name_2` (or skipped), self-relations of the source point to this type, `uid`/date rules follow renamed fields, and fields that cannot be used here (missing components or related types, relation/UID/dynamic zone inside a component) are shown with the reason. Imported fields are only added to the draft — click *Save changes* to create the columns. Entries are never copied.

**Dynamic zone limits** (Content-Type Builder → edit the Dynamic zone field): tick a component and set its **Max uses** (e.g. Hero = 1), and/or **Maximum components (total)**. In the editor a component is greyed out in the picker once it reaches its max uses, *Duplicate* is disabled, and *Add* turns into “Limit reached” when the total is reached or every component is used up. Repeatable component fields with **Max items** behave the same way. The server enforces the same rules for the REST API, and `GET /api/:v` returns `limits`, `min` and `max` for each dynamic zone.

Filter operators: `$eq $ne $lt $lte $gt $gte $in $notIn $between $contains $notContains $startsWith $endsWith $null $notNull`, nested with `$or` / `$and`.

---

## WooCommerce (Group Package & Personal Package)

The **WooCommerce** plugin sells your packages the way WordPress WooCommerce sells products — the “Products” are **Group Package** and **Personal Package**. Enable it in **Plugins**, then open **WooCommerce → Store settings**.

**Package data box** (in the Group / Personal Package editor), the same for both:

- **Regular price** per person — shown struck through while a sale applies.
- **Sales** — as many as you need, each with its own **sale price**, **start date** and **end date** (end day included; sales may not overlap). While today is inside a sale, its price is charged and the regular price is shown struck through; **outside every sale the Regular price is shown and charged**.
- **Minimum persons** and **Maximum persons** per booking.

The only difference:

| | Group Package | Personal Package |
|---|---|---|
| Travel date | **Multiple fixed Travel Dates** set in the Package data box — the only dates customers can book (each bookable until that day) | Any date from today, chosen by the customer |
| Sales | **Per travel date**: multiple sale date ranges, each ending before that travel date | Multiple sale date ranges |
| Price | That travel date's running sale price, else Regular price (listed as “From …” when dates differ) | Running sale's price, else Regular price |
| Persons & seats | **Per travel date**: minimum persons per booking, maximum persons per booking and **total vacancy** (seats). Empty = the package's min / max (Persons tab) and no seat limit | Minimum & maximum persons per booking and **total vacancy per travel date** (Persons tab): every date a customer picks can take that many persons in total |

**Seats on a Group Package travel date** count every pending, on-hold, processing and completed order (cancelled, failed, refunded and trashed orders free their seats). The cart, checkout, manual orders and re-opening a cancelled order all check the seats left — checkout re-checks inside its database transaction, so two customers can never take the last seats together. When the seats left are fewer than the date's minimum persons, the date shows as **sold out**. Total vacancy cannot be set below the seats already booked. The Package data box shows a seat meter per date (seats left · booked); the Store API returns `persons`, `seats`, `seatsLeft` and `soldOut` per travel date.

### Taxes (one page for every section)

**WooCommerce → Taxes** sets the tax of every section in one place: **Group Package**, **Personal Package** and **Hotel booking**. Each section has *Charge tax* on/off and *Prices I enter already include tax* (or tax is added on top). Packages have one rate; hotels use **slabs by room price per night** (Indian GST defaults: up to ₹1,000 exempt, up to ₹7,500 5%, above 18%) or one flat rate. The page shows what a customer pays for an example price as you type. The Hotel settings page links here; roles that could manage Store settings get the same rights on Taxes (permission **WooCommerce · Taxes**). A package with tax class *Zero rate* pays no tax.

**Every price is the sale price (when a sale, festival price or time offer is running) or the regular price, plus tax** — at checkout, in the Store API, in hotel quotes and when a backend user books for a customer.

**Totals always add up: Subtotal − Discount + GST (+ TCS) = Total** — on the admin order and hotel booking pages, the New booking forms, order emails, invoices, the orders CSV and every API answer. When prices include GST, the GST is already inside the price, so the subtotal and the discount are shown **before GST** (marked *before GST*): 1 person at ₹43,999 with 5% GST included shows *Subtotal (before GST) ₹41,903.81 + GST ₹2,095.19 = Total ₹43,999.00* (it used to show ₹43,999 + ₹2,095.19 = ₹43,999). Hotel pages split it into room charges and stay packages before GST. Nothing is charged differently and nothing stored changes — orders and bookings keep the prices as charged, and old orders show the same way. API: `totals.subtotal` / `discount` are before GST; `subtotalInclTax`, `discountInclTax` and `taxIncluded` give the prices as shown and the GST inside them; each line has `beforeTax` (its taxable value). Code: `app/plugins/woocommerce/totals.js`.

**Every price is shown as “Price ₹x + GST ₹y”** (the price before GST, then the GST): package and hotel pick lists, travel dates, price tiers, the line hints and line totals on the New booking forms, tonight’s rate plan prices, stay packages, the order page and hotel booking page lines, order emails and invoices (column *Price excl. GST*). The API gives each price split too — `priceSplit`, `regularPriceSplit`, `fixedDates[].priceSplit`, `variants[].priceSplit`, `unitPriceSplit` (cart and order lines), hotel `perNightSplit` / `totalSplit` (search and availability), `availableStayPackages[].priceSplit` and `nightly[].totalSplit` (quote), each `{ price, tax, total, taxRate }`.

### Package festival prices & time offers

**WooCommerce → Festival & offers** works like the Hotel's, for packages:

- **Festival & season prices** for travel dates — set the price per person, or increase / decrease by % or ₹; optional days of the week; a priority when festivals overlap.
- **Time offers (sale)** — one or more sale days, each with **several time slots and their own sale price** (fixed ₹, % off, ₹ off per person), an optional **persons limit per slot** (all sale days together), optional travel dates and minimum persons. Slots may not overlap, within an offer or with another offer for the same packages.
- Each rule applies to **all packages**, to **Group or Personal Packages**, or to **chosen packages**. Switch on/off, copy, move to the Trash and restore.

Price per person: the package's running sale (else Regular price) → festival price for that travel date → live time offer (when the persons and the slot's limit allow) → (manual orders) your increase / decrease → tax. Carts, checkout, the Store API (`fixedDates[].festival / offer`, `GET /api/store/offers`), the New order form and the Inventory use the same prices; orders keep the offer slot used, and cancelling frees it.

### Package inventory

**WooCommerce → Inventory** shows the seats of every travel date: **total vacancy, booked, blocked, available**, a usage bar and status (*Open*, *Few seats left*, *Sold out*, *No seat limit*), with totals and filters (type, package, status, period, search) and export. Group Packages list each travel date; Personal Packages list the dates customers booked plus their vacancy per date. Open a date to see its bookings and **block seats** (e.g. held for an agent) — blocked seats count as taken until you **release** them (blocks are never deleted). The *Few seats left* level is set on the page. Permission: **WooCommerce · Package inventory** (read / update = block & release).

### Booking for a customer (packages & hotels, shared customers)

Packages and hotel bookings share the same **WooCommerce customers**:

- The **customer page** has a **Book for this customer** card: *Package* (pick the package, travel date and persons → the New order form opens filled in) and *Hotel booking* (pick the hotel → the New hotel booking form opens for that customer). It also lists the customer's orders and hotel stays.
- Pick lists name each item with its **Regular price**: **“Package Name (Price INR 23,808.57 + GST INR 1,190.43)”** (per person) and **“Hotel Name (Price INR 4,000 + GST INR 200 per night)”** (the lowest regular price per night of its active rooms). What is charged is still the running sale (else regular) price plus tax — each travel date shows today's price incl. tax and seats left, each rate plan tonight's price incl. tax.
- **New order** works out the price as the running sale, else the regular price, and shows the **tax** and total before you save. **New hotel booking** has the same customer search as New order (or type a new guest — they become a customer when saved).

| WordPress WooCommerce | Trip Quickly |
|---|---|
| Orders, statuses, notes, refunds | Same statuses (Pending, Processing, On hold, Completed, Cancelled, Refunded, Failed), private/customer notes, partial or full refunds |
| Coupons | Percent, fixed cart, fixed per person; expiry, min/max spend, usage limits (total and per customer), package include/exclude, allowed emails, individual use |
| Customers, Reports | Customers by phone number (email optional); sales, refunds, tax, coupons, top packages, sales by day |
| Payment gateways | **Razorpay** (UPI, cards, netbanking), **Direct bank transfer**, **Pay at our office** |
| Emails | New order (admin), order received / processing / completed / cancelled / refunded (customer) |

**Razorpay setup:** paste your Key ID and Key secret in Store settings (stored encrypted). In the Razorpay dashboard add a webhook to `https://YOUR-DOMAIN/api/store/webhooks/razorpay` for `payment.captured`, `order.paid` and `payment.failed`, and paste its secret.

**Permissions:** Super Admin has everything. For other roles grant **commerce → read** (see orders) and **commerce → manage** (change orders, coupons, settings) in Roles & Permissions.

### Role-based access, manual orders & customers

**Permissions per section** — in **Roles & Permissions** every role has a **WooCommerce** group with its own Create / Read / Update / Delete boxes:

| Section | Create | Read | Update | Delete |
|---|---|---|---|---|
| Orders | create orders manually | see orders & export | edit details, change status, mark paid, notes, refunds | move to Trash / restore |
| Customers | add customers | see customers & their orders | edit | move to Trash / restore |
| Packages | — | see the Packages list & Package data box | change prices, sales, travel dates, persons | — |
| Coupons | add | see | edit | move to Trash / restore |
| Reports | — | reports & dashboard widget | — | — |
| Package festival & offers | add | see | edit, switch on/off | move to Trash / restore |
| Package inventory | — | see seats | block / release seats | — |
| Taxes | — | view | change rates | — |
| Store settings | — | view | change | — |

Menu items, buttons and pages only appear for what a role may do; everything is also checked on the server. Super Admin can do everything. Roles that had the old single “WooCommerce” permission were moved automatically (read → read everywhere, manage → everything).

**Manual orders** (Orders → **New order**): pick an existing customer (search) or type a new one, add packages (Group Package: one of its travel dates; Personal Package: any date), persons and — optionally — a **price change per line** (increase or decrease by % or ₹; there is no price field), a discount, status (Pending / On hold / Processing / Completed), payment method (Razorpay, bank transfer, pay at office, cash, UPI, card, cheque, other), payment reference, travellers and notes; optionally email the customer. The price is today's price — festival price, time offer or sale when one applies, else the regular price — then your change, then tax from WooCommerce → Taxes; all shown before saving. Orders created this way show a **manual** badge, and the list can be filtered *Online / Created manually*.

**Customers** (WooCommerce → Customers): add / edit / move to Trash / restore, each with a profile page listing their orders, spend and a **New order** button. Customers are also created automatically at checkout and for every email that had ordered before.

**Customer contact (everywhere):** the **mobile / phone number is required** and the **email is optional** — on the customer form, New order, New hotel booking, the Store API checkout and the Hotel API. Indian numbers can be typed as 10 digits; other countries need the country code (e.g. +44 20 7946 0958). Below the phone there is a switch **"This number is on WhatsApp"** (on by default); switch it off and an optional **WhatsApp number** field appears. A phone number belongs to one customer (Trash included), so the same number cannot be added twice; customers are matched by email when one is given, otherwise by phone. Without an email, no order or booking emails are sent to the customer. The customer page shows the phone, a WhatsApp link (wa.me) and the email or "not given". API fields: Store API `billing.phone` (required), `billing.email`, `billing.whatsappSame` (true/false), `billing.whatsapp`; Hotel API `customer.phone` (required), `customer.email`, `customer.whatsappSame`, `customer.whatsapp`. Customer imports (CSV/Excel) match by **phone** by default (or email / id) and have the columns `whatsapp_same` and `whatsapp`.

**Nothing is deleted**: orders, customers and coupons go to a **Trash** tab and can be restored.

**Audit Log**: every WooCommerce change is recorded under the **commerce** category — order created / edited / status / paid / note / refund / trash / restore, customer and coupon create / edit / trash / restore, package data changes and store settings (secrets hidden) — with who did it, their device and before / after values.

### Store API (`/api/store`)

> One package by id **or slug**: `GET /api/store/packages/:type/:idOrSlug` (e.g. `/api/store/packages/group-package/kerala-backwaters`), or by slug only: `GET /api/store/packages/by-slug/:slug`. Hotels also take an id or a slug: `/api/hotels/3` = `/api/hotels/pine-view-resort` (details, availability, offers, reviews). Content entries can be updated, trashed, restored and published by slug too.

Uses the same API token as the content API. The cart is identified by the `Cart-Token` header returned from the first cart call — send it back on every cart request.

| Method & path | What it does |
|---|---|
| `GET /api/store` | Store info: currency, tax, payment methods |
| `GET /api/store/packages?type=group-package` (or `personal-package`) | Packages on sale: `price`, `regularPrice`, `salePrice`, `sales` (price, startDate, endDate, status running/upcoming/ended), `activeSale`, `persons` (min, max), `bookingStyle` (`fixed-dates` / `any-date`) and, for Group Packages, `travelDate.dates` and `fixedDates` (each travel date with its price, `activeSale` and `sales`) |
| `GET /api/store/packages/:type/:id` | One package |
| `POST /api/store/cart` · `GET` · `DELETE` | Create / read / empty the cart |
| `POST /api/store/cart/items` | `{ "type", "id", "quantity", "travelDate" }` — quantity = persons; travelDate must be one of the Group Package's travel dates, any date from today for a Personal Package |
| `PATCH` / `DELETE /api/store/cart/items/:key` | Change persons / remove |
| `POST /api/store/cart/coupons` · `DELETE …/:code` | Apply / remove a coupon |
| `POST /api/store/checkout` | `{ billing:{firstName,lastName,email,phone,…}, travellers:[{name,age}], paymentMethod, customerNote, acceptTerms }` |
| `POST /api/store/payments/razorpay/verify` | After Razorpay Checkout: `{ orderKey, razorpay_order_id, razorpay_payment_id, razorpay_signature }` |
| `GET /api/store/orders/:orderKey` | Order status for the "thank you" screen |
| `GET /api/store/orders/:orderKey/invoice` | Invoice (PDF) — `?inline=1` opens it in the browser; the order shows `invoice.url` |

### Invoices (PDF)

Package orders and hotel bookings have a tax invoice, made from the booking each time it is opened — so it always shows the latest payments, installments and refunds.

- **Where:** admin order page and hotel booking page → **Invoice (PDF)** (needs *read* on orders / hotel bookings; every download is in the Audit Log); customers: `GET /api/store/orders/{key}/invoice`, `GET /api/hotels/bookings/{key}/invoice`, and when signed in `GET /api/v1/customer/me/package-bookings/{ref}/invoice` / `…/hotel-bookings/{ref}/invoice`. `?inline=1` opens it instead of downloading. Order / booking answers carry `invoice: { available, number, url }`.
- **When:** packages once booked (on hold, partly paid, overdue, processing, completed, refunded, or cancelled after a payment); hotels once confirmed (also checked in / out, no-show, or cancelled after a payment). Pending or failed bookings get `409` and use no number.
- **Numbers:** `INV/2026-27/0001` — per Indian financial year (April–March, India time), given the first time and never changed or deleted (table `wc_invoices`, with download counts). A separate hotel prefix starts its own series; empty = one series for both.
- **Packages:** items, discount / coupons, taxable value, GST as **CGST + SGST** when the billing state is the business state, else **IGST** (one GST line when no business state is set), TCS, total, the **installment schedule** (paid / part paid / due now / overdue / upcoming), payments with receipt numbers and transaction ids, refunds, balance and the next payment.
- **Hotels:** each room (type, rate plan, meal plan, dates, nights, guests), stay packages, discount, GST per slab, payments (at booking, online later, at the hotel), refunds, cancellation charge, balance and the cancellation policy.
- **Settings:** WooCommerce → Settings → **Invoices (PDF)**: on / off, customers may download, business name, address, state, GSTIN (checked), PAN, phone, email, website, title, prefixes, footer and terms.
- **Payments tab** (each section's **Invoices → Payments**: Packages, Hotels, Homestays & Villas): every transaction of the section — each payment of a booking typed **Full payment** (one payment paid it all), **Part payment** (advance, installment, deposit — still a balance after it), **Final payment (balance)** (completed a booking that had part payments) or **Refund** — with payment *n of m*, method and reference, amount, paid so far / booking total, balance and the booking's invoice. Totals (received, refunded, net), filters (text, type, method, date range), 50 a page and **Export CSV**. Package orders: each paid payment (orders paid before payments were recorded one by one show one row); hotels and homestays: the booking's payment list. Assigned users see only their own packages / properties.
- The PDF is written by the app itself (no extra package): standard Helvetica, A4, several pages with page numbers; amounts are written `Rs. 42,000.00` (the PDF standard fonts have no ₹ sign).

## Reviews (packages and hotels)

**WooCommerce → Reviews** holds the reviews of every Group Package, Personal Package and hotel.
- **Tabs:** All / Packages / Hotels, and Pending / Approved / Rejected / Spam / All / Trash, with search, a star filter and a filter per package or hotel (click its name on a review).
- **Moderation:** Approve, Reject, Spam or Back to pending on each review, or tick several and apply a status. **Reply publicly** under any review. Move to the Trash and restore (nothing is deleted).
- **Add a review** received by phone or email: choose the package or hotel, the guest's name, stars, text; an order or booking number marks it *verified*.
- **Ratings:** approved reviews update the rating of the package (`rating { average, count }` in the Store API) and of the hotel. Optional part ratings — packages: itinerary, guide & staff, stay, transport, value for money; hotels: cleanliness, service, location, rooms, value for money.
- **Settings → Store & packages:** *Publish reviews from real orders and stays at once*; otherwise they wait in Pending.
- **Permissions** (Roles & Permissions → WooCommerce → Reviews): Create (add), Read, Update (approve / reject / spam), Delete (Trash) and **Reply publicly**. Roles that had the old hotel review rights got the same here.
- **Store API:** `GET /api/store/packages/:type/:id/reviews?page=&perPage=&sort=newest|highest|lowest` returns `{ data, meta: { summary: { count, average, stars, parts }, pagination } }`. `POST /api/store/orders/:key/reviews` with `{ type, id, rating, ratings: { itinerary, guide, stay, transport, value }, title, body, tripType, name }` is allowed after the travel date (or when the order is completed), once per package per order.
- **Hotel API:** `GET /api/hotels/:slug/reviews` (same format) and `POST /api/hotels/bookings/:key/review` (after the stay; part ratings `cleanliness, service, location, rooms, value`).
- **Export:** the `wc-reviews` dataset.

## Inventory management (packages and hotels)

**WooCommerce → Inventory** exists twice in the menu, once under *Packages* and once under *Hotels*. A Packages / Hotels switch sits at the top. The tabs are:
- Packages: **Travel dates · Allotments · Waitlist · Ledger**.
- Hotels: **Overview · Calendar · Allotments · Waitlist · Ledger**.

**How stock is counted**
- **Packages**, per travel date: total vacancy − booked (pending, on-hold, processing and completed orders) − blocked seats − seats held by allotments.
- **Hotels**, per night: rooms to sell − **out of order** − booked − rooms held by allotments. Stop-sell makes it 0.

**Holds:** unpaid online orders and bookings hold stock until they expire (WooCommerce *Hold stock*, Hotel *Hold minutes*). The pages show them as *On hold (unpaid)*, and the ledger records an expired hold as *Unpaid hold expired*.

**Overbooking** (team only; website and app bookings never overbook):
- Packages: *Package data → Persons → Overbooking (persons)*.
- Hotels: *Room type → Overbooking (rooms)*, or per date in Calendar → bulk update *Overbooking*.

Overbooked dates are shown in red with "Overbooked by N".

**Out of order (hotels):** Calendar → bulk update *Out of order (rooms)* plus a reason. Those rooms are not sold on those dates; set 0 to bring them back into service.

**Allotments:** hold seats or rooms for an agent, company or channel.
- Packages: one travel date and a number of seats. Hotels: a room type, a range of nights and a number of rooms per night.
- Each allotment has a **release** setting (days before the date). Until then the unused part counts as taken; after that it returns to everyone. *Release now* gives it back at once, and *Cancel* cancels it.
- *Book from allotment* opens New order or New booking preset with the allotment, and those bookings use the held stock first. An allotment cannot be bigger than the free stock.

**Waitlist:** customers for sold-out dates.
- Website / app: `POST /api/store/waitlist` with `{ type, id, travelDate, persons, name, phone, email }`, or `POST /api/hotels/waitlist` with `{ roomTypeId, checkIn, checkOut, rooms, name, phone, email }`. Only accepted when the date really is sold out. Your team can also add requests.
- When stock frees up, the oldest request that fits is **offered** automatically: cancellations, expired holds, released blocks or allotments, more rooms to sell, rooms back in service, or a hotel booking moved to other dates. The customer is emailed if they gave an email, and the offer stays valid for *Waitlist offer valid (hours)*, 24 by default.
- Statuses: Waiting → Offered → Booked, or Expired / Cancelled.

**Ledger:** every stock change with who and when, filterable by package or room type, change type and dates.
- Changes recorded: booked, cancelled / freed, booked again, dates changed, unpaid hold expired, seats blocked / released, allotment added / released, out of order, capacity changed, stop sell, overbooking limit, offered to waitlist, alert.
- `+` means taken and `−` means freed.

**Alerts and dashboard**
- The Inventory pages show tiles for: booked / sold, on hold, allotted, out of order, left, occupancy, **pickup** (booked in the last 7 days), waitlist, sold out and overbooked.
- An **Alerts** list shows dates that are nearly full, sold out or overbooked. Thresholds: *“Few seats left” at* and *“Few rooms left” at*.
- *Email alerts to* sends one email per date and level.
- The hotel **Overview** is a 7–60 day grid of every room type with rooms left and occupancy per night.

**Permissions:** packages use *WooCommerce → Package inventory*; hotels use *Hotel → Inventory* (read / update). Assigned hotels and packages apply here too.

## Access per action, per hotel / package, and sensitive data

**Rights per action** (Roles & Permissions → WooCommerce, column *More rights*):
- **Orders:** Cancel orders · Record payment / mark paid · Refund · Change price (increase / decrease on manual orders) · Export.
- **Hotel bookings:** Check in / out, no-show · Cancel bookings · Record payments · Refund · Change room price (date range) · Export.
- **Customers:** Export.
- **Reviews:** Reply publicly.

The buttons a role may not use are hidden, and the server refuses them. When upgrading, roles that could *update* orders or bookings got these rights, and roles that could *read* them got Export, so nothing changes until you take rights away.

**Sensitive data** (Roles & Permissions → WooCommerce → Sensitive data):
- **See prices, revenue & payments:** without it, every amount on WooCommerce and Hotel pages shows as `••••`, payment and refund forms are hidden, and package prices cannot be changed.
- **See customer phone & email:** without it, phone numbers and emails are masked (e.g. `•••• 10`, `a•••@g•••`) on lists, orders, bookings, customers and the customer search. Adding or editing customers, manual orders and order details is then refused, so masked values are never saved.

When upgrading, every role that had any WooCommerce or Hotel right kept both.

**Hotels & packages per user** (Users → edit a user → *Hotels & packages*). Hotels and packages can each be set to **All**, **Only these** (tick them) or **None**.
- A user limited to hotels sees only those hotels' front desk, bookings, Inventory, Hotels & rooms (and the Rooms & rates tab), reviews and reports. Addresses of other hotels or bookings answer 403.
- A user limited to packages sees only those packages, orders that contain them, their reviews, and the Package data box of those packages. Manual orders accept only them.
- You can give only hotels and packages you have yourself: a manager limited to two hotels cannot give "all hotels".
- The permissions (what they may do) still come from the role.

## Role levels (who can create whom)

Every role has a **level**: Super Admin 100 › Admin 80 › Editor 50 › Author 30 › Authenticated 10. Custom roles get the level you give them.
- You can create, edit and delete only **roles below your own level**, and give them only **permissions you have yourself**. Greyed-out boxes are permissions you lack; permissions you cannot see stay as they were.
- On **Users** you can add, edit, deactivate or delete only users whose role is **below yours**, and give them only lower roles. Users at your level or above open read-only. You cannot change your own role. User imports follow the same rules.
- The roles list is sorted by level and shows who added each role and user (`createdById`).
- Extra rights of a feature (such as *Reply publicly* on Reviews) appear in the **More rights** column of the permissions matrix.

## Audit Log — device, browser & request tracking

Every audit entry also records **where it came from**:

- **Device**: desktop, mobile, tablet, TV, bot / crawler or API client — plus vendor and model (e.g. Apple iPhone, Samsung SM-S918B).
- **Browser / app** and version (Chrome, Safari, Edge, Firefox, Samsung Internet, in-app browsers…, or Dart/Flutter, OkHttp, Postman, curl…), rendering engine, **OS** and version.
- **Client type**: web browser, mobile app, API client / tool or bot.
- **Request**: source (admin panel / API / system), method, path, referrer, origin, host, language, IP, and **country** when a CDN or proxy sends it (Cloudflare `CF-IPCountry`, Vercel, CloudFront). Apps can also send `X-Timezone` and `X-App-Version` headers.

**Last 180 days + automatic archive.** The Audit Log list shows the last **180 days**. Older entries are **moved, never deleted**, into archive tables — one table per 180-day period (e.g. `tq_audit_logs_archive_20260308` for 8 Mar – 3 Sep 2026), created automatically when the first entry of a new period is archived. The move runs at start-up and every 6 hours (or **Audit Log → Settings → Archive now**); each batch is copied and removed in one transaction, keeping the entry's id and time. Pick an archive in the **Showing** menu above the list to browse, filter, open and export it (read-only). Settings lists every archive table with its period and number of entries. (The old *Retention* setting, which deleted entries, is gone.)

Parsing is built in (no external service). Chromium browsers are asked for exact OS version and device model via Client Hints. Older entries are filled in from their stored user-agent after the first restart. Turn tracking off in **Audit Log → Settings**.

**Filters** (all combinable, shown as removable chips): free-text search, period / date-time range, category, result, action (contains or exact), entity type / name / ID, user, actor type (users, API tokens, system), API token, source, device type, client type, browser, OS, vendor, model, bots (include / exclude / only), IP (starts with or exact), country, language, method, path, referrer, sort and rows per page. A breakdown of devices, browsers, OS, clients and countries is shown for the current filters (click a bar to filter by it). **Export CSV** includes all device and request columns.

## Error Log (.log files, 180 days)

The **Error Log** plugin writes errors to plain files, one per day: `logs/error-log/error-YYYY-MM-DD.log` (the day in the app's time zone). Each line is one JSON entry, so the file can be read as text, searched with any tool or sent to a developer.

- **What is written:** every server error (HTTP 500 and above) of the admin and the API, with the request, user, role, IP, browser and stack trace; background errors the app reports (failed e-mails, jobs, hooks — `console.error`); and a crash of the process. Client errors (4xx), "page not found" (404) and warnings can be switched on in the settings. Secret-looking values in the address (token, password, key, OTP …) are written as `[hidden]`; request bodies are never written.
- **Error reference:** the error page and the API's 500 answer (`error.details.reference`) show an 8-character reference. Enter it in **Error Log → Find by reference** to open that entry.
- **Kept 180 days, then deleted:** files older than 180 days are deleted automatically, at start and every 6 hours (**Settings → Keep files for** changes the number of days). A day's file stops growing at 50 MB, so a loop of errors can't fill the disk.
- **Who can see it:** Super Admin, and the roles you tick in **Error Log → Settings → Who can see the Error Log** (or on **Roles & Permissions** as "Error Log": *read* to view and download, *delete* to delete files). Settings need the plugin-manager permission.
- **Admin page:** filter by day or period, level, type, admin / API / system, HTTP status and text; open an entry for the full stack trace; download or delete a day's file. The dashboard shows the errors of the last 24 hours.
- Downloads, deletions and settings changes are recorded in the Audit Log. `ERROR_LOG_DIR` moves the folder (default `./logs/error-log`); `*.log` files are not committed.

## Package Categories (unlimited nesting)

**Package Category** is a built-in collection type for grouping Group Packages and Personal Packages:
Main Category › Subcategory › Sub-item category › … — as many levels as you need.

- Set a category's **parent** to place it under another category; leave it empty for a Main Category.
- **level** (1 = Main Category, 2 = Subcategory, …) and **full_path** (e.g. `Adventure › Trekking › Himalayan Treks`) are filled in automatically, and are updated for every subcategory when you rename or move a category.
- A category cannot be its own parent or be moved under one of its own subcategories.
- **sort_order** orders categories at the same level.
- Group Package and Personal Package have a **categories** field (pick any number, at any level). The picker shows the full path.
- API: `GET /api/v1/package-categories?filters[parent][id][$null]=true&sort=sort_order:asc` for main categories, `filters[parent][id]=ID` for the children of a category, `populate=categories` on packages.

## Destinations & Group Packages

**Destination** (collection type, `/api/v1/destinations`) is one nested tree: **Country › Zone › State › Place / Location**.

- Pick a **Level** and a **Parent** exactly one level up (a Zone's parent is a Country, a State's is a Zone, a Place's is a State; Countries have none). Wrong combinations are rejected with a clear message.
- **Region** is automatic: the country **India** (code `IN`) and everything under it is **National**; every other country and its zones/states/places is **International**.
- **Full path** is automatic (e.g. `India › North India › Himachal Pradesh › Manali`) and is used as the label in relation pickers. Renaming or moving a destination updates all of its descendants.
- A level cannot be changed while the destination still has children.
- New installs get sample destinations (India, Thailand, UAE, Indonesia).
- API examples: `?filters[region][$eq]=National`, `?filters[level][$eq]=State`, `?populate=parent`.

**Group Package** (collection type, `/api/v1/group-packages`) links **many destinations** (`destinations`, many-to-many, any level) and includes duration, description, gallery, **Dynamic Pricing** (repeatable), inclusions, itinerary and SEO.

---

## Package variants (price tiers)

Group and Personal Packages can be sold in tiers such as **Standard / Deluxe / Premium**. Open the package → **Package data → Variants** and add up to 12:

| Field | Meaning |
|---|---|
| Name | Shown to customers, e.g. “Deluxe”. |
| Price | Regular price per person for this tier. |
| Hotel category | Optional (Budget, Standard, Deluxe, Premium, Luxury or your own). |
| Description | What is different, e.g. “4★ hotels, private cab, all meals”. |
| Default | Preselected when booking (none = the first tier). |
| Active | Switch off to stop selling a tier; past bookings keep it. |

How the price works: the package **Regular price** is the base. Sales, travel-date sales, festival prices and time offers apply to the base, and the tier adds its difference on top (Deluxe ₹13,500 with a ₹10,000 regular price = base + ₹3,500, so a ₹1,000 sale also makes Deluxe ₹1,000 cheaper). **Seats are shared** by all tiers. A package without variants works exactly as before.

- **Website / apps:** `GET /api/store/packages/:type/:id` lists `variants` (key, name, price now, extra, hotel category, default). Add to the cart with `POST /api/store/cart/items { type, id, travelDate, quantity, variant: "deluxe" }`; change it with `PATCH /cart/items/:key { variant }`. No variant = the default tier.
- **Staff orders:** WooCommerce → New order shows a tier picker under the package, with the price difference.
- **Orders** show the tier in the line name (“Kerala Backwaters — Deluxe”) and keep it in the line details.

## Hotel stay packages

Each hotel can offer extras a guest adds to a booking — **Honeymoon package, Airport pickup, Breakfast, Sightseeing** …. Open the Hotel entry → **Stay packages**:

| Field | Meaning |
|---|---|
| Name, Description, Image | Shown to guests. |
| Price & Charge | ₹ per stay · per night · per guest · per guest per night · per room per night. |
| Max quantity | e.g. 2 airport pickups (1 = add or not). |
| GST % | The package's own rate (default 18%; not charged when hotel GST is off). |
| Active | Switch off to stop offering it. |

- **Admin booking:** Hotel → New booking shows the hotel's stay packages under the rooms; the live price adds them.
- **Website / apps:** hotel details list `stayPackages`; send `extras: [{ key, qty }]` to `POST /api/hotels/quote` and `POST /api/hotels/bookings`. The quote returns `stayPackages` (chosen, priced) and `availableStayPackages`.
- **Money:** packages are paid like the rooms (in full online, the part-payment share, or at the hotel). Coupons do not discount them. GST shows per rate on the booking.
- **Price safety:** each booking keeps a copy of the packages it was sold with. Changing a package price later never changes existing bookings; changing a booking's dates re-counts nights and guests at the booked price. The price always comes from the hotel (a request cannot send its own).

## Hotel editor: Rooms & booking panel

Below a Hotel entry (**Content → Hotel → an entry**) the **Rooms & booking** panel summarises the rooms, inventory and rates. Its Edit buttons take you straight to the place to change them:

- **Edit rooms & rates** — scrolls to the **Rooms** field and highlights it.
- **Edit** on a room row — opens that room's block in the Rooms field and puts the cursor in its name, so you can change inventory, photos, amenities or rate plans.
- **🎁 Stay packages** — scrolls to the **Stay packages** field (shown when the hotel type has that field).

The changes are saved with the hotel as usual (**Save** / **Publish**). The buttons appear only to users who can edit the entry; read-only viewers see the summary without them.

## Author field

Group Package, Personal Package and Hotel get an **Author** field (a dropdown of admin users) once; existing entries get their creator as the author. When anyone creates a **new** entry, Author is already set to **them** — they can pick someone else. The same applies to every “author” user field (e.g. Blog). You may remove or rename the field in the Content-Type Builder; it is not added back.

## Demo data (every section)

One seeder holds the demo data of every section — Packages (Group / Personal), Hotels, Homestays & Villas, pages, blogs,
orders, payments, invoices, customers, wallets, coupons, reviews, agents, referrals and the media library. It is a
snapshot of a real database (`app/seeders/demo/snapshot.json` + the images in `app/seeders/demo/uploads/`), so it
always matches the code and the content types.

As Super Admin: **Settings → General → Demo data**, or:

It works in **Development, UAT and Production** — the same data everywhere, imported by hand only (never by itself).

```bash
npm run demo:import:dev -- --yes              # Development
npm run demo:import:uat -- --yes              # UAT server
npm run demo:import:prod -- --yes             # Production server (see the rules below)
npm run demo                                  # what the demo data and this database hold — changes nothing
npm run demo:import -- --yes                  # import / reset to the demo data (replaces all content & business data)
npm run demo:import -- --yes --password=Xyz#12345678   # password of the demo logins (default: random, printed once)
npm run demo:clear -- --yes                   # remove all content & business data (an empty site)
npm run demo:save -- --yes                    # make the current database the demo data (Development)
```

- **Kept** on import and clear: the Super Admin and every other staff login, roles, permissions, settings (incl.
  encrypted keys), plugin settings (payments, taxes, invoices), theme, Site Settings, API versions / tokens / switches,
  notification templates and rules, the audit log. Content types and components only get fields they are missing.
- **Demo logins:** the staff and agent logins in the demo data (not the Super Admin) and every demo customer
  (phone + password) get the password chosen on import.
- **Safety copy:** before an import or a clear, every replaced row is copied to `backups/demo-<import|clear>-<time>/`
  (and the removed images).
- **Production:** import and clear work only while the database holds no real business data. One customer, order, booking,
  payment, message, review or agent that did not come from the demo data is enough to switch both off. In the admin you
  type `IMPORT PRODUCTION` / `CLEAR PRODUCTION`. Demo packages, hotels and coupons are visible and bookable, so **clear
  the demo data before going live**, then restore the website pages with *Website pages → Bring back*.
  (`--allow-production` on the command line skips the check — it deletes real data.)
- **No messages to demo people:** on Production, mail to `example.com` addresses and SMS to the phone numbers of the demo
  data are never sent. On UAT, SMS go to the test numbers only, so a demo customer cannot receive a sign-in code there.
- **The database keeps its environment:** the stamp that says "this is the UAT database" is never replaced.
- Saving writes files of the codebase, so it works on Development only — commit the snapshot to share it. Pictures of the
  website templates are not copied again; the snapshot points to `public/site/images`.
- A fresh install: `npm run seed` (system: roles, Super Admin, content types), start the server once, then
  `npm run demo:import -- --yes`.

## Sign-in: “Keep me signed in” and password reset

**Keep me signed in.** The login page has a *Keep me signed in for 30 days* tick box. Without it, the session ends when the browser is closed (and after 8 hours at most); with it, the user stays signed in for the number of days set in **Settings → General → Sign-in & passwords** (1–90, default 30). The choice is kept through MFA and forced password changes. A password change, a password reset or *Revoke sessions* still signs the user out everywhere at once. Super Admins can switch the option off.

**Forgot password (self-service).** *Forgot password?* emails a link that works once and expires after 60 minutes (Settings: 10–1440). The page answers the same way whether or not the email has an account, and an account gets at most 3 emails per 15 minutes. The reset page shows the password rules as a live checklist with a strength bar and show/hide. Saving signs the account out on every device, clears a lockout, and sends a *your password was reset* security email with the time, IP address and device (can be switched off).

**Reset by an administrator** (Users → a user → *Password reset*):
- **Email a reset link** — valid 24 hours (Settings: 1–72); the email says which admin sent it. The current password keeps working until the link is used. *Cancel link* withdraws it.
- **Ask for a new password at next sign-in** — tick it when creating a user (ticked by default) or on an existing user. They sign in with the password you gave them and must choose their own before they can continue; the API also refuses a token until they do.

Only users above the account's role level can do this. Every request, reset, cancel and throttled attempt is written to the Audit Log.

**Website & apps (API).** For customers signed in through the API:

| Endpoint | Body | Result |
|---|---|---|
| `POST /api/v1/auth/forgot-password` | `{ email }` | Always `{ ok: true, message }`. Emails a link to the website reset page. |
| `POST /api/v1/auth/reset-password` | `{ email, token, password, passwordConfirmation }` | `{ ok, jwt, user }` — signs out other devices. |
| `POST /api/v1/auth/change-password` | `{ currentPassword, password, passwordConfirmation }` + user JWT | `{ ok, jwt, user }` |
| `GET /api/v1/auth/password-rules` | — | The rules to show on sign-up / reset forms. |

The link in the email goes to **Settings → Sign-in & passwords → Website reset page** (default: *Front-end URL* + `/reset-password`), with `?token=…&email=…` added — or put `{token}` and `{email}` in the address. Your website page reads them and posts to `/auth/reset-password`.

## Multi-factor authentication: your QR code

With MFA on, every user can show **their own** authenticator QR code again from **Profile → Two-factor authentication → Show QR code** (confirm with the account password or a current 6-digit code) — e.g. to add the account to a new phone. The page is not cached and each view is written to the audit log. **Super Admins** can also view any enrolled user's QR code — per user (**Users → user → Two-factor authentication → Show QR code**) or all at once (**Plugins → MFA → Show all QR codes**). They must re-enter their own password or a current code each time; every view is written to the audit log and the pages are not cached. This can be switched off in **Plugins → MFA** (*Super Admins can view users' MFA QR codes*). Other roles never see anyone else's QR code; for a lost device use **Reset MFA**.

---

## Rooms and package data in the Content-Type Builder

Room data and package data are fields of their content types, made of components you can see and change in **Content-Type Builder › Components**:

| Content type | Field | Components |
|---|---|---|
| Hotel (`hotel-property`) | **Rooms** (repeatable `hotel.room`) | Room: name, category, bed type, beds, view, size, description, smoking, active → **Inventory & occupancy** (`hotel.room-inventory`: rooms to sell, room numbers, guests, extra adult / child price, overbooking limit), **Photos & amenities** (`hotel.room-media`), **Rate plans** (repeatable `hotel.rate-plan`: meal plan, normal / weekend price, weekend nights, payment, deposit, refund rules, min / max stay, booking window, active) → **Special date prices** (repeatable `hotel.date-price`) |
| Group Package | **Package data** (`package.group-data`) | for sale, regular price, persons per booking, overbooking seats → **Travel dates** (repeatable `package.travel-date`: date, seats, persons) → **Sales** (repeatable `package.sale`) |
| Personal Package | **Package data** (`package.personal-data`) | for sale, regular price, persons per booking, seats per date, overbooking seats → **Sales** (repeatable `package.sale`) |

- **Saved with the entry.** The top Save button checks these fields with the same rules as before (room numbers must match the number of rooms, occupancy, date ranges may not overlap, a sale must end before its travel date …) and shows the message on the exact field. Then the booking engine / store is updated.
- **Ids.** Each room and rate plan has a read-only **Room id** / **Rate plan id** filled in by the system (a *system key* — shown read-only, sent back unchanged). It links the item to its bookings and calendar. A copied item (⧉) gets a new id.
- **Safety.** You cannot lower a room's number of rooms below what is already booked, and a room with upcoming bookings cannot be removed (switch *Active* off instead). A removed room without bookings goes to the Trash; a removed rate plan that was used is switched off and kept.
- **Room options stay in the dashboard.** Category, bed type, view, meal plan and room amenity lists follow **Hotels → Room options**; a value added in the editor (*+ Add new value*) joins Room options on save.
- **Who can change them.** Rooms need *Hotels: properties → update*; package data needs *Store: packages → update*; the hotel / package must be assigned to the user. Users without the money right see the field hidden (prices are never changed by them through the API). Everyone else sees the field; a box under the fields shows bookings, seats booked and links (Inventory calendar, Bookings, New booking, Room options, Store → Inventory).
- **Admin driven.** Descriptions, field order and extra fields can be changed in the builder. A field removed from a component is no longer copied (the stored value stays). If the whole Rooms / Package data field is removed, the old Rooms & rates tab / Package data box comes back. The fields are added once on upgrade (flags `roomsComponent` in the Hotel settings and `packageDataComponent` in the store settings), and existing rooms and packages are copied into them.
- **Two-way.** Room pages, imports and the old Package data box still work; their changes are copied back into the entry.
- Plugins can hide fields per user in the editor with the `entry.editorData` hook (`{ uid, entry, user, editorData }` — replace `editorData.schema` / `editorData.entry` with copies).

## Package payments, booking window and TCS

**Booking window.** Website / app bookings close **60 days** before travel for Group Packages and **7 days** before for Personal Packages (Store → Settings → Booking window). Closed Group dates are hidden from `travelDate.dates` (and marked `bookingClosed` in `fixedDates`); Personal Packages report `travelDate.earliest`. The team can still book later from Orders → Add order — the order gets a note.

**Payment modes (packages).** Online with **Razorpay**, or a **cash deposit at the office**. Bank transfer is no longer offered for bookings (its details stay in Settings).

**Installment plan** (Store → Settings → Payment plan; admin driven — rows, %, days, reminders):

| Payment | When | Amount |
|---|---|---|
| 1st | at booking | 25% of the booking amount |
| 2nd | 60 days before travel | 25% (50% paid) |
| 3rd | 30 days before travel | 25% (75% paid) |
| Final | 7 days before travel | the rest |

- The booking amount is the order total: regular or running sale price, after discount, with Service tax and TCS. A date that has already passed when the customer books is paid at booking (e.g. a Personal Package 20 days ahead pays 75% now).
- A missed payment stays due: the next request asks for **pending + current installment**.
- Statuses: *Pending payment* (online, nothing paid) / *On hold* (office, nothing paid) → **Partly paid** → *Processing* (paid in full) → *Completed*. An installment date that passes unpaid → **Payment overdue** (the team gets an email). If the final payment is missed the order stays overdue, reminders continue and the team decides whether to cancel. Both new statuses keep the seats.
- Customers can tick *pay in full* at checkout (`payInFull: true`).
- **Order page → Payments:** each installment with its status, the payments received (Razorpay id / office receipt no.), **Record payment** (cash at office or online), **Send payment link now** and a **WhatsApp reminder** link. Refunds are limited to the money received; a Razorpay refund is made against one paid installment.
- **Manual orders:** *Amount received now* (→ Partly paid), *Customer pays in full*, office receipt no.
- **Automatic payment requests** (hourly): N days before each date (default 3 and 0) and every few days while overdue (default 2). Each request makes a **Razorpay payment link** — Razorpay texts it to the customer's mobile and emails it when there is an email — and we email the schedule as well. Add `payment_link.paid` to the Razorpay webhook events.
- Store API: `GET /orders/:key` returns `payments` (installments, paid, dueNow, next, canPayOnline); `POST /orders/:key/pay` `{ which: 'due' | 'full' }` returns a Razorpay Checkout payload (verify with `POST /payments/razorpay/verify` as before). The cart returns `paymentPlan` (the schedule this booking would get).

**Taxes — National / International.** Each package has a **Trip scope** (Package data → *National* / *International*). National packages pay the package tax from Store → Taxes (Service tax, default 5%). International packages pay that tax **plus TCS** (default **2%**, Taxes → *International packages — TCS*: on/off, rate, name). TCS is worked out on the package price (regular or sale, after discount, without the service tax) and added on top; orders, emails, the cart and the Store API show it separately (`totals.tcs`, line `tcs`).

**Hotel payment modes.** Hotel bookings are paid **online with Razorpay**, **at the hotel**, or **part online + the rest at the hotel**. Each rate plan says what it needs (pay in full / deposit % / at the hotel); Hotel settings switch the three modes on or off and set the default part-online %. Guests may choose any switched-on mode that pays at least what the rate needs (`payMode: 'online' | 'part' | 'hotel'` in the quote / booking; the quote returns `payModes`). Bank transfer and office payment are not offered for hotels.

## Image sizes (multi-size upload)

Every uploaded JPEG / PNG / WebP / AVIF / GIF is kept as the original **plus resized copies** set in **Settings → Image sizes** (needs the `sharp` package):

| Key | Default | Fit |
|---|---|---|
| `thumbnail` | 245 × 156 | crop to size (admin thumbnail) |
| `small` | 500 wide | keep ratio |
| `medium` | 750 wide | keep ratio |
| `large` | 1000 wide | keep ratio |
| `xlarge` | 1920 wide | keep ratio |

- Per size: key (name in the API), label, width, height, fit (*Keep ratio*, *Crop to size*, *Fit + pad*), format (default / WebP / AVIF / JPEG / PNG / as uploaded), quality, in `srcset`, on/off. Up to 12 sizes. Options: make sizes on upload, default format (WebP) and quality (80), remove EXIF/GPS from copies, padding colour, which size is the admin thumbnail.
- Copies are never bigger than the original (a 600 px photo gets only *small* + *thumbnail*); EXIF rotation is applied; the original file is never changed.
- **Focal point:** in the Media Library click an image to set the part that *Crop to size* keeps; its sizes are remade.
- **Regenerate:** one image (Media Library → file → *Regenerate sizes*) or all (Settings → Image sizes → *Regenerate all images*, runs in the background with progress). New copies get new file names (no stale CDN / browser cache); copies of removed sizes are deleted. Deleting a file permanently also removes its copies.
- **API:** every media object (Content API, Store API, upload response) has `formats: { key: { url, absoluteUrl, width, height, size, mime, label } }` and `srcset` (sizes marked *in srcset* + the original), e.g. `<img src="{formats.medium.absoluteUrl}" srcset="{srcset}" sizes="100vw">`, plus `focalPoint`.

## TripQuickly Wallet, cancellation policy and validation

**TripQuickly Wallet** (WooCommerce → TripQuickly Wallet; one wallet per customer, shared by packages and hotels)
- The name customers see is set in WooCommerce → Settings → *Name customers see* (default **TripQuickly Wallet**). It is used in the admin, emails, system messages (`{wallet}` placeholder) and the Store API (`name`).
- Every credit and debit is a permanent ledger entry with the balance after it (`wc_wallet_txns`); nothing is edited or deleted. Kinds: cancellation refund, refund to wallet, team adjustment / promo, paid for a booking, credit expired, withdrawal (+ returned).
- **Paying with the wallet:** checkout `wallet: { key, amount | 'max' }` (packages: first the wallet, then Razorpay / office for the rest; installments count it as a payment) and hotel bookings (same field; the wallet pays what is due now first). The team can use it on manual orders (*Pay from the customer's wallet*), on the hotel front desk form, and as *Paid by: Wallet* in an order's Payments box. Settings → Wallet: on/off, packages / hotels, maximum % of a booking.
- **Refunds:** order and booking refunds can go *To the customer's wallet* (default ticked). Bookings the system cancels (not paid in time, payment could not start) return any wallet money in full.
- **Team credit / debit:** Customers → customer → TripQuickly Wallet (right *TripQuickly Wallet → update*), reason required; put a wallet on hold.
- **Expiry:** credits expire after the days set in Settings → Wallet (default 365, 0 = never); the credit that expires first is used first; customers are emailed before expiry (default 30 days); expired credit is taken off by the hourly job.
- **Withdrawals:** customers ask via `POST /api/store/wallet/:key/withdrawals` (`method: 'upi'` + `upiId`, or `'bank'` + `accountName`, `accountNumber`, `ifsc`); the amount is held at once; Store → Wallets → Withdrawals: approve, mark paid with the UTR (right *payout*), or reject (money goes back). Minimum withdrawal in Settings.
- **Store API:** the order (`GET /orders/:key`) and hotel booking show `wallet: { key, balance }`; `GET /api/store/wallet/:key` gives balance, expiring credit, statement and withdrawals.
- Rights (Roles → WooCommerce → *TripQuickly Wallet*): read; update (add / deduct); payout (withdrawals). On upgrade, roles that read customers can read wallets; roles that refund orders can update and pay out.

**Cancellation & refund policy**
- Packages (Store → Settings → Cancellation, admin driven): 31+ days before travel 0% · 16–30 days 25% · 8–15 days 50% · 4–7 days 75% · 0–3 days 100%. The charge is a % of the money paid so far; the rest goes to the customer's wallet. The team cancels from the order page (*Cancel booking*, may choose another %); customers via `GET /orders/:key/cancellation` (preview) and `POST /orders/:key/cancel` `{ confirm: true, reason }` (can be switched off).
- Hotels (Hotel settings → Cancellation, one policy for all hotels): 1+ day before check-in 0% · on the check-in day 100%. Non-refundable rates are always 100%; no-shows pay the whole booking. Cancelling (front desk or guest `POST /api/hotels/bookings/:key/cancel`) puts the paid amount minus the charge in the guest's wallet; the front desk can still change the fee.

**Validation & messages** (Store → Validation & messages)
- Form rules for *Package booking — customer*, *travellers*, *Hotel booking — guest* and *Customers*: required, min / max (length, or value for numbers), format (letters only, Indian mobile, PIN code, PAN, passport, letters & numbers, or your own regular expression) and the error message of each rule ({label}, {min}, {max}). Phone stays required; the built-in phone / email checks always run.
- Messages customers see (cart empty, booking window closed, sold out, payment, wallet, cancellation…) can be reworded; {placeholders} are filled in; empty = default.
- Content-Type Builder: every field has *Error messages* (required, too short / small / few, too long / big / many, wrong format, already used, other invalid value), used by the Content Manager and the API.

## Front desk (packages and hotels)
Two live overviews with charts — WooCommerce → Packages → **Front desk** (`/admin/plugins/woocommerce/front-desk`) and Hotels → **Front desk** (`/admin/plugins/hotel`).

- **Packages:** stat tiles (departing today, travelling in 7 days, upcoming orders, overdue money, due this week, waiting for the team); travellers per day for 14 days split by *paid in full* / *balance due* (click a day → its orders); upcoming orders by payment; payments to collect over the next 4 weeks; booked vs collected for 30 days; busiest packages; seat meters for fixed departures; and the lists *Departing today*, *Payment follow-ups* and *Waiting for the team*. Filter by package type. Users with assigned packages see only theirs.
- **Hotels:** stat tiles (arrivals, departures, in house, occupancy tonight, pending, balance due); tonight's rooms (staying on / arriving / free); occupancy for 14 nights (click → inventory); arrivals and departures for 7 days; booked vs collected for 30 days; upcoming stays by payment; where stays come from; a 14-day **stay timeline** (click a bar → booking); and the check-in / check-out / no-show lists. Users with assigned hotels see (and can pick) only those hotels.
- Charts are drawn on the server (`app/services/chartSvg.js`): no chart library, colours checked for colour-blind readers in light and dark mode, a tooltip on hover or keyboard focus (`public/js/viz.js`) and **Show as table** under every chart. Money charts are hidden for roles that may not see amounts.
- Orders list: `?travel=YYYY-MM-DD` shows orders travelling on that day.

## Referral codes (refer a friend)
Plugin **Referral codes** (Plugins page; menu WooCommerce → Referrals). Every customer gets a **unique code** (e.g. `TQ-7K2M9P`). When a **new customer** uses it and their first booking qualifies, **both** get money in their **TripQuickly Wallet** automatically — redeemable on any future package or hotel booking.

- **Using a code:** send `referralCode` with `POST /api/store/checkout` or a hotel booking; or before booking `POST /api/store/referrals/apply { code, email | phone, name?, walletKey? }` (the next booking with that email / mobile is linked). Check first with `POST /api/store/referrals/validate { code, email?, phone? }`. The team can also add a referral (Referrals → Add referral).
- **Rewards (Referrals → Settings):** sender and receiver each get a fixed ₹ amount or a % of the booking (with an optional cap). Credited when the booking gets its *first payment*, is *paid in full* (default) or the *trip is completed*; packages and / or hotels; smallest qualifying booking; reward credit expiry.
- **Automatic debit:** if the qualifying booking is cancelled, refunded or a no-show within the reverse window (default 30 days; 0 = any time), both rewards are taken back from the wallets. What was already spent is recorded as a shortfall; a wallet never goes below zero. After the window the reward is final.
- **Rules:** new customers only; the sender's own email / mobile is refused; a customer can be referred once; limits per sender (total and per month — the receiver is still rewarded); a used code waits N days for a booking, then expires; optional **manual approval** before money is credited; emails to both customers.
- **Admin:** Overview with charts (referrals per week, status, code → booking, top senders); Referrals (filter, search, detail with timeline; approve, reject, reverse with a reason, check bookings now); Codes (search, change to a custom code, disable with a reason, create codes for all customers); a *Referral code* panel on every customer page. Nothing is deleted.
- **Store API:** `GET /api/store/referrals/program` (rules), `GET /api/store/referrals/me/:walletKey` (the customer's code, share link, rewards and referrals — friends shown by first name only).
- Rights (Roles → WooCommerce → *Referral codes*): read; update (add, codes, reject); reward (approve, reverse); settings. Super admins have all rights; give other roles access in Roles.
- Background check every 10 minutes (when `JOBS_ENABLED`): pays out referrals whose booking qualified without an event (e.g. office payments), expires old ones and makes old rewards final.

## Agents (agent reference-code bookings)
Plugin **Agents** (Plugins page; menu WooCommerce → Agents). Travel agents bring customers with their own coupon codes or agent code; every booking made that way is credited to the agent with a commission.

- **Agent role & login:** adding an agent (Agents → New agent) creates an admin login with the **Agent** role (only the *Agent portal* right) and emails a link to set the password (valid 7 days; *Send sign-in email* sends a new one). Agents sign in at `/admin`, land on their portal and see only their own pages. Suspending an agent switches their login and coupons off; reactivating switches them back on.
- **Applications:** `POST /api/store/agents/apply { name, email, phone, company?, city?, state?, gstin?, pan?, message? }` — the team approves or rejects (Agents → waiting). Setting: *Agents can apply online*.
- **Coupons:** each new agent gets a coupon (code = agent code, default 5% off packages & hotels — Settings). The team can add more per agent (discount, packages / hotels, end date, uses); they are normal WooCommerce coupons (*More rules* opens them). Agents may make their own coupons when allowed, up to a set % and number. Customers can also give the agent code without a discount: `agentCode` with `POST /api/store/checkout` or the hotel booking; check it with `GET /api/store/agents/code/:code`.
- **Commission:** tiers by the agent's sales in the last 12 months (default Silver 0+ 5% / 8%, Gold ₹5L+ 7% / 10%, Platinum ₹15L+ 9% / 12% — packages / hotels), a fixed tier, or the agent's own rates. Calculated on the booking amount without taxes (or with — setting) and fixed on the booking when it is made. Statuses: *Pending* → *Earned* when the booking is paid in full or the trip is done (setting) → *Paid*. Cancelled before payout → *Cancelled*; cancelled after payout → *Reversed* and taken from the next payout (*Recovered*). The team can credit an existing booking to an agent, change a commission (with a reason), approve early or cancel it.
- **Payouts:** Agents → Payouts lists agents with earned commission; *Create payout* takes earned commission minus reversed commission, deducts **TDS** (default 2% under section 194H, 20% without PAN — confirm with your accountant) and needs the agent's bank / UPI details (account number stored encrypted). Mark paid with the UTR; cancel to release the commission. Minimum payout setting. Statement page with print / PDF.
- **Agent portal:** Dashboard (customers booked, sales, commission pending / earned / paid, tier progress, monthly sales, commission split, what customers book, codes, latest bookings); **Front desk** (customers travelling per day for 14 days, trip timeline, travelling today, balances still to pay); My bookings (+ commission statement CSV); My coupons; Payouts (statements); My profile (details, PAN / GSTIN, bank / UPI). Customers are shown as “Meera R.” unless *Agents see their customers’ full names* is on.
- **Team dashboard:** active agents, agent sales this month, commission pending / to pay / paid, TDS this financial year; agent sales by month (packages / hotels), commission by status, top agents, agents by tier, packages vs hotels, best sellers, applications and agents to pay. A small *Agents* card is on the main dashboard.
- Rights (Roles → WooCommerce → *Agents*): read; create; update (agents, status, coupons); commission (credit / change); payout (payouts, bank details); settings. *Agent portal*: given to the Agent role automatically.
- Background check every 10 minutes (when `JOBS_ENABLED`): earns commission when trips are done, follows cancellations, and credits bookings made with agent coupons that were missed.
- Core: menu items can have `portalFor: ['agent']` — those roles get a sidebar with only their portal pages; plugins can send users to their own home page with the `admin.home` hook.

## Email & SMS notifications (MSG91)
Plugin **Email & SMS notifications** (menu *Email & SMS*). Any change can send an email and / or an SMS through admin-written templates.

- **Events:** content — entry created, updated, published, moved to the Trash, restored, deleted (any content type, or one type); package orders — placed, status changed (e.g. only *Cancelled*), payment received, refunded; hotel bookings — made, status changed, changed; TripQuickly Wallet credited / debited; referral rewarded / reversed; agents — applied, added, approved / suspended, booking with their code, commission paid; admin user added / removed, account locked, files uploaded; contact-form enquiry.
- **Rules** (Email & SMS → Rules): event + optional filter → Email template and / or SMS template → recipients: the person in the event (customer, guest, agent, sender / receiver of a referral, the email / phone in an entry), the user who made the change, users of a role (email), team contacts, or listed emails / numbers. 13 starter rules and their templates are included, all **off**.
- **Super Admin only (“in the Super Admin’s hands”):** the master switch, Email and SMS channels, test vs live SMS, the MSG91 auth key (stored encrypted, never shown), switching each rule on / off, and the shield. Other roles with *Email & SMS notifications → update* write templates, prepare rules (new rules start off), send tests and resend messages.
- **Email templates:** subject + HTML with `{{placeholders}}` (`{{order.number}}`, `{{order.total|money}}`, `{{order.travelDate|date}}`, `{{customer.name|first|default:"there"}}`); values are HTML-escaped and scripts are refused; optional branded layout (header colour, footer). Live preview with example data per event, the list of placeholders, and *Send test email*.
- **SMS templates (MSG91, DLT):** the MSG91 template ID (DLT-approved, created in the MSG91 panel), optional sender ID, the approved text with `##var1##`, and the variables sent to MSG91 (each filled from placeholders, max 30 characters). Sent with the MSG91 Flow API (`POST https://control.msg91.com/api/v5/flow/`, `authkey` header). *Send test SMS*.
- **Shield:** master / channel switches; test mode (log only); outside Production real SMS only to the test numbers; daily SMS limit (protects the MSG91 balance); SMS per number per day; emails per address per hour; the same message to the same person is not repeated within N minutes; SMS quiet hours (they wait until the end); Indian mobile numbers only unless international is allowed; failed messages are retried 3 times (5 and 10 minutes apart).
- **Delivery log:** every message with its status (sent, test, stopped by the shield + reason, failed + MSG91 error, queued), MSG91 request id, the email as sent; recipients partly hidden; *Send again*. Overview page with messages per day, delivery status, top events and latest failures.
- Background sending every minute (when `JOBS_ENABLED`) for quiet-hour and retried messages. Existing built-in emails (order emails, password reset …) keep working as before.

## Hotel (hotel booking)

**Hotel booking is part of the WooCommerce plugin** (code in `app/plugins/woocommerce/hotel/`): the Plugins page shows one **WooCommerce** plugin with one on/off switch, and **one WooCommerce menu** holds packages and hotels: Orders, Customers; *Packages* (Packages, Inventory); *Hotels* (Front desk, Hotels & rooms, Inventory); *Packages & hotels* (Festival & offers, Reviews, Coupons, Reports, Taxes, Settings). Package and hotel coupons are managed together on **Coupons** (tabs All / Packages / Hotels). The shared pages have a **Packages / Hotels** switch at the top (Settings: *Store & packages* / *Hotel booking*); the menu opens the first one you have permission for. A plugin menu item may give `links: [{ url, perm }]`, `match`, `exact`, `heading`. Hotel pages keep their addresses (`/admin/plugins/hotel/…`), the Hotel API stays at `/api/hotels`, and hotel settings, data and permissions (now in the WooCommerce group of Roles & Permissions) are unchanged. *After updating, delete the old folder `app/plugins/hotel` — it is no longer used (the loader skips it and logs a reminder).*

It works like the big booking sites, but runs inside this CMS. Customers are the same WooCommerce customers, so a guest's hotel stays show on their WooCommerce customer page. Coupons and online payments (Razorpay, bank transfer, pay at office) also come from WooCommerce, and the plugin adds **Pay at the hotel**.

| Section | What it does |
|---|---|
| **Front desk** | Today's arrivals, departures and guests in house; guests who did not arrive (no-shows); pending bookings; occupancy for the next 7 nights. One-click check-in, check-out and no-show. |
| **Hotel coupons** | WooCommerce coupons have **Applies to: Packages & hotels / Packages only / Hotels only**. Hotel rules (shown for hotel coupons): **hotels** (none = all), **room types** (only those rooms get the discount), **minimum nights**, **stay dates from / until** (every night must be in the window), and the discount type **Fixed discount per room-night** (e.g. ₹500 × 2 rooms × 3 nights). The Coupons page has **All / Packages / Hotels** tabs and a *For* column; the menu's **Hotel coupons** opens the Hotels tab. A hotel-only coupon is refused in the package cart and a package-only coupon in hotel bookings, with a clear message. Website / app: send `coupon` with `POST /api/hotels/quote` and `/api/hotels/bookings` — the quote returns `coupon { code, type, typeLabel, discount }` or `errors.coupon`; `/api/hotels/meta` lists `coupons.types`. Coupons saved earlier with `hotel:<id>` in Packages keep working and show as chosen hotels. Import / export columns: `applies_to`, `hotel_ids`, `room_type_ids`, `min_nights`, `stay_from`, `stay_to`. |
| **Hotel bookings** | No separate Bookings tab: open **WooCommerce → Orders → Hotel bookings** (a switch next to *Package orders*). List with filters: status, hotel, payment, source, stay or booking dates. **Add bookings from WooCommerce → Customers**: the page has **Add package booking** and **Add hotel booking** at the top (choose or add the customer on the form — both forms have the same customer search), and each customer row has **+ Package booking** and **+ Hotel booking**. Each booking still opens its full page (check-in / out, payments, changes). **Price change by date range:** on the New booking form each room has **Price change** — Increase % / Decrease % / Increase ₹ per night / Decrease ₹ per night — with a value and **From / To** nights (empty = the whole stay; the dates must be nights of the stay). Only those nights change; the change is applied after festival prices and offers, and tax is worked out on the new night price. The quote shows each change, the booking page shows a *Price −10% · dates* badge and the change per night, and changing the stay dates later keeps the change for its nights. Website / API guests cannot set price changes.
| **Availability & rates** | Calendar of room types × dates showing rooms left and booked, and the price of every rate plan. **Bulk update** for a date range or chosen weekdays: price per rate plan, rooms to sell, stop sell, minimum stay, closed to arrival / departure. |
| **Hotels & rooms** | Hotel details are the **Hotel** collection type (Content-Type Builder › Collection types, API id `hotel-property`), edited in Content Manager. Its fields are grouped into components that can be changed in the builder: `hotel.location`, `hotel.contact`, `hotel.policies`, `hotel.amenities`, `hotel.highlight` (repeatable) and `hotel.nearby-place` (repeatable). The type also has star rating, hotel class (Budget … Super Deluxe … Luxury), property type, themes, **destination** (the nested Destination type), photos and SEO. Saving, publishing, unpublishing, moving to the Trash or restoring an entry updates the booking engine automatically. A hotel with upcoming bookings cannot be moved to the Trash. **Rooms are a component field (since this version):** the Hotel type has a repeatable **Rooms** field (component `hotel.room`) — see “Rooms and package data in the Content-Type Builder” below; it replaces the Rooms & rates tab, which only comes back if an admin removes the Rooms field. *Older behaviour, kept as fallback:* opening a hotel showed two tabs — **Details** and **Rooms & rates**. The Rooms & rates tab lists every room type in a box that opens to edit it in place (room, inventory & occupancy, photos & amenities, and its rate plans), plus **Add room type**, the open / close for booking switch and links to Availability, Bookings and Room options. Each box saves on its own and you come back to the same tab and room (`#room-12`, `#rate-5`); the top Save / Publish buttons save the hotel details. On a new hotel the tab asks you to save first. (Any plugin can add a tab to an edit page: an `entry.editorPanels` panel with `placement: 'tab'`, `tab`, optional `badge` and `scripts`; `entry.newEditorPanels` for unsaved entries.) **Room options** (Hotels & rooms → Room options): the lists behind room types are managed in the dashboard — **room categories, bed types, room views, meal plans and room amenities**: rename, add, or clear a name to remove (rooms that use a removed option keep it); each option shows how many rooms use it. On the room form, **Add amenity** creates new amenities on the spot (comma-separated) and ticks them. The Hotel API `/api/hotels/meta` returns all lists (`roomCategories`, `bedTypes`, `roomViews`, `mealPlans`, `amenities.room`), and rooms return `viewLabel`. **Inventory & occupancy** has an example box and sub-titles (Rooms to sell · Guests per room · Extra guest charges) with an example on every field. **Rate plans — three prices:** ① **Normal day price** (required), ② **Different weekend price** (switch on, price and weekend nights, e.g. Fri & Sat), ③ **Some dates or date ranges** (rows: first night, last night — empty = one night, ₹ / night, label; ranges may not overlap). Order: special date → weekend → normal day; festival prices and prices typed in Availability & rates still apply on top, and the calendar marks rate-plan date prices. API / import: `datePrices: [{ from, to, price, label }]`; the room-types export has a `date_prices` column. The plugin page and the editor tab manage **room types** (bed, size, view, number of rooms, room numbers, occupancy, extra adult / child price, amenities, photos), **rate plans** (meal plan EP / CP / MAP / AP / all-inclusive, price, weekend price, full / deposit / pay-at-hotel, refundable, free-cancellation days and fee, min / max stay, booking window), and opening or closing the hotel for booking. Hotels made before this version were moved to the content type once, automatically. |
| **Festival & offers** | **Festival / season prices** for stay nights, e.g. Diwali 29 Oct – 3 Nov +30%, New Year's Eve ₹9,999, Monsoon −20%. Each one: set a fixed price, or increase / decrease by % or ₹; optional weekdays only; chosen room types and rate plans; a priority for overlapping festivals. **Time offers (sale)**: one offer covers one or more booking days and has **several time slots per day, each with its own sale price**, e.g. 10:00–12:00 ₹2,999, 18:00–20:00 25% off, 21:00–23:59 ₹500 off. Each slot can have a room limit (the first N rooms; after that, the regular price). Offers also have optional stay dates, minimum nights, rooms and rates, and a badge. Slots must not overlap, within an offer or with another offer for the same rooms. Switch offers on and off, copy them (e.g. for another day) or delete them. **Every festival price and offer applies to all hotels (default — also hotels added later), to chosen hotels, or to one hotel**, and can be narrowed by room category (e.g. Deluxe and Suite in every hotel), meal plan (EP/CP/MAP/AP/AI) or specific room types and rate plans. The list shows every rule, or filter by hotel (rules for all hotels are always included). |
| **Categories & locations** | Now **content types in the Content-Type Builder**, like Destination and Package Category: **Hotel Category** (`hotel-category` — kind *Hotel class / Property type / Theme*, optional parent, sort order, description, image) and **Hotel Location** (`hotel-location` — Country › State › Region › City › Area, unlimited nesting with *parent*, read-only level & full path, optional link to a Destination). Edit them in the Content Manager (drafts, Trash, Import / Export, REST API, add your own fields). A Hotel entry links them with **categories** (many) and **hotel_location** (one). Existing categories and locations were moved once (same names & slugs, published) and each hotel's links were filled in; roles that managed “Categories & locations” got the same rights on both types. The booking engine keeps a fast copy for search & filters — unpublished or trashed entries are hidden there. The old *hotel_class / property_type / themes* dropdowns of the Hotel type are kept (nothing deleted) and marked as replaced; remove them in the Content-Type Builder when you no longer need them.
| **Reviews** | One review system for **packages and hotels**: **WooCommerce → Reviews** (see *Reviews* under WooCommerce). Old hotel reviews were copied there once; the old table is kept. |
| **Reports** | Occupancy, ADR, RevPAR, room revenue per night, bookings, cancellation rate, amount collected, cancellation fees, average stay, lead time; split by hotel and by source. |
| **Pay the rest online later** | Bookings paid at the hotel or part paid online can pay what is still due online at any time until check-out — the whole balance or a part (min ₹1): `POST /api/hotels/bookings/{key}/pay` { amount? } (or signed in: `POST /api/v1/customer/me/hotel-bookings/{ref}/pay`) → Razorpay Checkout options → `POST /api/hotels/bookings/{key}/razorpay/verify`; the Razorpay webhook records it too, and the checkout reply plus the webhook together record it once. The same amount asked again within 30 minutes reuses the Razorpay order. The booking shows `payOnline: { canPay, balance, url, message }`. Not for cancelled / checked-out bookings, or a guest's Razorpay booking whose first payment is still open. A payment arriving after a cancellation is not counted (a note and an email ask the team to refund it); an amount above what is due is recorded with a note to refund the extra. Each one is kept in `hotel_payment_orders`. Switch: Hotel settings → *Guests can pay the rest online later*. |
| **Settings** | Booking number prefix; hold times for unpaid bookings; automatic confirmation; Pay at the hotel; longest stay; rooms per booking; booking window; age below which children stay free; GST slabs; emails; link to a "manage booking" page. |

**Price of a room-night**, in this order:
1. Rate plan price (weekday or weekend).
2. Festival price (the highest priority wins when festivals overlap).
3. A price typed for that date in Availability & rates, which always wins.
4. The time offer live at the moment of booking. It applies to the room rate only; extra guests are not discounted.

The booking keeps the sale price, including when the dates are changed later. Cancelling frees the sale room for the next guest. Quotes and bookings show the regular price, the sale price, the festival name, the savings, and when the offer ends. `GET /api/hotels/:slug/offers` lists current and upcoming festivals and offers with today's slots and rooms left, for banners and countdowns. Times use the app time zone (`APP_TIMEZONE`). Each rule there says `allHotels`, plus its `roomCategories` and `mealPlans`.

**Booking rules applied everywhere (API and admin)**
- Each room type and night must still have rooms to sell. Rooms are re-checked when the booking is saved, so the last room cannot be sold twice.
- Occupancy limits, minimum and maximum stay, advance booking window, stop sell, closed to arrival / departure, and up to 30 nights.
- **GST per room-night by price slab.** The default follows Indian hotel GST: up to ₹1,000 exempt, up to ₹7,500 5%, above that 18%. Check this with your accountant; you can change it in Settings.
- Coupons from WooCommerce. Add `Hotel: <name>` to a coupon to limit it to that hotel; unrestricted coupons work for hotels too.
- **What is due at booking:** full, a deposit, or nothing (pay at the hotel).
- **Cancellation policy:** a snapshot is saved with each booking (free until …, then a percentage; no-show charged in full).
- **Holds:** unpaid online bookings release their rooms after the hold time (30 minutes for Razorpay, 24 hours for bank transfer, by default).
- Early check-out releases the remaining nights. Cancellations and no-shows release the rooms.
- Guest emails for received, confirmed, changed and cancelled bookings; a team email for new and cancelled bookings.
- Every change is recorded in the Audit Log (category *Hotel*).

**Hotel API** (`/api/hotels`, same `x-api-secret` header)

| Endpoint | Use |
|---|---|
| `GET /meta` | Categories, location tree, amenities, meal plans, currency |
| `GET /?location&city&q&stars&category&amenities&checkIn&checkOut&adults&children&rooms&minPrice&maxPrice&sort&page` | Search. With dates, only hotels with rooms free, with the lowest total. `sort`: `price`, `-price`, `rating`, `stars` |
| `GET /:slug?checkIn&checkOut&adults&children` | Hotel page: photos, rooms, rate plans with live price, rooms left, policies, reviews |
| `GET /:slug/availability?checkIn&checkOut…` | Only the room offers |
| `GET /:slug/reviews` | Approved reviews (paged) |
| `POST /quote` | `{ hotelId, checkIn, checkOut, rooms: [{ roomTypeId, ratePlanId, adults, children, childAges }], coupon }` → price per night, GST, total, pay now / at hotel, cancellation policy, payment methods |
| `POST /bookings` | Quote fields + `customer { name, email, phone }`, `guests`, `specialRequests`, `arrivalTime`, `paymentMethod` → booking + payment (Razorpay checkout options, or bank instructions) |
| `POST /bookings/:key/razorpay/verify` | `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` |
| `GET /bookings/:key` | Booking status, totals, balance, what cancelling would cost |
| `POST /bookings/:key/cancel` | Without `{ "confirm": true }`: preview the fee and refund. With it: cancel |
| `POST /bookings/:key/review` | `{ rating, title, body, tripType }` after the stay |

Razorpay webhooks still go to the WooCommerce webhook URL; hotel payments are matched there automatically.

**Permissions** (Roles & Permissions):
- **Hotel** content type: create, read, update, delete and publish hotel details, like any content type. Admin, Editor and Author get defaults.
- **Content-Type Builder:** a role that may manage the schema can add, change or remove Hotel fields and components. New fields appear in the admin editor and in both APIs:
  - `/api/hotel-properties`
  - `details` in `GET /api/hotels/:slug`
- **Hotel** plugin sections, each with its own create / read / update / delete:
  - Availability & rates: *delete* resets dates back to the standard rates.
  - Reviews: *create* lets the team add a review, e.g. feedback received by phone.

Each section can be given to a role on its own:
- Bookings
- Hotels & rooms
- Availability & rates
- Festival prices & offers
- Reviews
- Reports
- Settings

Hotel categories and locations use the content-type permissions of **Hotel Category** and **Hotel Location** (Roles & Permissions → Content).

**Import / Export**
- Bookings, hotels, room types & rate plans, and reviews can be exported.
- **Rates & availability** can be imported: date, room type, rate plan, price, rooms, stop sell, minimum stay. Export it, change it in Excel, and import it back.
- Categories and locations can be imported too.

## Website pages (the HTML templates as page blocks)

The **Website pages** plugin (`app/plugins/website`) shows every published entry of **Content → Page** at `/<slug>`, in the design of the HTML templates. Each part of a page is a reusable block (component `website.*`).

| Template | Page | Template | Page |
| --- | --- | --- | --- |
| index.html | `/home` | tour-detail.html | `/tour-detail` |
| homestay.html | `/homestays-villas` | hotel-list.html | `/hotel-list` |
| hotel.html | `/hotels` | hotel-detail.html | `/hotel-detail` |
| enquiry.html | `/enquiry` | my-trips.html | `/my-trips` |
| about.html | `/about-us` | profile.html | `/profile` |
| contact.html | `/contact-us` | tq-coin.html | `/tq-coin` |
| gallery.html | `/gallery` | refer-a-friend.html | `/refer-a-friend` |
| holiday.html | `/holiday-packages` | | |

- **Edit a page:** open it under Content → Page. *Sections* holds the blocks: change texts and pictures, add, move, copy or remove blocks. A page without blocks shows its title and content (FAQ, policies).
- **Logo, menu, phone numbers, footer:** single type **Header & Footer**.
- **First start:** missing blocks, pages and pictures (Media Library folder "Website") are created at the next server start, or with `npm run website:install`. Each page is filled in once; what an editor changes, empties or deletes stays that way. **Website pages → Bring back** restores missing or empty pages.
- **Enable / disable (Super Admin only):** the whole website on the admin **Dashboard** (box *Website*) or under **Website pages**; single pages under **Website pages**. Visitors get "Page not found", menu and footer leave the page out, and its content is kept. The REST API is not affected. Changes are in the Audit Log.
- **Forms:** the enquiry, "Customized Tour" and "Get a Call Back?" forms arrive in **Enquiries → Contact messages** (`POST /site/enquiry`, only from the website itself, same limit per hour as the contact form).
- **Address `/`** opens the admin. `WEBSITE_AT_ROOT=true` shows the page `home` there.
- **Still sample content:** tours, hotels, trips, coins and profile are the texts of the templates, and the login pop-up accepts any 4 digits. They are not connected to the packages, hotels, bookings and customer sign-in of this project yet.

**Add a block:** describe its fields in `blocks.js` (`BLOCKS`), add the view `app/views/website/blocks/<name>.ejs` (block data = `b`, helpers = `h`, shared parts in `../partials`) and restart. Stylesheets, scripts and pictures are in `public/site`; a page loads only the files its blocks name.

## Contact Us form

The **Contact Us Form** plugin (on by default) receives messages from your website and apps. Your team reads them under **Enquiries → Contact messages**.

**API** — send the same `x-api-secret` header as the other APIs:

```http
POST /api/contact
Content-Type: application/json

{ "name": "Ravi Kumar", "email": "ravi@example.com", "phone_no": "+91 98765 43210",
  "place": "Pune", "message": "We are 4 people looking for a 5-day Kerala trip.", "website": "" }
```

- `201 { data: { reference: "CQ-000123", message: "Thank you! …" } }`
- `422 { error: { message, details: { errors: { name, email, phone_no, place, message } } } }`: show each error under its field.
- `429` too many messages from one network. The `Retry-After` header says how long to wait.
- `GET /api/contact` returns which fields are required, the length limits and the thank-you text, so forms can follow the admin settings.

**Server-side validation**

| Field | Rule |
|---|---|
| `name` | always required; 2–100 letters (any language), spaces and `. ' -` |
| `email` | valid address format, max 254 characters; common typos like `gmial.com` get a "Did you mean…?" message |
| `phone_no` | **India:** 10 digits not starting with 0, written with or without `+91`, `91`, `0` or `0091` (98765 43210, 011 2345 6789). **International:** `+` or `00` and a real country code, 8–15 digits in total, with extra checks for +1, +44 and +971. Spaces, dashes and brackets are allowed. Saved as `+919876543210`, with a readable copy, the country code and the type (mobile, landline or international) |
| `place` | 2–100 characters: letters, numbers, spaces and `, . - ( ) / &` |
| `message` | 10–2,000 characters; no HTML; at most 2 links (configurable) |

By default, email, phone and place are optional, but a message must include an email **or** a phone number so you can reply. Under **Contact form settings** you can make each field Required, Optional or Hidden. The same page sets the thank-you text, the email alerts (to one or more addresses), the messages-per-hour limit and the number of links allowed.

**Spam protection:** a limit of messages per hour from one network (default 5); a hidden `website` field, whose messages go to *Spam* while the sender still sees success; the same message from the same person within a day is saved once.

**Inbox:** messages have the statuses New, Read, Replied and Spam. Opening a message marks it Read. From a message your team can reply by email, call, or open WhatsApp, and add an internal note. You can search by name, email, phone, place, message text or reference, and filter by date. Deleting moves a message to the Trash, where it can be restored. Messages can be exported (CSV, Excel, PDF, JSON, XML). New messages also show on the dashboard. The permissions are *Contact messages*: read, update and delete. Every received message and every change is recorded in the Audit Log (category *Contact*).

## Import / Export (CSV, Excel, PDF, JSON, XML)

Every section has **Export** and (where it makes sense) **Import** buttons, and **Import / Export** in the sidebar lists them all.

| Section | Export | Import |
|---|---|---|
| Every collection type | ✓ (the list's search, status and filters are kept) | add / update by ID / update-or-add by a unique field (slug, unique fields) |
| Single types | ✓ | ✓ (first row) |
| Media Library | ✓ (file details, not the files) | update name, alt text, caption, folder |
| Users | ✓ (never passwords) | add / update by email or ID |
| Audit Log | ✓ (filters kept) | — |
| WooCommerce Orders | ✓ (tab and filters kept) | — (use **New order**) |
| WooCommerce Customers | ✓ (with orders & total spent) | add / update by email |
| WooCommerce Coupons | ✓ | add / update by code |
| WooCommerce Package data | ✓ (prices, persons, sales, travel dates) | update |
| WooCommerce Reports | ✓ (chosen period) | — |

- **Formats:** export to CSV, Excel (.xlsx), PDF, JSON and XML; import from CSV (comma, semicolon or tab), Excel (.xlsx), JSON and XML. Files are built by the app itself (`app/services/dataFormats.js`) — no extra packages.
- **Safe imports:** the file is checked first and nothing is saved until you confirm. The preview shows every row as *New*, *Update*, *No change* or *Error* (with the reason). Rows with errors stop the import unless you tick *Skip rows with errors*. Imports never delete anything.
- **Partial updates:** only the columns in the file are changed. Empty cells keep the current value (or clear it, if you choose). Exports can be imported back unchanged — a re-import shows *No change*.
- **Permissions:** export needs *read*; import needs *create* and/or *update* on that section (WooCommerce sections use their own role permissions). Publishing during import needs *Publish*.
- **Templates:** the import dialog offers a template (CSV / Excel / JSON / XML) with the right column names.
- **Limits:** exports up to 20,000 rows; imports up to 5,000 rows or 10 MB per file.
- **PDF** is for printing: it fits up to 12 columns and uses Helvetica, so non-Latin letters (e.g. Hindi) print as “?”, and ₹ prints as “Rs.”. Use Excel or CSV to keep everything.
- Every export and import is recorded in the **Audit Log** (category *Data*).

Plugins can add their own section with `dataTransferService.register({ key, label, canExport, columns, rows, import: { modes, plan, save } })` — see the header of `app/services/dataTransferService.js`.

## Item order: dynamic zones & repeatable components
The admin decides how blocks are ordered, per field, in **Content-Type Builder → field → Dynamic zone** (or a **Repeatable** component):

- **Order in the “Add a component” list** (dynamic zone): drag the chosen components by ⠿ or use ↑ ↓. Editors see them in this order when they add a block.
- **Item order when editors add or edit entries:**
  - **Manual** (default): in the entry editor, drag a block by its ⠿ handle, use ↑ ↓, or type a number in its position box to move it there. The order saved is the order the API returns.
  - **Automatic**: pick a field to sort by and the direction. Text uses natural order (Day 2 before Day 10), choice fields follow their list order, dates sort by date, and empty values always go last. Dynamic zones can also sort by **component type**, following the list order above. The editor re-sorts when you leave a field; the server sorts again on save, and the API also returns entries saved earlier in the new order.
- The API version info (`GET /api/v1`) shows each dynamic zone and repeatable component field's `order`: `{ "mode": "manual" }` or `{ "mode": "automatic", "field": "day_no", "dir": "asc" }`.

## Content type & component icons (line icons, Font Awesome, emoji)

**Content-Type Builder → a type or component → Icon → Choose icon** opens a picker with three libraries and one search box:

- **Line icons** – the built-in set (stored as `i:<name>`).
- **Font Awesome** – all ~2,000 Font Awesome Free 7 icons, with Solid / Regular / Brands filters and 68 categories (opens on *Travel + Hotel*). Stored as `fa:<style>:<name>`, e.g. `fa:solid:plane`, `fa:brands:whatsapp`.
- **Emoji** – ~1,900 emoji in 9 groups, searchable by name and keyword (e.g. "beach", "hotel"), with a skin-tone choice. Any other emoji can be pasted; flags and family emoji are kept whole.

Search matches names and keywords; **Enter** picks the first result. Your recently used icons appear at the top. The chosen icon shows in the sidebar, dashboard, builder, content pages and Trash.

Font Awesome is bundled in `public/vendor/fontawesome` (no CDN; icons CC BY 4.0, fonts SIL OFL 1.1, see its `LICENSE.txt`). The picker's icon and emoji lists (`public/vendor/fontawesome/icons.json`, `public/vendor/emoji/emoji.json`) are only downloaded when the picker opens. The server only accepts Font Awesome names that exist in that list. Front-end apps reading a schema's `icon` from the API should handle the same three formats (load Font Awesome Free to show `fa:` values).

## Enumeration fields: searchable dropdown, add new values while editing

Every **Enumeration** field is a **searchable dropdown** in the entry editor: click it, type to filter, and pick. A single-select field takes one value (or *None*); a multiple-select field shows checkboxes with a counter, min / max, *Select all* and *Clear*, and the chosen values as chips. Arrow keys, Enter and Esc work.

## Relation fields: WordPress-style checkbox box

**Relation** fields in the entry editor look like the Categories box of a WordPress post: a scrollable list of entries with **checkboxes** (one-to-many / many-to-many) or **radio buttons** (one-to-one / many-to-one), a **search** box, and **All / Selected (n)** tabs. Chosen entries are listed first; up to 200 entries are shown A→Z, search finds the rest.

### Adding new values

Every **Enumeration** field (dropdown or checkboxes, in collection types, single types and components) shows **+ Add new value** in the entry editor. Type the value and press **Add** (or Enter): it is added to the field's list of values for everyone, saved straight away, and selected in the entry you are editing — no trip to the Content-Type Builder needed.

- Anyone who can create or edit entries of that type can add values. Duplicates (any upper / lower case) are not added — the existing value is selected instead.
- To keep a fixed list, open the field in the **Content-Type Builder** and switch off **Allow adding new values while creating / editing entries**.
- Each added value is recorded in the Audit Log as a schema change.

## Featured posts

Every **collection type** has a built-in **Featured** flag (column `is_featured`, added automatically to existing tables at start-up):

- **List table:** a ★ switch in the *Featured* column activates / deactivates an entry instantly (needs the *update* permission). The **★ Featured** tab shows only featured entries; *Featured* is also available in **Filters** and as a sortable column.
- **Editor:** the **☆ Feature / ★ Featured** button in the header.
- Turning it on/off does not change the entry's content or its *Updated* date; it is recorded in the audit log (`content.feature` / `content.unfeature`). Duplicates start un-featured.
- **API:** every entry has `isFeatured`; filter with `?filters[isFeatured][$eq]=true`, sort with `?sort=isFeatured:desc`, and set it on create/update with `"isFeatured": true`.

---

## Content lists: filters & pagination

Every collection type's entry list has:

- **Filters** (button next to the search): add as many conditions as you need — *field · condition · value* — and choose **Match all (AND)** or **any (OR)**. Conditions depend on the field: text (contains, is, starts with, is empty…), numbers (=, >, <, between…), dates (on, before, after, between — in the app time zone), yes/no, enumerations, single relations (pick the related entry) and single media (set / missing), plus ID, Created by, Created, Updated and Published. Active filters show as chips you can remove one by one; filters are kept in the URL, so a filtered list can be bookmarked or shared.
- **Pagination**: « First · ‹ Previous · page numbers (with …) · Next › · Last », *Showing 101–120 of 397*, **Go to page** and **Rows per page** (10 / 20 / 50 / 100). Sorting, search, status and filters are kept while paging.

---

## Time zone

The app runs in **Asia/Kolkata** by default (`APP_TIMEZONE` in `.env`, any IANA name such as `Asia/Dubai` or `Europe/London`). The admin shows and enters every date-time (fields, scheduled publishing, lists, media, trash) in that zone, whatever the browser's own time zone is. The database and the REST API keep **UTC** (ISO-8601, e.g. `2026-11-16T03:30:00.000Z` = 09:00 IST), so React / Flutter apps convert to the viewer's local time as usual.

---

## TripQuickly Wallet — balance sheet

**WooCommerce → TripQuickly Wallet → Balance sheet** (tab), or **Customers → a customer → TripQuickly Wallet → Balance sheet** for one customer. Needs *TripQuickly Wallet → Read*; amounts follow *Sensitive data → See prices* and phone / email *See customer phone & email*.

- **Period:** this financial year (1 April – 31 March, default), last financial year, this month, last month, this quarter, all time or custom dates — days in the app's time zone (`TIMEZONE`, Asia/Kolkata).
- **All customers:** opening balance, + credits, − debits, closing balance per customer, with a total row, *Movement by kind* (cancellation refunds, team credits, promos, referral rewards, payments, withdrawals, expiry …), search, "show" (with a balance or entries / with money at the end / with entries in the period / every wallet) and sort. *Single customer* box opens one statement by phone, email, name or #id.
- **Single customer (statement):** opening balance, every entry with its reference (order, hotel booking, withdrawal) and running balance, closing balance, unused credit that will expire.
- **Ledger check:** the sheet is rebuilt from the wallet ledger (entries are never edited). It checks every entry's "balance after" against the running total and, for a period ending today, the wallet's current balance — differences are listed with a link to the customer.
- **Export:** CSV, Excel, PDF (the period and filters are kept) and **Print**. The all-customers sheet is also on Import / Export.

## API Endpoint Management (Super Admin)

Plugin **API Endpoint Management** (always on) — sidebar **API Endpoint Management → API endpoints**. Only the Super Admin sees and uses it; every page and form checks the role on the server (other roles get 403). Plan and progress: `docs/API-IMPLEMENTATION-PLAN.md`.

- Every customer-facing endpoint is listed per **API version** (store, hotels, referrals, agents, contact form, content types, media, existing user sign-in).
- Untick an endpoint and **Save switches**: it answers `404` "This API endpoint is switched off." at its new address and its old one. A note can say why. Changes are in the Audit log; "Copy switches from another version" copies a whole version.
- Every address follows the switch: `/api/v1/…`, the POST read (`POST …/list`, `…/get` with a JSON body), the old address (`/api/store/…`, which uses the **default** version) and `/api/v1` itself (*API information*). The 404 answer names the endpoint and version (`error.details: { endpoint, version }`); every answer carries `X-API-Endpoint` and `X-API-Version`, so Postman shows which switch applied.
- Switches are **per API version**. If Postman still gets an answer, paste its address into **Check an address** (top of the page, `{{base_url}}` / `{{api_version}}` allowed): it shows the endpoint, the version whose switch applies (e.g. `latest` → v2, old address → default) and whether it is on.
- Several server processes on one database (PM2 cluster, a second server) see a change within 3 seconds, without a restart.
- Module APIs are also served per version: `/api/v1/store/…`, `/api/v1/hotels/…`, `/api/v1/referrals/…`, `/api/v1/agents/…`, `/api/v1/contact`. The old addresses (`/api/store/…`, `/api/hotels/…`, `/api/store/referrals/…`, `/api/store/agents/…`, `/api/contact`) keep working, follow the **default** version's switches and send a `Deprecation` + `Link` header to the new address.
- An address inside a module that is not in the endpoint registry answers `404`.
- **API Endpoint Management → Documentation & Postman**: choose an API version and download **Markdown**, **Word (.docx)**, **Postman Collection v2.1**, **Postman Environment** and **OpenAPI 3 (Swagger)** (for Swagger UI / Redoc / client code generators). The files are built fresh on each click from the endpoint registry and that version's switches, so switched-off endpoints (and modules whose plugin is off) are left out. No extra npm package is needed. Every download is in the Audit log (`api.docs.download`).
- The same files for the whole API (every endpoint on) are kept in `docs/` — `API.md`, `API.docx`, `openapi.json`, `TripQuickly-API.postman_collection.json`, `TripQuickly.postman_environment.json`. Rebuild them after changing endpoints: `npm run docs:api` (`-- --url=https://cms.tripquickly.com` for another base address; no database needed).
- **Two editions, same 12 groups.** Every document, Postman collection and OpenAPI file is organised in 12 groups: **1 Group Package**, **2 Personal Package** (each: Package Category + Destination filters, list, one package, reviews, add to cart, CMS entries), **3 Hotel**, **4 Homestays & Villas** (each: category + location filters, search, one property, quote, book, manage the booking, CMS entries), **5 WooCommerce** (store, cart, coupons, checkout, payment, order, wallet, waitlist, webhooks), **6 Customer**, **7 Referral**, **8 Travel Agent**, **9 Forms**, **10 Media**, **11 Website pages** (pages with their blocks, header & footer), **12 Others** (API info, any other content type, CMS-user sign-in). The groups are defined in `app/plugins/api-endpoint-management/groups.js`; an endpoint not listed there goes to *Others*, so nothing is ever left out. `npm run docs:api` writes both editions to `docs/`: all APIs (`API.md`, `API.docx`, `openapi.json`, `TripQuickly-API.postman_collection.json`, `TripQuickly.postman_environment.json`) and frontend only (`API-Frontend.md`, `API-Frontend.docx`, `openapi-frontend.json`, `TripQuickly-Frontend-API.postman_collection.json`, `TripQuickly-Frontend.postman_environment.json`).
- **Filters with parent logic.** `POST /store/packages/list` takes `category` (Package Category ids / slugs — every one must match) and `destination` (Destination ids / slugs — any may match); `POST /store/packages/meta/get { type }` returns both trees with package counts. `POST /hotels/search` takes `category` and `location` of Hotels or Homestays & Villas; `POST /hotels/meta/get { propertyType }` returns their trees (`parentId`). In every case choosing an entry also matches everything below it (India → Kerala → Munnar). **More filters, all combinable:** packages — `minPrice` / `maxPrice` (price per person), `minDays` / `maxDays`, `minNights` / `maxNights`, `hotelRating` ("3,4" or "3 Star"), `hotelCategory` and `tripType` (personal packages), `trainIncluded`, `flightIncluded`, `onSale`, `minRating`, `sort` (featured, price:asc / desc, duration:asc / desc, rating:desc, newest, name:asc); the filter list's `filters` gives the ranges and choices. Hotels and homestays — also `destination` (Destination ids / slugs through each location's Destination field, parent logic), `minRating`, and the same `sort` names (price:asc …) besides `stars`, `amenities`, prices and dates. Homestays & Villas Locations need their *Destination* field filled for the destination filter.
- **One price everywhere.** A package, hotel or homestay has the same price in its list, its detail, its content entry (`GET /api/v1/group-packages`, `/personal-packages`, `/hotel-properties`, `/homestays-villas` add a `pricing` block — and take `minPrice`, `maxPrice`, `sort=price:asc|price:desc`), the cart and the quote. Group Packages: `price` is the lowest price of a travel date still open for online booking, `fromDate` is that date, and when that price includes a time offer the package also shows the `offer` (with `minPersons`) and `beforeOffer`. Hotels: without dates `perNight` is the base rate as entered (`taxesIncluded: false` = GST comes on top); with dates it is the cheapest real stay **including** GST. `perNightSplit` { price, tax, total } is the same in both. The docs have a *Prices by section* table.
- Postman: import both files, select the *Trip Quickly v1* environment, fill `api_secret`, `customer_phone`, `customer_password` (a test customer), then run **0 · Start here** in order (put the SMS code in `otp_code` before a *verify code* request). `access_token`, `refresh_token` and `customer_id` are saved, and an expired access token is refreshed automatically. Later requests save `package_id`, `hotel_id`, `cart_token`, `cart_item_key`, `order_key`, `wallet_key`, `booking_id`, `booking_key` themselves. CMS-user calls (`/auth/local`, content writes) use `login_identifier` / `login_password` → `user_token`. Secret values in the environment are always empty.

### Swagger UI (read and try the API in the browser)

Swagger is built in (package `swagger-ui-dist`). Its OpenAPI 3 spec is generated live from the endpoint registry and the switches of the chosen API version, so it always shows what the server really answers: switched-off endpoints are left out.

| Where | Who | What |
|---|---|---|
| **API Endpoint Management → Swagger (try the API)** — `/admin/plugins/api-endpoint-management/swagger` | Super Admin | Choose the API version and the edition: **Full API** (every endpoint, incl. CMS-user sign-in, content writes, webhooks) or **Frontend** (website / app). Also linked from *Documentation & Postman*. |
| **`/api/docs`** (spec: `/api/docs/openapi.json`) | anyone who knows the address | Frontend edition of the default version, for the website / app team. `API_DOCS_PUBLIC=true` turns it on; default on in Development, off in UAT and Production (it then answers 404). |

- **Authorize**: enter the API secret (`x-api-secret`); for the customer endpoints also a customer access token (from `POST /customer/login` or `/customer/login/verify`) as Bearer. Swagger keeps them while the tab is open.
- **Try it out** sends real requests to the server the page was opened on (the `servers` address is that server), so on UAT / Production it changes real data — use test customers.
- The page has no inline script (the admin's Content-Security-Policy allows only scripts from the server itself): `public/js/swagger-init.js` starts it, `public/css/swagger-page.css` styles the top bar. Code: `app/plugins/api-endpoint-management/swagger.js`.
- To use another Swagger tool (Swagger Editor, Redoc, Stoplight, code generators), give it `/api/docs/openapi.json` or the **OpenAPI 3** download / `docs/openapi.json`.

### Staff: change a customer's password, share a reset / set-password link

**Roles & Permissions → Customer sign-in accounts** (group WooCommerce): *See sign-in account*, *Change password*, *Create reset / set-password link* — assign them to any role (Super Admin always may). The rights show up on **WooCommerce → Customers → a customer → Sign-in account**:

- **Change password** — type a new password (password rules apply); the customer is signed out on every device and open links stop working.
- **Create reset link** (customer has an account) / **Create set-password link** (no account yet: the account is created with the customer's mobile number as the sign-in name and linked to the customer) — the link is shown **once** with *Copy link*, *Copy message*, *Send by WhatsApp* (to the customer's number) and *Send by email*. It works once, expires (reset 24 h, set 72 h — `CUSTOMER_RESET_LINK_HOURS`, `CUSTOMER_SET_LINK_HOURS`) and a newer link replaces older ones. Only its SHA-256 is stored; neither links nor passwords appear in the Audit log (`customer.password.staff-set`, `customer.password.link`, `customer.password.link-used`).
- The customer opens the link on **`/account/password?token=…`** (CMS page, not indexed) and chooses the password, or on your website page if `CUSTOMER_PASSWORD_LINK_URL` is set — that page calls `POST /api/v1/customer/password/link/check` { token } and `POST /api/v1/customer/password/link` { token, password, passwordConfirmation }.
- Blocked accounts and customers without a mobile number get no link (the page says what to do). Table: `customer_password_links`.

### Security review, load test and final acceptance (Phase 6)

- Review, fixes and the UAT acceptance checklist: `docs/API-SECURITY-REVIEW.md`.
- Double submits are safe: one checkout per cart at a time, identical hotel bookings in flight at the same moment → `409` (`Retry-After`), and `Idempotency-Key` requests with the same key run once. Send an `Idempotency-Key` from the website / app on checkout, hotel booking and payment calls (needed when several API servers run behind a load balancer).
- `POST /customer/coupons/validate` is limited to 60 checks per 15 minutes per IP.
- Behind a proxy / load balancer set `TRUST_PROXY=true` (rate limits per visitor IP).
- Load test (local or UAT only — refuses other hosts without `--allow-remote`; never Production):

  ```bash
  npm run loadtest -- --secret <API_SECRET> --hotel <hotel slug>
  npm run loadtest -- --secret <API_SECRET> --checkout --package <slug> --date YYYY-MM-DD   # 1 test order — cancel it afterwards
  ```

### Response fields (what each API response contains)

**API Endpoint Management → Response fields** (Super Admin): pick an API version and a response, tick fields, save. The picker lists **every collection type and every single type** (two groups), plus the module responses; a type the version does not serve yet is marked *not in this version* and its setting applies once it is added. Not configured = the response is exactly as before. Each version has its own settings ("Copy … from" copies a whole version).

- **Content types** (packages, hotels, destinations, pages, …): only the ticked fields are sent — normal fields, components (nested and repeatable: tick their sub-fields), dynamic zones (tick which components and their fields), media (which keys: url, alternativeText, width … and which image sizes) and relations. Ticking a relation sends its id; ticking fields inside it sends the related entry with those fields — loaded automatically, no `?populate` needed — up to 3 relations deep (e.g. hotel → location → destination). A relation back to a type already on the path (e.g. category → parent) is a cycle: only its id can be sent. Private fields are never offered, and an API version's frozen snapshot limits what can be ticked. `?populate` cannot add unticked fields.
- **Module responses** (package list / details, hotel search / details, package and hotel bookings, customer profile, …): untick a field to hide it, e.g. *Package → price*. Ids, secret keys, tokens and status are always sent. Sign-in, token, cart, checkout and payment answers are not shaped.
- Fields removed from a content type later are listed on the page and ignored; saving drops them. "Use defaults" switches a response back to "everything". Changes are in the Audit log (`api.fields.update`), stored in `api_field_configs`.
- The Markdown / Word / Postman downloads follow it: example answers leave out hidden fields and the Content section lists the configured fields.

### Customer sign-in (phone + password, or phone + SMS code)

`/api/v1/customer/…` — every call sends `x-api-secret`; signed-in calls also send `Authorization: Bearer <accessToken>`.

| Step | Request | Answer |
|---|---|---|
| Register | `POST /customer/register` { phone, password?, firstName?, lastName?, email? } — **only the phone is required** | OTP on: `otpRequired: true` + SMS code · OTP off: tokens (201). Without a password the customer signs in with an SMS code (`hasPassword: false` in `/customer/me`) and sets a first password with `POST /customer/me/password` (no `currentPassword` needed). On a server with SMS codes off a password is required. |
| Verify | `POST /customer/register/verify` { phone, code } | tokens; phone verified; linked to the store customer with that phone |
| Sign in (a) phone + password | `POST /customer/login` { phone, password } | tokens; with `CUSTOMER_LOGIN_OTP_REQUIRED` (**always in UAT**) `otpRequired: true`, `purpose: "login"` + SMS code → `POST /customer/login/verify` → tokens (a never-verified number gets a register code) |
| Sign in (b) phone + SMS code | `POST /customer/login/otp` { phone } → `POST /customer/login/verify` { phone, code } | tokens |
| New code | `POST /customer/otp/resend` { phone, purpose: register \| login \| reset } | after the cooldown |
| Refresh | `POST /customer/token/refresh` { refreshToken } | new access **and** refresh token (old one stops working; re-use ends the sign-in) |
| Forgot | `POST /customer/password/forgot` { phone } → `POST /customer/password/reset` { phone, code, password } | every device signed out |
| Me / out | `GET /customer/me`, `POST /customer/logout` { all? } | |
| Settings | `GET /customer/auth/config` | `loginMethods` (password, otp), OTP on/off for new numbers, code length, timings, password rules |

Environment (`.env.<environment>`, see `docs/ENVIRONMENTS.md`):

| Variable | Development | UAT / Production |
|---|---|---|
| `OTP_ENABLED` | `false` (no SMS) | `true` (**UAT and Production do not start otherwise**) |
| `OTP_BYPASS` | `true` — no SMS, any code of the right length works | `false` (**`true` stops UAT and Production**) |
| `CUSTOMER_OTP_REQUIRED` | `false` | `true` (**UAT and Production do not start otherwise**) |
| `CUSTOMER_LOGIN_OTP_REQUIRED` | `false` | UAT: `true` (**UAT does not start with `false`**) · Production: `false` unless set — an SMS code at every sign-in, also after phone + password |
| `CUSTOMER_OTP_PROVIDER` | — | `msg91` (or empty); `log` is no longer used |
| `CUSTOMER_OTP_MSG91_TEMPLATE_ID` | `66156552d6fc054e8c17da22` | MSG91 Flow template (DLT): “Hi ##var1## , ##var2## is the OTP for Login. OTP valid for ##var3## Minutes. Please do not share with anyone. - ETIPRIYA TOURISM PRIVATE LIMITED” |
| `CUSTOMER_OTP_MSG91_NAME_VAR` / `CUSTOMER_OTP_MSG91_VAR` / `CUSTOMER_OTP_MSG91_MINUTES_VAR` | `var1` / `var2` / `var3` | Template variables: customer's first name (“Customer” when not known yet), the code, minutes the code is valid (`CUSTOMER_OTP_TTL_SECONDS` ÷ 60, default 5) |
| `CUSTOMER_OTP_SECRET` | optional | 32+ random characters (required) |
| `CUSTOMER_OTP_LENGTH`, `_TTL_SECONDS`, `_RESEND_SECONDS`, `_MAX_ATTEMPTS`, `_MAX_PER_HOUR` | 6, 300, 60, 5, 5 | same |
| `CUSTOMER_ACCESS_TOKEN_MINUTES`, `CUSTOMER_REFRESH_TOKEN_DAYS` | 15, 30 | same |
| `CUSTOMER_MAX_LOGIN_ATTEMPTS`, `CUSTOMER_LOCK_MINUTES` | 5, 15 | same |

### The signed-in customer's account (Phase 3)

All under `/api/v1/customer/me/…` with the customer's access token; only their own data — another customer's booking id or number answers `404`.

| What | Requests |
|---|---|
| Profile | `GET /me`, `PATCH /me` { firstName, lastName, email }, `POST /me/password` { currentPassword, password } (other devices signed out, new tokens), `POST /me/phone` { phone, password } → `POST /me/phone/verify` { phone, code } |
| Package bookings | `GET /me/package-bookings` (?status, page, pageSize), `GET /me/package-bookings/{TQ-1042 or id}`, `…/cancellation`, `POST …/cancel` { confirm: true, reason }, `POST …/pay` { which: due \| full }, `GET …/invoice` (PDF) |
| Hotel bookings | `GET /me/hotel-bookings` (?status, when=upcoming \| past), `GET /me/hotel-bookings/{HB-1012 or id}`, `…/cancellation`, `POST …/cancel` { confirm: true }, `POST …/pay` { amount? } (pay the rest online), `GET …/invoice` (PDF) |
| Money | `GET /me/payments` (packages + hotels, refunds), `GET /me/wallet` (balance, statement, key) |
| Offers | `GET /me/coupons` (coupons chosen for my email), `POST /coupons/validate` { code }, `GET /me/referral`, `POST /me/referral/apply` { code } (a friend's code) |
| Reviews | `POST /me/package-bookings/{ref}/review` (after the trip), `POST /me/hotel-bookings/{ref}/review` (after check-out) { rating, title, body, ratings, tripType }, `GET /me/reviews` (status + the team's reply) |
| Wallet withdrawal | `POST /me/wallet/withdrawals` { amount, method: upi \| bank, upiId \| accountName, accountNumber, ifsc, bankName } — the wallet's rules, no key needed |
| Waitlist | `GET /me/waitlist`, `POST /me/waitlist` { type, id, date, dateTo?, quantity } (sold-out dates, my details filled in), `POST /me/waitlist/{id}/cancel` |

- "My bookings" = bookings of the customer's store customer **plus** bookings made with their mobile number (e.g. as a guest before the account existed). The account links to the store customer once the phone is verified (with `CUSTOMER_OTP_REQUIRED=false` — Development / UAT only — the number is trusted as typed).
- Booking while signed in: send the access token with `POST /store/checkout` or `POST /hotels/bookings` — the booking is linked to the account even when the billing details differ, and `wallet: { amount }` pays from the customer's own wallet (no key needed).
- Cancellation, charges, refunds to the wallet, installments and prices are the existing store / hotel logic (same answers as the admin and the old addresses).
- **Idempotency-Key** (header) on `POST /store/checkout`, `/store/payments/razorpay/verify`, `/store/orders/{key}/pay`, `/hotels/bookings`, `/hotels/bookings/{key}/razorpay/verify`, `/hotels/bookings/{key}/pay`, `/customer/me/package-bookings/{ref}/pay` and `/customer/me/hotel-bookings/{ref}/pay`: send a new UUID per action and the same one when retrying it. Same key + same request → the first answer again (`Idempotent-Replayed: true`), never a second order / booking / payment; same key + different request → `422`; still running → `409`. Failed requests free the key; keys are kept 24 hours (table `api_idempotency_keys`).

The MSG91 auth key and sender ID come from **Email & SMS settings** (stored encrypted). Outside Production only the **test numbers** there receive an OTP SMS. Codes, passwords and refresh tokens are stored only as hashes and are never logged (`log` prints the code to the console in Development / UAT only). Tables: `customer_accounts`, `customer_otps`, `customer_sessions` (never deleted).

## Scheduled publishing (like WordPress "Schedule")

For content types with **Draft & Publish** on:

- In the editor click **Schedule**, pick a date and time (or *In 1 hour / Tomorrow 9:00 / Next Monday 9:00*) and confirm. Your changes are saved and the entry gets the status **scheduled**.
- A scheduled entry stays hidden from the public API and website until its time, then a background job (every minute) publishes it automatically — also right after a restart if the server was off at that moment.
- **Reschedule**, **Cancel schedule** (back to draft) or **Publish now** at any time. Rescheduling a published entry takes it offline until the new date, as in WordPress. Picking a time in the past publishes immediately.
- Required fields are checked when you schedule. If an entry can no longer be published at its time, it goes back to draft and shows **Missed schedule**; the audit log records `content.schedule-missed`.
- Lists have a **Scheduled** tab (soonest first), and the dashboard shows **Publishing soon**. Times are entered and shown in each user's own time zone and stored in UTC.
- API: `?status=scheduled` (with write access) lists scheduled entries; each entry has `scheduledAt`.

---

## Trash (no data is lost by deleting)

Like WordPress, **Delete never erases anything** — it moves the item to the Trash:

| Where | What happens |
|---|---|
| Content entries (admin list, editor, bulk action, REST `DELETE`) | Moved to the Trash with all fields, relations and media references kept. Hidden from the API, lists, search and relation pickers. A toast offers **Undo**. |
| Media files | Moved to the Media Library's **Trash** folder. The file stays on disk; entries keep their reference (the admin still shows it). |
| Content types (builder) | Can only be deleted once they have no entries — live or trashed. |

- **Where:** *Trash* in the sidebar (everything, with a count badge), the **All / Published / Draft / Trash** tabs on every content list, and *Media Library → Trash*.
- **Restore:** anyone with the *delete* permission on that type (Authors: only their own entries). A restored entry comes back exactly as it was (same status, relations, media). If its UID/slug was taken meanwhile it gets a new one (`slug-2`); other unique values must be freed first.
- **Delete permanently / Empty Trash:** **Super Admin only.** Only then are rows, relation links and files on disk removed.
- **Auto-empty:** off by default (`TRASH_AUTO_EMPTY_DAYS=0`). Set a number of days to purge older trashed items automatically.
- **Audit log:** records `content.trash`, `content.restore` and `content.delete` (permanent).
- **Existing installs:** at start-up the app adds the `deleted_at` / `deleted_by_id` columns to every content table and to `media` automatically — no manual migration.

---

## Rich text in React & Flutter apps

Rich text (WYSIWYG) is stored as **sanitised, semantic HTML**: `<p>`, `<h1–h6>`, `<strong>`, `<em>`, `<u>`, `<s>`, `<a>`, `<ul>/<ol>/<li>`, `<blockquote>`, `<pre>`, `<img>`, `<figure>`. Scripts, inline styles and event handlers are always removed. The API delivers it in the format your client prefers:

| Query | Rich-text fields come back as | Best for |
|---|---|---|
| *(default)* `?richText=html` | HTML string with absolute `/uploads` URLs | Websites, `html-react-parser`, `flutter_widget_from_html` |
| `?richText=blocks` | **Strapi 5 Blocks JSON** (paragraph, heading, list, quote, code, image, link + bold/italic/underline/strikethrough/code marks) | `@strapi/blocks-react-renderer`, native Flutter widgets |
| `?richText=json` | Generic DOM tree `{ type: "element", tag, attrs, children }` | Custom renderers |
| `?richText=all` | `{ html, blocks }` | Apps that need both |

It applies everywhere: top-level fields, components, repeatable components and dynamic zones. Media objects also include `absoluteUrl` / `absoluteThumbnailUrl`, because mobile apps can't resolve `/uploads/...`. Set `PUBLIC_URL` in `.env` if the public host differs from `APP_URL`.

**React: Blocks renderer (recommended)**
```jsx
// npm i @strapi/blocks-react-renderer
import { BlocksRenderer } from '@strapi/blocks-react-renderer';

const res = await fetch(`${CMS}/api/v1/blogs/monsoon-getaways?richText=blocks&populate=*`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
});
const { data } = await res.json();

export const Body = () => <BlocksRenderer content={data.body} />;
```

**React: HTML**
```jsx
// npm i html-react-parser
import parse from 'html-react-parser';
export const Body = ({ html }) => <article className="prose">{parse(html)}</article>;
```

**Flutter: HTML (quickest)**
```dart
// pubspec: flutter_widget_from_html: ^0.15.0
import 'package:flutter_widget_from_html/flutter_widget_from_html.dart';

HtmlWidget(entry['body'], onTapUrl: (url) => launchUrlString(url));
```

**Flutter: native Blocks renderer (`?richText=blocks`)**
```dart
Widget renderBlocks(List blocks) => Column(
  crossAxisAlignment: CrossAxisAlignment.start,
  children: blocks.map<Widget>((b) {
    switch (b['type']) {
      case 'heading':
        return Text.rich(_spans(b['children']), style: TextStyle(fontSize: 30.0 - b['level'] * 3, fontWeight: FontWeight.w700));
      case 'image':
        return Image.network(b['image']['url'], semanticLabel: b['image']['alternativeText']);
      case 'list':
        return Column(children: [
          for (final (i, li) in (b['children'] as List).indexed)
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b['format'] == 'ordered' ? '${i + 1}. ' : '• '),
              Expanded(child: Text.rich(_spans(li['children']))),
            ]),
        ]);
      case 'quote':
        return Container(padding: const EdgeInsets.only(left: 12), decoration: const BoxDecoration(border: Border(left: BorderSide(width: 3))), child: Text.rich(_spans(b['children'])));
      case 'code':
        return Text(b['children'][0]['text'], style: const TextStyle(fontFamily: 'monospace'));
      default: // paragraph
        return Padding(padding: const EdgeInsets.only(bottom: 12), child: Text.rich(_spans(b['children'])));
    }
  }).toList(),
);

TextSpan _spans(List nodes) => TextSpan(children: nodes.map<InlineSpan>((n) {
  if (n['type'] == 'link') return TextSpan(children: [_spans(n['children'])], style: const TextStyle(decoration: TextDecoration.underline));
  return TextSpan(text: n['text'], style: TextStyle(
    fontWeight: n['bold'] == true ? FontWeight.bold : null,
    fontStyle: n['italic'] == true ? FontStyle.italic : null,
    decoration: TextDecoration.combine([
      if (n['underline'] == true) TextDecoration.underline,
      if (n['strikethrough'] == true) TextDecoration.lineThrough,
    ]),
    fontFamily: n['code'] == true ? 'monospace' : null,
  ));
}).toList());
```

## Responsive admin panel
The admin panel adapts to phones (iPhone and Android), tablets (iPad), laptops (MacBook) and large desktops:
- **Navigation:** on screens ≤ 900 px the sidebar becomes an off-canvas drawer with a backdrop and swipe-to-close.
- **Modals:** they become bottom sheets on phones.
- **Entry editor:** its Save / Publish bar sticks to the bottom of the screen.
- **Touch:** touch screens get larger tap targets, and inputs use 16 px text so iOS Safari doesn't zoom in on focus.
- **iPhone:** notch and home-indicator safe areas are respected.
- **Wide tables:** they scroll sideways, with edge shadows.
- **Reordering:** fields can also be reordered with ↑ / ↓ buttons where drag & drop isn't available.
- **Tables on phones:** columns keep their width (no text broken letter by letter); the table scrolls sideways and its first column stays in view.
- **Tab bars** (Packages / Hotels / Homestays & Villas, order statuses) scroll sideways on phones instead of wrapping into several rows.

### Look: light, dark and system
- **Appearance menu** (sun / moon icon in the top bar): **Light**, **Dark** or **System** (follows the phone or computer setting, and switches live when it changes). The choice is kept per browser; the default for everyone is **Settings → Theme → Default color mode**.
- **Design:** neutral light and dark palettes, 1px borders, soft shadows and clear focus rings (`public/css/admin-modern.css`, loaded after `admin.css`). Brand colours, font, size, density and corner radius still come from **Settings → Theme**.
- **Sidebar style** (Settings → Theme): **Follows light / dark** (default — a light sidebar in light mode, a dark one in dark mode) or **Sidebar colour** (always the chosen colour, the old look).
- **Emoji icons:** every icon in the admin is an emoji (menu, buttons, tabs, cards, content-type icons, the Content-Type Builder). They are set in one place — `EMOJI` in `app/services/iconSet.js` — used by `partials/icon.ejs`, content-type icons and the builder / editor scripts. The builder's icon picker offers *Quick picks* and *Emoji*; content types that still have a Font Awesome icon show the closest emoji.
- **Sidebar order:** Packages, Hotels and Homestays & Villas list their content types; one **Bookings & inventory** group follows with a sub-heading per business (Front desk, Orders / Bookings, Customers, Invoices, Inventory, Festival & offers, Coupons, Reviews, Reports, Taxes, Settings).

## Project layout
All MVC and plugin code lives in **`app/`** (`app/config`, `app/models`, `app/controllers`, `app/views`, `app/routes`, `app/middlewares`, `app/services`, `app/plugins`, `app/seeders`). `app.js`, `public/`, `data/`, `scripts/` and `docs/` stay at the project root. See `docs/ARCHITECTURE.md`.

## Environments: Development, UAT, Production
Each environment has its own settings file, database, mail rules and payment mode. Full guide: `docs/ENVIRONMENTS.md`. **Deploying with aaPanel (UAT and Production), rollback and the security checklist:** `docs/DEPLOYMENT.md`; startup checks, OTP per environment and database isolation: `docs/ENVIRONMENTS.md`; tests: `npm test`. Plain Ubuntu without aaPanel: `docs/DEPLOY-UAT.md` — one-time setup, then `./deploy/deploy-uat.sh` on the server for every update.

| | Start | Settings file | Mail | Razorpay |
|---|---|---|---|---|
| Development | `npm run dev` | `.env.development` | console / allow-list | test keys only |
| UAT | `npm run start:uat` | `.env.uat` | team only, others redirected | test keys only |
| Production | `npm run start:prod` | `.env.production` | real recipients | live keys |

- Create the server file from the block in `docs/ENVIRONMENTS.md` (e.g. `.env.uat`) and check it with `npm run env:check:uat` or `npm run env:check:prod`.
- Settings are read from `.env.<env>.local`, `.env.<env>`, `.env.local`, then `.env`; the first value found wins.
- UAT runs hardened like Production (real secrets, secure cookies, no stack traces) and shows an amber banner. Development shows a blue one.
- Seed per environment with `npm run seed:dev`, `seed:uat` or `seed:prod`. PM2: `ecosystem.config.cjs` (`tq-uat`, `tq-prod`).

## Production checklist
- `APP_ENV=production` (`npm run start:prod`). The app refuses to start without real `JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `API_TOKEN_SALT` and `API_SECRET`, an `https://` `APP_URL` and `COOKIE_SECURE=true`. Run `npm run env:check:prod` first.
- Run behind HTTPS (nginx, Caddy or IIS ARR) with `TRUST_PROXY=true` and `COOKIE_SECURE=true`.
- Use MySQL or PostgreSQL. Keep SQLite for development and small deployments.
- Set `CORS_ORIGINS` to your front-end origins and configure SMTP for password resets.
- Back up the database and `public/uploads/`.
- Permission, setting and version caches live in memory in each process. Run **one instance**, or put a shared cache in front of these services before scaling out. Rate-limit counters are also per process.

## Writing a plugin
Create `app/plugins/<name>/index.js` that default-exports `{ name, register(ctx), bootstrap(ctx), routes(router, ctx), nav, settingsUrl, defaultConfig }`. The loader finds it on the next start, persists its enabled state and config in `tq_plugin_states`, and mounts its routes under `/admin/plugins/<name>`. The four built-in plugins are complete examples, and the full contract is documented in `app/plugins/index.js`.
# backend #


# XAMPP MySQL crashed at 08:55 today, and its log has shown InnoDB errors since 15 December. I did not restart or change it.

Your data: I tested on a copy, which recovered with all your data. I saved a backup from that copy in backups/trip_quickly-2026-12-17-after-mysql-crash.sql.
What to do: Start MySQL in XAMPP, then start your server.
If MySQL won't start or refuses logins: The privileges table (mysql.db) was damaged in the copy and needed REPAIR TABLE mysql.db. Yours probably has the same problem.
1. Demo data
Contents: Your current data is saved as the demo set, with 1,141 rows, 426 images and 6 demo logins. It includes the website pages.
Import from the admin panel: Go to Settings → General → Demo data.
Import from the command line: Run npm run demo:import:dev -- --yes, or use :uat or :prod instead of :dev.
Production safety: You must type IMPORT PRODUCTION or CLEAR PRODUCTION. Both are refused once real customers, orders or messages exist.
No messages to demo contacts: Production never sends email or SMS to them. On UAT, test OTP with a real phone number.
Serious bug fixed: The old import would have marked a UAT or Production database as "development" and stopped the server from starting.
I tested the import on empty databases set up as each environment, not on your real UAT or Production servers. Clear the demo data in Production before you go live.

