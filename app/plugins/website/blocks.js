/**
 * Website components — the single catalogue of everything a website page is built from.
 *
 *  PARTS   small reusable field groups used inside blocks (a tile, a hotel card, an office …)
 *  BLOCKS  page sections an editor can add to a Page (Page → Sections)
 *
 * Every block `website.<name>` is drawn by app/views/website/blocks/<name>.ejs and may state what it needs:
 *   css / js  files of public/site/css and public/site/js (loaded once, in the order of CSS_ORDER / JS_ORDER)
 *   under     address of the menu item that stays highlighted on this page
 *   body      extra <body> classes
 *   hero      true = the block brings its own top bar and menu, so the normal site header is not shown
 *   account   true = the block is shown inside the "My account" frame (side panel)
 *
 * Editors may change the fields in the Content-Type Builder: existing components are never overwritten.
 */
const str = (name, o = {}) => ({ name, type: 'string', ...o });
const text = (name, o = {}) => ({ name, type: 'text', ...o });
const lines = (name, description = 'One per line.', o = {}) => ({ name, type: 'text', description, ...o });
const int = (name, o = {}) => ({ name, type: 'integer', min: 0, ...o });
const bool = (name, o = {}) => ({ name, type: 'boolean', default: false, ...o });
const img = (name, o = {}) => ({ name, type: 'media', multiple: false, allowedTypes: ['images'], ...o });
const imgs = (name, o = {}) => ({ name, type: 'media', multiple: true, allowedTypes: ['images'], ...o });
const pick = (name, values, o = {}) => ({ name, type: 'enumeration', enum: values, allowNewValues: false, default: values[0], ...o });
const many = (name, part, o = {}) => ({ name, type: 'component', component: `website.${part}`, repeatable: true, ...o });
const url = (name = 'url', o = {}) => str(name, { description: 'Page address, e.g. /hotels, a full https:// link or tel:+91…', ...o });
const heading = (o = {}) => text('heading', { description: 'A new line here is a new line on the page.', ...o });

/** Price fields shared by every card. */
const PRICE = [
  int('price', { required: true, description: 'Selling price in ₹.' }),
  int('old_price', { description: 'Price before discount in ₹ (shown crossed out).' }),
  str('discount', { maxLength: 30, description: 'e.g. 10% OFF. Empty = worked out from the two prices.' }),
];
const TAX = int('tax', { description: 'Taxes & fees in ₹ per night.' });

