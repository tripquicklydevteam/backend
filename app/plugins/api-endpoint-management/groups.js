/**
 * How the documentation, Postman collection and OpenAPI tags are organised: 12 groups, by what a website / app
 * screen deals with (instead of by URL section).
 *
 *   1 Group Package · 2 Personal Package · 3 Hotel · 4 Homestays & Villas · 5 WooCommerce (cart, checkout, orders …)
 *   6 Customer · 7 Referral · 8 Travel Agent · 9 Forms · 10 Media · 11 Website pages · 12 Others
 *
 * An item is an endpoint id with optional:
 *   name    – the request name in this group
 *   preset  – values filled in for this group: body / query fields (type, propertyType, category …) and path values (plural)
 *   rename  – Postman variables used instead of the shared ones (hotel_id → homestay_id …)
 *   note    – one line shown with the request
 * The same endpoint may appear in several groups with different presets (e.g. List packages for group and personal).
 * Every switched-on endpoint that no group lists is added to "Others", so nothing is ever left out.
 */

import { EXAMPLES } from './examples.js';

/** The example answer of an endpoint as used in a group: "content.find#group-packages", "hotels.search#homestay-villa" … (examples.js). */
const groupExample = (id, preset) => (id.includes('#') ? EXAMPLES[id] : null) || [preset?.plural, preset?.singular, preset?.type, preset?.propertyType].filter(Boolean).map((k) => EXAMPLES[`${id}#${k}`]).find(Boolean) || null;

const PACKAGE_TYPES = {
  'group-package': { n: 1, title: 'Group Package', noun: 'group package', plural: 'group-packages', var: 'group_package_id', cat: 'group_package_category', dest: 'group_package_destination' },
  'personal-package': { n: 2, title: 'Personal Package', noun: 'personal package', plural: 'personal-packages', var: 'personal_package_id', cat: 'personal_package_category', dest: 'personal_package_destination' },
};
const PROPERTY_TYPES = {
  hotel: { n: 3, title: 'Hotel', noun: 'hotel', plural: 'hotel-properties', cats: 'hotel-categories', locs: 'hotel-locations', catLabel: 'Hotel Category', locLabel: 'Hotel Location', rename: {} },
  'homestay-villa': {
    n: 4, title: 'Homestays & Villas', noun: 'homestay / villa', plural: 'homestays-villas', cats: 'homestay-categories', locs: 'homestay-locations', catLabel: 'Homestays & Villas Category', locLabel: 'Homestays & Villas Location',
    rename: { hotel_id: 'homestay_id', hotel_category: 'homestay_category', hotel_location: 'homestay_location', booking_id: 'homestay_booking_id', booking_key: 'homestay_booking_key', booking_number: 'homestay_booking_number' },
  },
};