export const PARTS = [
  { name: 'link', displayName: 'Link', icon: 'i:link', attributes: [str('label', { required: true, maxLength: 120 }), url()] },
  { name: 'icon-link', displayName: 'Icon link', icon: 'i:link', attributes: [str('label', { required: true, maxLength: 120 }), img('icon'), url()] },
  { name: 'menu-item', displayName: 'Menu item', icon: 'i:list', attributes: [
    str('label', { required: true, maxLength: 80 }), text('short_label', { maxLength: 80, description: 'Label in the header of inner pages. A new line here is a new line in the menu.' }),
    url(), img('icon', { description: 'Colour icon (home, hotel, homestay and enquiry pages).' }), img('icon_dark', { description: 'Line icon (header of inner pages).' })] },
  { name: 'social-link', displayName: 'Social link', icon: 'i:link', attributes: [pick('network', ['facebook', 'instagram', 'youtube', 'whatsapp'], { required: true }), url()] },
  { name: 'place', displayName: 'Place', icon: 'i:map-pin', description: 'A city or place in a search list.', attributes: [str('name', { required: true, maxLength: 80 }), str('area', { maxLength: 100, description: 'Shown below the name, e.g. West Bengal, India.' })] },
  { name: 'tile', displayName: 'Image tile', icon: 'i:image', attributes: [str('title', { required: true, maxLength: 120 }), img('image'), text('text', { maxLength: 400 }), url()] },
  { name: 'explore-group', displayName: 'Explore group', icon: 'i:map-pin', attributes: [str('title', { required: true, maxLength: 80 }), img('image'), url(), many('links', 'link')] },
  { name: 'info-card', displayName: 'Info card', icon: 'i:star', attributes: [pick('icon', ['target', 'eye', 'pin', 'building', 'globe']), str('title', { required: true, maxLength: 120 }), text('text')] },
  { name: 'counter', displayName: 'Counter', icon: 'i:star', attributes: [img('icon'), int('number', { required: true }), str('suffix', { maxLength: 5 }), str('label', { required: true, maxLength: 60 })] },
  { name: 'person', displayName: 'Team member', icon: 'i:user', attributes: [str('name', { required: true, maxLength: 100 }), str('role', { maxLength: 100 }), img('photo')] },
  { name: 'office', displayName: 'Office (short)', icon: 'i:map-pin', attributes: [str('name', { required: true, maxLength: 80 }), str('label', { maxLength: 60 }), bool('main', { description: 'Highlight this office.' })] },
  { name: 'office-card', displayName: 'Office card', icon: 'i:building', attributes: [
    str('name', { required: true, maxLength: 80 }), str('tag', { maxLength: 60, description: 'e.g. Head Office. A tagged office is highlighted.' }), pick('tag_icon', ['building', 'globe']),
    text('address', { maxLength: 400 }), lines('phones', 'One number per line. Add a name after “|”: 9547142736 | Mr. Gour'), str('email', { maxLength: 150 })] },
  { name: 'office-group', displayName: 'Office group', icon: 'i:building', attributes: [str('title', { required: true, maxLength: 80 }), pick('layout', ['Grid', 'Two large', 'Single']), many('offices', 'office-card')] },
  { name: 'album', displayName: 'Photo album', icon: 'i:image', attributes: [str('title', { required: true, maxLength: 150 }), str('date', { maxLength: 60 }), img('cover'), imgs('photos')] },
  { name: 'video', displayName: 'Video', icon: 'i:image', attributes: [str('title', { required: true, maxLength: 200 }), str('subtitle', { maxLength: 150 }), pick('source', ['youtube', 'facebook']), text('embed_url', { required: true, maxLength: 1000, description: 'YouTube: https://www.youtube.com/embed/… · Facebook: the plugins/post.php link.' }), img('cover')] },
  { name: 'photo', displayName: 'Photo with caption', icon: 'i:image', attributes: [img('image', { required: true }), str('caption', { maxLength: 150 })] },
  { name: 'tour-card', displayName: 'Tour card', icon: 'i:tag', attributes: [
    str('title', { required: true, maxLength: 120 }), img('image'), bool('premium', { description: 'Show the “Premium” ribbon.' }), int('days', { required: true }), int('nights', { required: true }),
    lines('stays', 'One place per line with the nights after “|”: South Goa | 4N'), lines('includes'), lines('highlights'), ...PRICE, url()] },
  { name: 'stay-card', displayName: 'Hotel / homestay card', icon: 'i:hotel', attributes: [
    str('name', { required: true, maxLength: 120 }), img('image'), str('location', { maxLength: 200 }), str('room', { maxLength: 120, description: 'e.g. AC Deluxe · For 2 Adults' }), lines('amenities'), ...PRICE, TAX, url()] },
  { name: 'stay-row', displayName: 'Hotel result row', icon: 'i:hotel', attributes: [
    str('name', { required: true, maxLength: 120 }), int('stars', { min: 1, max: 5, default: 3 }), str('location', { maxLength: 200 }), lines('nearby'), imgs('photos'),
    lines('amenities', 'One per line, used by the filters on the page: Swimming Pool, Wi-Fi, Restaurant, Room Service, Parking.'),
    str('rating', { maxLength: 4, description: 'Google rating, e.g. 4.6' }), int('reviews', { description: 'Number of Google reviews.' }), ...PRICE, TAX, url()] },
  { name: 'day-plan', displayName: 'Itinerary day (page)', icon: 'i:calendar', attributes: [str('title', { required: true, maxLength: 150 }), text('text'), lines('includes'), lines('excludes'), lines('sightseeing'), lines('activities')] },
  { name: 'policy', displayName: 'Policy', icon: 'i:shield', attributes: [str('title', { required: true, maxLength: 120 }), lines('rules', 'One rule per line. Text before “|” is bold: 1st Payment: | At the time of booking …')] },
  { name: 'room-row', displayName: 'Room row', icon: 'i:bed', attributes: [
    str('name', { required: true, maxLength: 120 }), str('anchor', { maxLength: 60, description: 'Short name for shared links, e.g. suite → …#room-suite' }),
    pick('cooling', ['AC', 'Non-AC']), bool('breakfast'), lines('facilities'), ...PRICE, TAX, url()] },
  { name: 'amenity', displayName: 'Amenity', icon: 'i:star', attributes: [pick('icon', ['pool', 'food', 'wifi', 'laundry', 'parking', 'ac', 'bell', 'users', 'lift']), str('label', { required: true, maxLength: 60 })] },
  { name: 'step', displayName: 'Step', icon: 'i:list', attributes: [str('title', { required: true, maxLength: 100 }), text('text', { maxLength: 400 })] },
  { name: 'earn-item', displayName: 'Way to earn', icon: 'i:gift', attributes: [img('icon'), str('title', { required: true, maxLength: 100 }), text('text', { maxLength: 400 }), str('link_label', { maxLength: 80 }), url()] },
].map((p) => ({ category: 'website', ...p }));