function packageGroup(type) {
  const t = PACKAGE_TYPES[type];
  const p = { type };
  const rename = { package_id: t.var };
  return {
    key: type, number: t.n, title: t.title,
    description: `${t.title}s: the filter lists (Package Category and Destination trees), the list with filters, one ${t.noun}, its reviews, and adding it to the cart. `
      + 'Filters use **parent logic**: a category or destination also matches everything below it (Adventure → Trekking → Himalayan Treks; India → South India → Kerala). '
      + `Every request here has \`type: "${type}"\` filled in. Checkout, payment and orders are the same for every package: see **5 · WooCommerce**. `
      + (type === 'group-package'
        ? '**Price:** per person — the lowest price of a travel date still open for online booking (`fromDate`); every date has its own price in `fixedDates[]`; an `offer` may need `offer.minPersons` persons (fewer pay `beforeOffer`).'
        : '**Price:** per person today (sale → festival → offer); price tiers in `variants[]`; a festival price depends on the travel date (ask with `travelDate`).'),
    folders: [
      { title: 'Filters & list', items: [
        { id: 'store.packages.meta', name: `${t.title} filters: categories & destinations`, preset: p, note: 'Category and destination trees with package counts (including everything below each one).' },
        { id: 'store.packages.meta', name: `${t.title} filters: main categories & countries only (level 1)`, preset: { ...p, level: 1 }, example: 'store.packages.meta#level-1', note: '`level: 1` = main categories and countries; 2 = the level below (sub-categories, zones); `"1,2"` = both. Load the next level when the visitor opens one, or send the chosen id / slug to the list: it includes everything below.' },
        { id: 'store.packages', name: `List ${t.noun}s (category + destination filter)`, preset: { ...p, category: `{{${t.cat}}}`, destination: `{{${t.dest}}}` }, rename,
          note: '`category`: every listed category must match (each including its sub-categories). `destination`: any listed destination (each including the places below it). Leave a filter out to list all.' },
        { id: 'store.packages', name: `${t.title}s: price, duration, hotel rating, tickets (all filters)`, rename,
          preset: { ...p, category: `{{${t.cat}}}`, destination: `{{${t.dest}}}`, minPrice: 5000, maxPrice: 100000, minDays: 2, maxDays: 10, hotelRating: '3,4,5', ...(type === 'personal-package' ? { tripType: 'Family,Honeymoon', hotelCategory: 'Deluxe,Luxury' } : {}), trainIncluded: false, flightIncluded: false, minRating: 0, sort: 'price:asc' },
          note: `Every filter together; leave out the ones you do not need. The choices (price and duration ranges, ratings${type === 'personal-package' ? ', trip types, hotel categories' : ''}) come from the filters request.` },
        { id: 'store.packages', name: `${t.title}s on sale, cheapest first`, preset: { ...p, onSale: true, sort: 'price:asc' }, rename },
        { id: 'store.packages', name: `Featured ${t.noun}s`, preset: { ...p, featured: true }, rename },
      ] },
      { title: `One ${t.noun}`, items: [
        { id: 'store.package', name: `One ${t.noun} (prices, tiers, dates)`, preset: p, rename },
        { id: 'store.package.bySlug', name: `One ${t.noun} by slug only`, preset: { slug: `{{${t.var}}}` }, note: 'For website addresses that carry only the slug (e.g. /tour/kerala-backwaters).' },
        { id: 'store.package.reviews', name: `Reviews of a ${t.noun}`, preset: p, rename },
      ] },
      { title: 'Book', items: [
        { id: 'store.cart.create', name: 'Create a cart' },
        { id: 'store.cart.add', name: `Add a ${t.noun} to the cart`, preset: p, rename, note: 'Then checkout and payment: 5 · WooCommerce.' },
      ] },
      { title: 'Content entries (CMS fields)', items: [
        { id: 'content.find', name: `${t.title} entries`, preset: { plural: t.plural }, note: 'Each entry carries `pricing` — the same price as the list above.' },
        { id: 'content.find', name: `${t.title} entries, cheapest first (price filter)`, preset: { plural: t.plural, sort: 'price:asc', minPrice: 0, maxPrice: 100000 } },
        { id: 'content.findOne', name: `One ${t.noun} entry`, preset: { plural: t.plural, idOrSlug: `{{${t.var}}}` } },
        { id: 'content.find', name: 'Package Category entries', preset: { plural: 'package-categories' }, note: 'Each has parent (the category one level up), level and full_path.' },
        { id: 'content.find', name: 'Package Category entries: main categories only (level 1)', preset: { plural: 'package-categories', level: 1 } },
        { id: 'content.find', name: 'Destination entries', preset: { plural: 'destinations' }, note: 'Country › Zone › State › Place: parent, level, region (National / International) and full_path.' },
        { id: 'content.find', name: 'Destination entries: countries only (level 1)', preset: { plural: 'destinations', level: 1 }, example: 'content.find#destinations-level-1', note: '1 Country · 2 Zone · 3 State · 4 Place (the names work too).' },
      ] },
    ],
  };
}

function propertyGroup(kind) {
  const t = PROPERTY_TYPES[kind];
  const p = { propertyType: kind };
  const r = t.rename;
  return {
    key: kind, number: t.n, title: t.title, examplePreset: { propertyType: kind }, // examples of this kind of property
    description: `${t.title}: the filter lists (${t.catLabel} and ${t.locLabel}), search with prices, one ${t.noun} with rooms and rates, then quote, book, pay and manage the booking. `
      + `Filters use **parent logic**: a category or location also matches everything below it. Every request here has \`propertyType: "${kind}"\` filled in`
      + (kind === 'homestay-villa' ? ' and uses its own Postman variables (homestay_id, homestay_booking_key …), so hotel and homestay tests never mix.' : '.')
      + ' **Price:** without dates `fromPrice.perNight` is the lowest base rate (`taxesIncluded: false` = GST on top); with `checkIn` + `checkOut` it is the cheapest real stay **including GST**, with its `total`. `perNightSplit` always has price, GST and total. The Quote is the price that will be charged.',
    folders: [
      { title: 'Filters & search', items: [
        { id: 'hotels.meta', name: `${t.title} filters: categories, locations, amenities`, preset: p, rename: r, note: `${t.catLabel} and ${t.locLabel} trees (parentId), amenities, meal plans, star ratings.` },
        { id: 'hotels.meta', name: `${t.title} filters: main categories & countries only (level 1)`, preset: { ...p, level: 1 }, rename: r, example: `hotels.meta#${kind}-level-1`, note: '`level: 1` = main categories and countries; 2 = the level below (sub-categories, states); `"1,2"` = both.' },
        { id: 'hotels.search', name: `Search ${t.title} (category + location filter)`, preset: { ...p, category: `{{${r.hotel_category || 'hotel_category'}}}`, location: `{{${r.hotel_location || 'hotel_location'}}}` }, rename: r,
          note: '`category`: every listed category must match (each including its sub-categories). `location`: that location and everything below it. Add checkIn / checkOut for live prices.' },
        { id: 'hotels.search', name: `Search ${t.title} by destination, dates, stars, rating & price`, rename: r,
          preset: { ...p, destination: `{{${t.n === 4 ? 'homestay_destination' : 'hotel_destination'}}}`, checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, rooms: 1, stars: '3,4,5', minRating: 0, minPrice: 1000, maxPrice: 20000, sort: 'price:asc' },
          note: '`destination`: Destination ids / slugs (Country › Zone › State › Place) — matches every property whose location is linked to it or to a place below it. All filters together; leave out what you do not need.' },
      ] },
      { title: `One ${t.noun}`, items: [
        { id: 'hotels.detail', name: `One ${t.noun} (rooms, rates, policies)`, rename: r },
        { id: 'hotels.availability', name: 'Rooms and prices for dates', rename: r },
        { id: 'hotels.offers', name: 'Festival prices & offers', rename: r },
        { id: 'hotels.reviews', name: 'Reviews', rename: r },
      ] },
      { title: 'Quote & book', items: [
        { id: 'hotels.quote', name: 'Price a stay', rename: r },
        { id: 'hotels.book', name: `Book a ${t.noun}`, rename: r },
        { id: 'hotels.booking.verify', name: 'Confirm the Razorpay payment', rename: r },
        { id: 'hotels.waitlist', name: 'Join the waitlist (sold out)', rename: r },
      ] },
      { title: 'Manage the booking (by key)', items: [
        { id: 'hotels.booking', name: 'The booking', rename: r },
        { id: 'hotels.booking.invoice', name: 'Invoice (PDF)', rename: r },
        { id: 'hotels.booking.pay', name: 'Pay the balance', rename: r },
        { id: 'hotels.booking.cancel', name: 'Cancel (preview, then confirm)', rename: r },
        { id: 'hotels.booking.review', name: 'Write a review', rename: r },
      ] },
      { title: 'Content entries (CMS fields)', items: [
        { id: 'content.find', name: `${t.title} entries`, preset: { plural: t.plural }, note: 'Each entry carries `pricing` — the lowest rate per night, like the search.' },
        { id: 'content.find', name: `${t.title} entries, cheapest first (price filter)`, preset: { plural: t.plural, sort: 'price:asc', minPrice: 0, maxPrice: 50000 } },
        { id: 'content.findOne', name: `One ${t.noun} entry`, preset: { plural: t.plural, idOrSlug: `{{${r.hotel_id || 'hotel_id'}}}` } },
        { id: 'content.find', name: `${t.catLabel} entries`, preset: { plural: t.cats }, note: 'parent = the category one level up.' },
        { id: 'content.find', name: `${t.catLabel} entries: main categories only (level 1)`, preset: { plural: t.cats, level: 1 } },
        { id: 'content.find', name: `${t.locLabel} entries`, preset: { plural: t.locs }, note: 'parent, level and full_path (Country › State › City › Area).' },
        { id: 'content.find', name: `${t.locLabel} entries: countries only (level 1)`, preset: { plural: t.locs, level: 1 }, example: `content.find#${t.locs}-level-1` },
      ] },
    ],
  };
}