const CITY = [
  str('from_city', { maxLength: 80, default: 'Kolkata' }), str('from_area', { maxLength: 100 }), str('to_city', { maxLength: 80, default: 'Goa' }), str('to_area', { maxLength: 100 }),
  many('from_places', 'place', { description: 'Starting City list.' }), many('to_places', 'place', { description: 'Going City list.' }),
];
const SUPPORT = lines('support_phones', 'Phone numbers of “Talk to Expert”, one per line.');
const ACCOUNT = [str('title', { required: true, maxLength: 80 }), text('intro', { maxLength: 300 })];
const account = (page, js) => ({ account: true, allIcons: true, body: `account-page ${page}`, css: ['holiday', 'account'], js: ['account', js] });

export const BLOCKS = [
  // ── Top of the page with its own menu ───────────────────────────────────────
  { name: 'hero-holiday', displayName: 'Hero · Holiday search', icon: 'i:map', description: 'First screen of the home page: top bar, menu, search tabs and tour categories.',
    attributes: [...CITY, many('family_tiles', 'tile', { description: 'Group Tour → Family.' }), many('education_tiles', 'tile', { description: 'Group Tour → Education.' }),
      many('honeymoon_links', 'link'), many('honeymoon_tiles', 'tile'), many('categories', 'icon-link', { description: 'Tour categories below the search.' })],
    site: { hero: true, js: ['common'] } },
  { name: 'hero-stay', displayName: 'Hero · Hotel / homestay search', icon: 'i:map', description: 'First screen of the Hotels and Homestays pages.',
    attributes: [str('title', { required: true, maxLength: 100 }), str('city', { maxLength: 80 }), str('area', { maxLength: 100 }), str('placeholder', { maxLength: 100 }), str('room_note', { maxLength: 60 }),
      many('places', 'place'), url('results_url'), bool('homestay', { description: 'Tick for the homestays page.' })],
    site: { hero: true, body: 'hotel-page', css: ['hotel'], js: ['common', 'hotel'] } },
  { name: 'hero-enquiry', displayName: 'Hero · Enquiry form', icon: 'i:mail', description: 'First screen of the Enquiry page. Answers arrive in Contact messages.',
    attributes: [str('title', { required: true, maxLength: 100 }), ...CITY],
    site: { hero: true, body: 'hotel-page enquiry-page', css: ['hotel', 'enquiry'], js: ['common', 'enquiry'] } },

  // ── Home ────────────────────────────────────────────────────────────────────
  { name: 'tile-slider', displayName: 'Tile slider', icon: 'i:image', description: 'Heading with a row of sliding image tiles (North East Tour).', attributes: [heading({ required: true }), many('tiles', 'tile')], site: { js: ['slick', 'common'], css: ['slick'] } },
  { name: 'explore-more', displayName: 'Explore more', icon: 'i:map-pin', attributes: [heading({ required: true }), many('groups', 'explore-group'), img('art', { description: 'Drawing on the side.' })], site: {} },
  { name: 'window-slider', displayName: 'International slider', icon: 'i:image', description: 'Aeroplane with sliding windows.', attributes: [heading({ required: true }), img('art', { description: 'Aeroplane.' }), many('tiles', 'tile')], site: { js: ['slick', 'common'], css: ['slick'] } },
  { name: 'destination-slider', displayName: 'Top destinations', icon: 'i:map-pin', description: 'Sliding destinations with a starting price.', attributes: [heading({ required: true }), many('tiles', 'tile')], site: { js: ['slick', 'common'], css: ['slick'] } },
  { name: 'destination-grid', displayName: 'Popular destinations', icon: 'i:map-pin', attributes: [heading({ required: true }), many('tiles', 'tile')], site: {} },
  { name: 'faq', displayName: 'FAQ', icon: 'i:list', attributes: [heading({ required: true }), { name: 'items', type: 'component', component: 'shared.faq-item', repeatable: true }], site: { js: ['common'] } },

  // ── Hotels / homestays ──────────────────────────────────────────────────────
  { name: 'featured-stay', displayName: 'Featured property', icon: 'i:hotel', description: 'One large property with photos, amenities and price.',
    attributes: [str('kicker', { maxLength: 80 }), heading({ required: true }), str('badge', { maxLength: 60 }), str('name', { required: true, maxLength: 120 }), int('stars', { min: 1, max: 5, default: 3 }), str('location', { maxLength: 200 }), imgs('photos'),
      str('rating', { maxLength: 4, description: 'Google rating, e.g. 4.5' }), url('rating_url'), lines('nearby'), many('amenities', 'amenity'), ...PRICE, TAX, url('details_url'), str('phone', { maxLength: 20 })],
    site: { css: ['hotel'], js: ['common', 'hotel'] } },
  { name: 'stay-slider', displayName: 'Hotel / homestay slider', icon: 'i:hotel', attributes: [heading({ required: true }), many('stays', 'stay-card')], site: { css: ['slick', 'hotel'], js: ['slick', 'common', 'hotel'] } },

  // ── Inner pages ─────────────────────────────────────────────────────────────
  { name: 'page-banner', displayName: 'Page banner', icon: 'i:image', attributes: [str('title', { required: true, maxLength: 100 }), img('image'), img('mobile_image', { description: 'Shown on phones.' })], site: {} },
  { name: 'info-cards', displayName: 'Info cards', icon: 'i:star', description: 'Mission / vision cards.', attributes: [many('cards', 'info-card')], site: { body: 'about-page', css: ['holiday', 'about'] } },
  { name: 'counters', displayName: 'Counters', icon: 'i:star', attributes: [str('label', { maxLength: 100, description: 'Read aloud by screen readers.' }), many('items', 'counter')], site: { body: 'about-page', css: ['holiday', 'about'], js: ['about'] } },
  { name: 'team', displayName: 'Team', icon: 'i:users', attributes: [heading({ required: true }), many('people', 'person')], site: { body: 'about-page', css: ['holiday', 'about'] } },
  { name: 'office-list', displayName: 'Office list (short)', icon: 'i:map-pin', attributes: [heading({ required: true }), many('offices', 'office'), str('button_label', { maxLength: 60 }), url('button_url')], site: { body: 'about-page', css: ['holiday', 'about'] } },
  { name: 'enquiry-form', displayName: 'Enquiry form', icon: 'i:mail', description: 'Tour / hotel / general enquiry. Answers arrive in Contact messages.', attributes: [heading({ required: true }), text('intro', { maxLength: 300 }), ...CITY], site: { body: 'contact-page', css: ['holiday', 'enquiry', 'contact'], js: ['common', 'enquiry'] } },
  { name: 'office-directory', displayName: 'Office directory', icon: 'i:building', description: 'Offices with address, phone and email, in groups.', attributes: [many('groups', 'office-group')], site: { body: 'contact-page', css: ['holiday', 'enquiry', 'contact'] } },
  { name: 'gallery', displayName: 'Photo & video gallery', icon: 'i:image', attributes: [text('intro', { maxLength: 300 }), many('albums', 'album'), many('videos', 'video')], site: { body: 'gallery-page', css: ['holiday', 'gallery'], js: ['gallery'] } },
  { name: 'rich-text', displayName: 'Text', icon: 'i:list', description: 'Free text, e.g. a policy.', attributes: [str('heading', { maxLength: 150 }), { name: 'body', type: 'richtext', format: 'html' }], site: { css: ['holiday'] } },

  // ── Holiday packages ────────────────────────────────────────────────────────
  { name: 'holiday-search', displayName: 'Holiday search banner', icon: 'i:map', attributes: [str('title', { required: true, maxLength: 100 }), str('subtitle', { maxLength: 150 }), img('background'), str('from_city', { maxLength: 80, default: 'Kolkata' }), str('to_city', { maxLength: 80, default: 'Goa' })], site: { under: '/home', css: ['holiday'], js: ['holiday'] } },
  { name: 'category-bar', displayName: 'Tour categories', icon: 'i:list', attributes: [many('categories', 'icon-link')], site: { css: ['holiday'], js: ['holiday'] } },
  { name: 'tour-list', displayName: 'Tour list with filters', icon: 'i:tag', attributes: [many('tours', 'tour-card'), str('star_counts', { maxLength: 40, description: 'Hotel Category filter — tours below 3, 3, 4 and 5 star: 0 | 2 | 0 | 8' }), str('transport_counts', { maxLength: 20, description: 'Train / Flight filter: 0 | 2' }), img('offer_image'), str('offer_text', { maxLength: 150 }), url('offer_url')], site: { css: ['holiday'], js: ['holiday'] } },
  { name: 'tour-detail', displayName: 'Tour detail', icon: 'i:tag', description: 'Heading, photo, itinerary, inclusions, policies, highlights and price.',
    attributes: [str('title', { required: true, maxLength: 120 }), int('days', { required: true }), int('nights', { required: true }), lines('stays', 'One place per line with the nights after “|”: Shimla | 2 Night'), img('image'), str('image_text', { maxLength: 150, description: 'Describes the photo for screen readers.' }),
      ...PRICE, url('book_url'), many('itinerary', 'day-plan'), text('inclusion_note'), lines('includes'), lines('excludes'), many('policies', 'policy'), text('highlight_note'), lines('highlights'), SUPPORT],
    site: { under: '/home', body: 'detail-page', css: ['slick', 'holiday'], js: ['slick', 'tour-detail'] } },
  { name: 'similar-tours', displayName: 'Similar tours', icon: 'i:tag', attributes: [heading({ required: true }), many('tours', 'tour-card')], site: { body: 'detail-page', css: ['slick', 'holiday'], js: ['slick', 'tour-detail'] } },

  // ── Hotel results / detail ──────────────────────────────────────────────────
  { name: 'hotel-search', displayName: 'Hotel search banner', icon: 'i:map', attributes: [str('title', { maxLength: 80, default: 'Hotels in', description: 'The city is added after this text.' }), str('subtitle', { maxLength: 150 }), img('background'), str('city', { required: true, maxLength: 80 }), url('results_url')], site: { under: '/hotels', body: 'hotel-list-page', css: ['holiday', 'hotel-list'], js: ['hotel-list'] } },
  { name: 'hotel-list', displayName: 'Hotel list with filters', icon: 'i:hotel', attributes: [str('city', { maxLength: 80 }), int('min_price', { default: 1500 }), int('max_price', { default: 10000 }), many('hotels', 'stay-row')], site: { under: '/hotels', body: 'hotel-list-page', css: ['holiday', 'hotel-list'], js: ['hotel-list'] } },
  { name: 'hotel-detail', displayName: 'Hotel detail', icon: 'i:hotel', description: 'Heading, photos, rooms, amenities, map, policy and price.',
    attributes: [str('name', { required: true, maxLength: 120 }), int('stars', { min: 1, max: 5, default: 3 }), str('address', { maxLength: 300 }), lines('nearby', 'One place per line with the distance after “|”: Baga Beach | 1.5 km'), many('photos', 'photo'),
      many('rooms', 'room-row'), many('amenities', 'amenity'), str('map_query', { maxLength: 200, description: 'Place shown on Google Maps, e.g. Calangute, Goa' }), many('policies', 'policy'),
      ...PRICE, TAX, str('price_room', { maxLength: 100, description: 'Room of the lowest price.' }), str('rating', { maxLength: 4 }), SUPPORT],
    site: { under: '/hotels', body: 'detail-page hotel-detail-page', css: ['holiday', 'hotel-detail'], js: ['hotel-detail'] } },

  // ── My account ──────────────────────────────────────────────────────────────
  { name: 'account-profile', displayName: 'Account · Profile', icon: 'i:user', attributes: ACCOUNT, site: account('profile-page', 'profile') },
  { name: 'account-trips', displayName: 'Account · My trips', icon: 'i:calendar', attributes: ACCOUNT, site: account('trips-page', 'my-trips') },
  { name: 'account-coins', displayName: 'Account · TQ Coin', icon: 'i:gift', attributes: [...ACCOUNT, str('earn_title', { maxLength: 100 }), str('earn_intro', { maxLength: 200 }), many('earn_items', 'earn-item')], site: account('coin-page', 'tq-coin') },
  { name: 'account-refer', displayName: 'Account · Refer a friend', icon: 'i:users', attributes: [...ACCOUNT, str('hero_title', { maxLength: 120 }), int('reward', { default: 200, description: 'TQ Coins for each of the two friends.' }), str('steps_title', { maxLength: 100 }), str('steps_intro', { maxLength: 200 }), many('steps', 'step'), text('terms', { maxLength: 500 })], site: account('refer-page', 'refer-a-friend') },
].map((b) => ({ category: 'website', ...b }));