export const GROUPS = [
  packageGroup('group-package'),
  packageGroup('personal-package'),
  propertyGroup('hotel'),
  propertyGroup('homestay-villa'),
  {
    key: 'woocommerce', number: 5, title: 'WooCommerce — cart, checkout, orders & payments',
    description: 'Everything shared by every package: store settings, festival offers, the cart, coupons, checkout, Razorpay payment, the order (invoice, balance payment, cancellation, review), the TripQuickly Wallet and the package waitlist.',
    folders: [
      { title: 'Store', items: [{ id: 'store.info', name: 'Store settings (currency, tax, payment methods)' }, { id: 'store.offers', name: 'Festival prices & sale offers' }] },
      { title: 'Cart', items: ['store.cart.create', 'store.cart.view', 'store.cart.add', 'store.cart.update', 'store.cart.remove', 'store.cart.clear'].map((id) => ({ id })) },
      { title: 'Coupons', items: [{ id: 'store.cart.coupon.add' }, { id: 'store.cart.coupon.remove' }, { id: 'customer.coupons.validate', name: 'Check a coupon (packages, hotels, homestays)' }] },
      { title: 'Checkout & payment', items: [{ id: 'store.checkout' }, { id: 'store.razorpay.verify' }] },
      { title: 'Order (by key)', items: ['store.order', 'store.order.invoice', 'store.order.pay', 'store.order.cancellation', 'store.order.cancel', 'store.order.review'].map((id) => ({ id })) },
      { title: 'Wallet (by key)', items: [{ id: 'store.wallet' }, { id: 'store.wallet.withdraw' }] },
      { title: 'Waitlist', items: [{ id: 'store.waitlist', name: 'Package waitlist (sold-out dates)' }] },
      { title: 'Webhooks (server to server)', items: [{ id: 'store.webhook.razorpay' }] },
    ],
  },
  {
    key: 'customer', number: 6, title: 'Customer — sign-in and my account',
    description: 'Customer accounts of the website and app: register, sign in (phone + password, or phone + SMS code), tokens, profile, and the customer’s own package bookings, hotel & homestay bookings, payments, wallet, coupons, reviews and waitlist.',
    folders: [
      { title: 'Sign-in', items: ['customer.config', 'customer.register', 'customer.register.verify', 'customer.login', 'customer.login.otp', 'customer.login.verify', 'customer.otp.resend', 'customer.token.refresh', 'customer.password.forgot', 'customer.password.reset', 'customer.password.link.check', 'customer.password.link', 'customer.logout'].map((id) => ({ id })) },
      { title: 'Profile', items: ['customer.me', 'customer.me.update', 'customer.me.password', 'customer.me.phone', 'customer.me.phone.verify'].map((id) => ({ id })) },
      { title: 'My package bookings', items: ['customer.me.packages', 'customer.me.package', 'customer.me.package.cancellation', 'customer.me.package.cancel', 'customer.me.package.pay', 'customer.me.package.invoice', 'customer.me.package.review'].map((id) => ({ id })) },
      { title: 'My hotel & homestay bookings', items: [
        { id: 'customer.me.hotels', name: 'My hotel and homestay bookings' },
        { id: 'customer.me.hotels', name: 'My homestay & villa bookings only', preset: { propertyType: 'homestay-villa' } },
        ...['customer.me.hotel', 'customer.me.hotel.cancellation', 'customer.me.hotel.cancel', 'customer.me.hotel.pay', 'customer.me.hotel.invoice', 'customer.me.hotel.review'].map((id) => ({ id })),
      ] },
      { title: 'Payments, wallet & coupons', items: ['customer.me.payments', 'customer.me.wallet', 'customer.me.wallet.withdraw', 'customer.me.coupons'].map((id) => ({ id })) },
      { title: 'Reviews & waitlist', items: ['customer.me.reviews', 'customer.me.waitlist', 'customer.me.waitlist.join', 'customer.me.waitlist.cancel'].map((id) => ({ id })) },
    ],
  },
  {
    key: 'referral', number: 7, title: 'Referral — refer a friend',
    description: 'The referral programme: its rules, checking and using a code, the customer’s own code and rewards.',
    folders: [{ title: 'Referral', items: ['referrals.program', 'referrals.validate', 'referrals.apply', 'referrals.me', 'customer.me.referral', 'customer.me.referral.apply'].map((id) => ({ id })) }],
  },
  {
    key: 'agent', number: 8, title: 'Travel Agent',
    description: 'Apply to become a travel agent, and check an agent code before checkout.',
    folders: [{ title: 'Travel agent', items: ['agents.apply', 'agents.code'].map((id) => ({ id })) }],
  },
  {
    key: 'forms', number: 9, title: 'Forms',
    description: 'The Contact Us form: its settings (fields shown, required, labels) and sending a message.',
    folders: [{ title: 'Contact Us', items: ['contact.form', 'contact.send'].map((id) => ({ id })) }],
  },
  {
    key: 'media', number: 10, title: 'Media',
    description: 'The media library: images and files used by the content, with every image size.',
    folders: [{ title: 'Media library', items: ['media.list', 'media.one'].map((id) => ({ id })) }],
  },
  {
    key: 'website', number: 11, title: 'Website pages',
    description: 'The pages of the website (home, hotels, about us, gallery, policies …) and its header and footer, as edited in the admin. '
      + 'A page has `sections`: its blocks from top to bottom. Every block has `__component` (which block it is, e.g. `website.tile-slider`) and its own texts, links and pictures; draw them in the order given and skip a block you do not know. '
      + 'A page without blocks (FAQ, policies) has only `title` and `content`. Search engine texts are in `seo`. '
      + '**On / off:** the switches under *Website pages* in the admin only close the pages this server shows itself (`/home`, `/gallery` …); the API keeps answering published pages. To hide a page here too, unpublish it. '
      + 'Tours, hotels, trips and coins inside these blocks are sample texts; live packages and hotels come from groups 1 – 4.',
    folders: [
      { title: 'Pages', items: [
        { id: 'content.find', name: 'List pages', preset: { plural: 'pages', fields: 'title,slug', sort: 'title:asc' }, example: 'content.find#pages-list', note: '`fields` keeps the answer small: without it every page comes with all its blocks.' },
        { id: 'content.findOne', name: 'One page with its blocks', preset: { plural: 'pages', idOrSlug: '{{page_slug}}' } },
      ] },
      { title: 'Header & footer', items: [{ id: 'content.single', name: 'Header & Footer (logo, menu, phone numbers, links)', preset: { singular: 'website-layout' } }] },
    ],
  },
  {
    key: 'others', number: 12, title: 'Others',
    description: 'API information, the CMS user sign-in (team tools), and the general content endpoints for every other content type (blogs, site settings …) — reading, and for CMS users writing.',
    folders: [
      { title: 'API info', items: [{ id: 'core.info' }] },
      { title: 'Content (any content type)', items: [
        { id: 'content.find', name: 'List entries (e.g. blogs)', preset: { plural: 'blogs' } },
        { id: 'content.findOne', name: 'One entry (e.g. a blog post)', preset: { plural: 'blogs' } },
        { id: 'content.single', name: 'A single type (e.g. site settings)' },
        ...['content.create', 'content.update', 'content.delete', 'content.restore', 'content.publish', 'content.unpublish'].map((id) => ({ id })),
      ] },
      { title: 'CMS user sign-in (team tools)', items: ['auth.login', 'auth.register', 'auth.forgot', 'auth.reset', 'auth.change', 'auth.rules', 'users.me'].map((id) => ({ id })) },
    ],
  },
];

/** Postman variables the groups add (filters and the per-type ids). */
export const GROUP_VARS = [
  { key: 'page_slug', description: 'Slug of a website page: home, hotels, homestays-villas, about-us, contact-us, gallery, faq …', value: 'enquiry' },
  { key: 'group_package_category', description: 'Package Category id or slug for the group package filter (includes its sub-categories)', value: 'holidays' },
  { key: 'group_package_destination', description: 'Destination id or slug for the group package filter (includes the places below it)', value: 'india' },
  { key: 'group_package_id', description: 'Group package id or slug', filledBy: '1 · List group packages' },
  { key: 'personal_package_category', description: 'Package Category id or slug for the personal package filter', value: 'holidays' },
  { key: 'personal_package_destination', description: 'Destination id or slug for the personal package filter', value: 'india' },
  { key: 'personal_package_id', description: 'Personal package id or slug', filledBy: '2 · List personal packages' },
  { key: 'hotel_category', description: 'Hotel Category id or slug for the hotel search (includes its sub-categories)', value: '' },
  { key: 'hotel_location', description: 'Hotel Location id or slug (includes everything below it)', value: 'india' },
  { key: 'homestay_category', description: 'Homestays & Villas Category id or slug', value: '' },
  { key: 'homestay_location', description: 'Homestays & Villas Location id or slug', value: 'india' },
  { key: 'hotel_destination', description: 'Destination id or slug for the hotel search (includes the places below it)', value: 'india' },
  { key: 'homestay_destination', description: 'Destination id or slug for the homestay search', value: 'india' },
  { key: 'homestay_id', description: 'Homestay / villa id or slug', filledBy: '4 · Search Homestays & Villas' },
  { key: 'homestay_booking_id', description: 'Homestay booking id', filledBy: '4 · Book a homestay / villa' },
  { key: 'homestay_booking_key', description: 'Secret homestay booking key', filledBy: '4 · Book a homestay / villa', secret: true },
  { key: 'homestay_booking_number', description: 'Homestay booking number', filledBy: '4 · Book a homestay / villa' },
];