/** Header & Footer: one entry shared by every page. */
export const LAYOUT_TYPE = {
  kind: 'singleType', displayName: 'Header & Footer', singularName: 'website-layout', pluralName: 'website-layouts', icon: 'i:list', draftAndPublish: false,
  description: 'Logo, menu, phone numbers, social links and footer of every website page.',
  attributes: [
    img('logo'), many('menu', 'menu-item'), lines('phones', 'Phone numbers at the top of the page, one per line.'), many('social', 'social-link', { description: 'Top of the page.' }),
    text('footer_about', { maxLength: 400 }), many('footer_social', 'social-link'), many('footer_links', 'link', { description: 'Quick Links.' }), many('policy_links', 'link'),
    lines('footer_phones', 'Footer phone numbers, one per line, e.g. +91 95471 42736'), str('footer_email', { maxLength: 150 }), url('android_url'), url('apple_url'), str('copyright', { maxLength: 200 }),
  ],
};

/** One load order for all pages, so blocks of different pages can be mixed. */
export const CSS_ORDER = ['slick', 'common', 'holiday', 'hotel', 'hotel-detail', 'hotel-list', 'enquiry', 'contact', 'about', 'gallery', 'account', 'extra'];
export const JS_ORDER = ['jquery.min', 'login', 'slick.min', 'menu', 'forms', 'common', 'hotel', 'enquiry', 'about', 'gallery', 'holiday', 'tour-detail', 'hotel-list', 'hotel-detail', 'account', 'profile', 'my-trips', 'tq-coin', 'refer-a-friend'];