/**
 * The groups for a documentation model: each item becomes a copy of its (switched-on, edition-filtered) endpoint
 * with title / preset / rename; empty folders and groups are dropped; unlisted endpoints go to Others.
 * @param {object[]} endpoints  every endpoint of the model (already asPost-converted)
 */
export function buildGroups(endpoints) {
  const byId = new Map(endpoints.map((e) => [e.id, e]));
  const used = new Set();
  const out = [];
  for (const g of GROUPS) {
    const folders = [];
    for (const f of g.folders) {
      const items = [];
      for (const it of f.items) {
        const e = byId.get(it.id);
        if (!e) continue;
        used.add(e.id);
        items.push({ ...e, title: it.name || e.title, preset: it.preset || null, rename: it.rename && Object.keys(it.rename).length ? it.rename : null, groupNote: it.note || null, group: g.key, ...(groupExample(it.example || e.id, it.preset || g.examplePreset) ? { response: groupExample(it.example || e.id, it.preset || g.examplePreset) } : {}) });
      }
      if (items.length) folders.push({ title: f.title, endpoints: items });
    }
    out.push({ key: g.key, number: g.number, title: g.title, description: g.description, folders });
  }
  const rest = endpoints.filter((e) => !used.has(e.id));
  if (rest.length) {
    const others = out.find((g) => g.key === 'others');
    others.folders.push({ title: 'More', endpoints: rest.map((e) => ({ ...e, preset: null, rename: null, groupNote: null, group: 'others' })) });
  }
  return out.filter((g) => g.folders.length).map((g) => ({ ...g, label: `${g.number} · ${g.title}`, endpoints: g.folders.flatMap((f) => f.endpoints) }));
}

/** Postman variables renamed for an item: "{{hotel_id}}" → "{{homestay_id}}" (also in test scripts), "<hotel_id>" in curl. */
export function applyRename(text, rename) {
  if (!rename) return text;
  let s = text;
  for (const [from, to] of Object.entries(rename)) {
    s = s.split(`{{${from}}}`).join(`{{${to}}}`).split(`<${from}>`).join(`<${to}>`).split(`'${from}'`).join(`'${to}'`);
  }
  return s;
}

export default { GROUPS, GROUP_VARS, buildGroups, applyRename };