export const uidOf = (name) => `website.${name}`;
export const BLOCK_BY_UID = new Map(BLOCKS.map((b) => [uidOf(b.name), b]));

/** What a page needs, worked out from the blocks on it. */
export function pageAssets(sections = []) {
  const used = sections.map((s) => BLOCK_BY_UID.get(s.__component)).filter(Boolean);
  const hero = Boolean(used[0]?.site.hero);
  const css = new Set(['common', 'extra']);
  const js = new Set(['jquery.min', 'login', 'forms']);
  const body = new Set();
  if (!hero) { css.add('holiday'); js.add('menu'); } // header of the inner pages
  if (sections.some((s) => s.__component === 'website.hero-stay' && s.homestay)) body.add('homestay-page');
  for (const { site } of used) {
    site.css?.forEach((f) => css.add(f));
    site.js?.forEach((f) => js.add(f === 'slick' ? 'slick.min' : f));
    site.body?.split(' ').forEach((c) => body.add(c));
  }
  return {
    hero,
    account: used.some((b) => b.site.account),
    allIcons: used.some((b) => b.site.allIcons), // the script of the page draws icons too
    under: used.find((b) => b.site.under)?.site.under || null,
    css: CSS_ORDER.filter((f) => css.has(f)),
    js: JS_ORDER.filter((f) => js.has(f)),
    body: [hero ? 'home-page' : 'inner-page', ...body].join(' '),
  };
}
