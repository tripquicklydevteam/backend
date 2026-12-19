/**
 * Hotel ⇄ Content-Type Builder
 * ────────────────────────────
 * Hotel details live in the "Hotel" collection type (API id hotel-property) — and homestays / villas in
 * "Homestays & Villas" (homestay-villa), a copy of it on the same booking engine — so roles with
 * Content Manager permissions edit them, and anyone allowed in the Content-Type Builder can add,
 * change or remove fields. Fields are grouped in components (hotel.location, hotel.contact,
 * hotel.policies, hotel.amenities, hotel.highlight, hotel.nearby-place).
 *
 * The booking engine keeps its own copy (tq_hotels) for fast search: every save, publish,
 * unpublish, trash and restore of a Hotel entry is mirrored here. Rooms are a repeatable component
 * (hotel.room → Inventory & occupancy, Photos & amenities, Rate plans → Special date prices), copied
 * to the engine's room types and rate plans on save (see roomComponents.js). Availability and
 * bookings stay in the Hotel plugin; a summary box in the editor links to them.
 */
import { Op } from 'sequelize';
import { HttpError } from '../../../services/errors.js';
import { HOTEL_AMENITIES, ROOM_CATEGORIES, BED_TYPES, ROOM_VIEWS, ROOM_AMENITIES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, HOTEL_UID, HOMESTAY_UID, PROPERTY_KINDS, isPropertyUid } from './catalog.js';
import { toMinor } from './service.js';
import { createRoomComponents, roomComponentDefs, ROOMS_FIELD } from './roomComponents.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Live lists (Room options) for the room editor inside the Hotel edit page. */
const catalog = { ROOM_CATEGORIES, BED_TYPES, ROOM_VIEWS, ROOM_AMENITIES, MEAL_PLANS, AC_TYPES, PAYMENT_RULES, WEEKDAYS };
import { HOTEL_TAXONOMY_FIELDS, CATEGORY_UID, LOCATION_UID } from './taxonomySync.js';
import { STAY_PACKAGES_FIELD, stayPackagesFromEntry } from './stayPackages.js';

export { HOTEL_UID, HOMESTAY_UID };

export const HOTEL_COMPONENTS = [
  {
    category: 'hotel', name: 'location', displayName: 'Hotel Location', icon: 'i:map-pin',
    description: 'Address and map position of a hotel.',
    attributes: [
      { name: 'address', type: 'text', maxLength: 300 },
      { name: 'landmark', type: 'string', maxLength: 150, description: 'e.g. Near Mall Road' },
      { name: 'city', type: 'string', maxLength: 100 },
      { name: 'state', type: 'string', maxLength: 100 },
      { name: 'postcode', type: 'string', maxLength: 20, description: 'PIN code (6 digits in India).' },
      { name: 'country', type: 'string', maxLength: 2, default: 'IN', description: '2-letter country code.' },
      { name: 'latitude', type: 'float' },
      { name: 'longitude', type: 'float' },
      { name: 'map_url', type: 'string', maxLength: 500, description: 'Google Maps link (optional).' },
    ],
  },
  {
    category: 'hotel', name: 'contact', displayName: 'Hotel Contact', icon: 'i:phone',
    description: 'Front desk contact details and GSTIN.',
    attributes: [
      { name: 'phone', type: 'string', maxLength: 30, description: 'Indian (98765 43210) or international with + and country code.' },
      { name: 'whatsapp', type: 'string', maxLength: 30 },
      { name: 'email', type: 'email' },
      { name: 'website', type: 'string', maxLength: 300 },
      { name: 'gstin', type: 'string', maxLength: 15 },
    ],
  },
  {
    category: 'hotel', name: 'policies', displayName: 'Hotel Policies', icon: 'i:shield',
    description: 'Check-in / check-out times and house rules.',
    attributes: [
      { name: 'check_in_time', type: 'time', description: 'From, e.g. 14:00' },
      { name: 'check_out_time', type: 'time', description: 'By, e.g. 11:00' },
      { name: 'child_max_age', type: 'integer', min: 0, max: 17, default: 12, description: 'Children up to this age; older children count as adults.' },
      { name: 'cancellation_policy', type: 'text', maxLength: 2000, description: 'Extra text. Each rate plan has its own cancellation rule.' },
      { name: 'children_policy', type: 'text', maxLength: 1000 },
      { name: 'id_proof', type: 'text', maxLength: 500 },
      { name: 'pets_policy', type: 'text', maxLength: 500 },
      { name: 'other_rules', type: 'text', maxLength: 2000 },
      { name: 'couple_friendly', type: 'boolean', default: false },
      { name: 'local_id_allowed', type: 'boolean', default: false },
      { name: 'smoking_allowed', type: 'boolean', default: false },
    ],
  },
  {
    category: 'hotel', name: 'amenities', displayName: 'Hotel Amenities', icon: 'i:building',
    description: 'Facilities of the hotel.',
    attributes: [
      { name: 'hotel_amenities', type: 'enumeration', multiple: true, enum: Object.values(HOTEL_AMENITIES), description: 'Tick everything the hotel offers. Add new values while editing.' },
      { name: 'other_amenities', type: 'text', maxLength: 500, description: 'Anything else, comma-separated.' },
    ],
  },
  {
    category: 'hotel', name: 'highlight', displayName: 'Hotel Highlight', icon: 'i:star',
    description: 'One selling point, e.g. “Valley-view rooms”.',
    attributes: [{ name: 'text', type: 'string', required: true, maxLength: 120 }],
  },
  {
    category: 'hotel', name: 'nearby-place', displayName: 'Nearby Place', icon: 'i:map-pin',
    description: 'Airport, station or attraction near the hotel.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 120 },
      { name: 'type', type: 'enumeration', enum: ['Airport', 'Railway station', 'Bus stand', 'Attraction', 'Market', 'Hospital', 'Restaurant', 'Other'] },
      { name: 'distance_km', type: 'decimal', min: 0 },
    ],
  },
];

export const HOTEL_CLASSES = ['Budget', 'Standard', 'Deluxe', 'Super Deluxe', 'Premium', 'Luxury'];
export const PROPERTY_TYPES = ['Hotel', 'Resort', 'Boutique Hotel', 'Heritage Hotel', 'Homestay', 'Villa', 'Camp & Tents', 'Hostel', 'Houseboat', 'Guest House'];
export const THEMES = ['Beach', 'Hill Station', 'Wildlife', 'Honeymoon', 'Family', 'Business', 'Pilgrimage', 'Adventure'];

export function hotelContentType(registry) {
  return {
    kind: 'collectionType', displayName: 'Hotel', singularName: HOTEL_UID, pluralName: 'hotel-properties', icon: 'i:hotel', isSystem: true, draftAndPublish: true,
    description: 'Hotels for the Hotel booking plugin. Rooms (inventory, photos & amenities, rate plans) are in the Rooms field; publish a hotel to make it bookable.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 160 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'star_rating', type: 'integer', min: 1, max: 5, description: '1 to 5 stars. Leave empty if unrated.' },
      // Categories & location are content types of their own (Hotel Category, Hotel Location) — like Destination & Package Category.
      ...(registry.has(CATEGORY_UID) && registry.has(LOCATION_UID) ? HOTEL_TAXONOMY_FIELDS : [
        { name: 'hotel_class', type: 'enumeration', enum: HOTEL_CLASSES, description: 'Budget, Deluxe, Super Deluxe, Luxury…' },
        { name: 'property_type', type: 'enumeration', enum: PROPERTY_TYPES },
        { name: 'themes', type: 'enumeration', multiple: true, enum: THEMES },
      ]),
      { name: 'short_description', type: 'text', maxLength: 300 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'cover_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'gallery', type: 'media', multiple: true, allowedTypes: ['images', 'videos'] },
      ...(registry.getComponent('hotel.room') ? [ROOMS_FIELD] : []),
      { name: 'location', type: 'component', component: 'hotel.location', repeatable: false },
      { name: 'contact', type: 'component', component: 'hotel.contact', repeatable: false },
      { name: 'policies', type: 'component', component: 'hotel.policies', repeatable: false },
      { name: 'amenities', type: 'component', component: 'hotel.amenities', repeatable: false },
      { name: 'highlights', type: 'component', component: 'hotel.highlight', repeatable: true },
      { name: 'nearby', type: 'component', component: 'hotel.nearby-place', repeatable: true },
      ...(registry.getComponent('shared.seo') ? [{ name: 'seo', type: 'component', component: 'shared.seo', repeatable: false }] : []),
    ],
  };
}

const AMENITY_KEY = Object.fromEntries(Object.entries(HOTEL_AMENITIES).map(([k, l]) => [l.toLowerCase(), k]));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
const str = (v, max) => (v === null || v === undefined || v === '' ? null : String(v).trim().slice(0, max) || null);
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !Number.isNaN(v)));
const hhmm = (v, fallback) => (/^\d{2}:\d{2}/.test(String(v || '')) ? String(v).slice(0, 5) : fallback);

export function createContentSync(ctx, models, svc) {
  const { registry, entryService, hooks } = ctx;
  const { Hotel, HotelCategory, HotelLocation, HotelBooking } = models;
  let busy = false; // ignore our own writes (plugin → entry) while mirroring
  const rooms = createRoomComponents(ctx, models, svc);

  /** Create the components and the Hotel content type once (they are then normal builder items). */
  async function ensureContentType() {
    const { default: contentTypeService } = await import('../../../services/contentTypeService.js');
    for (const c of [...HOTEL_COMPONENTS, ...roomComponentDefs()]) {
      if (!registry.getComponent(`${c.category}.${c.name}`)) await contentTypeService.createComponent(c);
    }
    if (registry.has(HOTEL_UID)) return false;
    const schema = await contentTypeService.create(hotelContentType(registry));
    try {
      const { grantDefaultContentPermissions } = await import('../../../seeders/permissions.js');
      await grantDefaultContentPermissions(registry.getSchema(schema.uid), { includeAuthenticated: true });
    } catch (err) { console.error('[hotel] content permissions failed:', err.message); }
    console.log('[hotel] content type “Hotel” (hotel-property) created');
    return true;
  }

  /**
   * "Homestays & Villas" (homestay-villa): a copy of the Hotel type's fields as they are now (rooms & rates,
   * stay packages, categories, location, author, fields added in the builder…). Created once; after that it is
   * a normal builder type of its own. Its entries use the same booking engine as hotels.
   */
  async function ensureHomestayType() {
    if (registry.has(HOMESTAY_UID)) return false;
    const { default: contentTypeService } = await import('../../../services/contentTypeService.js');
    const hotel = registry.getSchema(HOTEL_UID);
    const K = PROPERTY_KINDS[HOMESTAY_UID];
    // Categories and location point at the homestay copies (Homestays & Villas Category / Location).
    const attributes = (hotel ? Object.entries(hotel.attributes).map(([name, a]) => ({ name, ...a })) : hotelContentType(registry).attributes).map((a) => {
      if (a.type === 'relation' && a.target === CATEGORY_UID && registry.has(K.categoryUid)) return { ...a, target: K.categoryUid, description: 'Class, property type and themes (Content Manager › Homestays & Villas Category).' };
      if (a.type === 'relation' && a.target === LOCATION_UID && registry.has(K.locationUid)) return { ...a, name: K.locationField, target: K.locationUid, description: 'Where it is (Content Manager › Homestays & Villas Location, any level).' };
      return a;
    });
    const schema = await contentTypeService.create({
      kind: 'collectionType', displayName: PROPERTY_KINDS[HOMESTAY_UID].plural, singularName: HOMESTAY_UID, pluralName: 'homestays-villas', icon: 'i:home', isSystem: true,
      draftAndPublish: hotel ? hotel.draftAndPublish : true,
      description: 'Homestays and villas — same booking features as Hotels (rooms & rates, inventory, bookings, payments, reviews). Publish one to make it bookable.',
      attributes,
    });
    try {
      const { grantDefaultContentPermissions } = await import('../../../seeders/permissions.js');
      await grantDefaultContentPermissions(registry.getSchema(schema.uid), { includeAuthenticated: true });
      // Roles that may manage Hotel entries get the same rights on Homestays & Villas.
      const { Permission } = ctx.models;
      if (Permission) {
        for (const p of await Permission.findAll({ where: { subject: HOTEL_UID } })) {
          if (!(await Permission.findOne({ where: { roleId: p.roleId, subject: HOMESTAY_UID, action: p.action } }))) await Permission.create({ roleId: p.roleId, subject: HOMESTAY_UID, action: p.action, conditions: p.conditions });
        }
        ctx.permissionService.invalidate?.();
      }
    } catch (err) { console.error('[hotel] Homestays & Villas permissions failed:', err.message); }
    console.log('[hotel] content type “Homestays & Villas” (homestay-villa) created');
    return true;
  }

  async function categoryId(name, kind) {
    const n = str(name, 80);
    if (!n) return null;
    const slug = n.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const found = await HotelCategory.findOne({ where: { slug } });
    if (found) return found.id;
    return (await HotelCategory.create({ name: n, slug, kind, sortOrder: 500 })).id;
  }

  /** Map the entry's fields to the booking engine's hotel row. */
  async function valuesFrom(raw, uid = HOTEL_UID) {
    const d = raw.data || {};
    const loc = obj(d.location);
    const con = obj(d.contact);
    const pol = obj(d.policies);
    const am = obj(d.amenities);
    const amenities = arr(am.hotel_amenities).map((l) => AMENITY_KEY[String(l).toLowerCase()] || String(l))
      .concat(String(am.other_amenities || '').split(',').map((s) => s.trim()).filter(Boolean)).slice(0, 80);
    // Categories: the "categories" relation (Hotel Category entries); older hotels: the three old dropdowns.
    const tx = ctx.taxonomy;
    const K = PROPERTY_KINDS[uid] || PROPERTY_KINDS[HOTEL_UID];
    let categoryIds = tx && arr(d.categories).length ? await tx.categoryIdsFor(arr(d.categories), K.categoryUid) : [];
    if (!categoryIds.length && (d.hotel_class || d.property_type || arr(d.themes).length)) {
      categoryIds = [await categoryId(d.hotel_class, 'class'), await categoryId(d.property_type, 'type'), ...(await Promise.all(arr(d.themes).map((t) => categoryId(t, 'theme'))))].filter(Boolean);
    }
    const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const star = num(d.star_rating);
    return {
      name: str(d.name, 160) || `${PROPERTY_KINDS[uid]?.label || 'Hotel'} #${raw.id}`,
      starRating: star && star >= 1 && star <= 5 ? Math.round(star) : null,
      categoryIds: [...new Set(categoryIds)],
      locationId: (tx && d[K.locationField] ? await tx.locationIdFor(d[K.locationField], K.locationUid) : null),
      address: str(loc.address, 300), city: str(loc.city, 100), state: str(loc.state, 100), postcode: str(loc.postcode, 20),
      country: /^[A-Za-z]{2}$/.test(String(loc.country || '')) ? String(loc.country).toUpperCase() : 'IN',
      latitude: num(loc.latitude), longitude: num(loc.longitude),
      phone: str(con.phone, 30), email: str(con.email, 254), gstin: str(con.gstin, 20),
      shortDescription: str(d.short_description, 300), description: d.description || null,
      highlights: arr(d.highlights).map((h) => str(obj(h).text, 120)).filter(Boolean).slice(0, 12),
      coverImageId: num(d.cover_image), galleryIds: arr(d.gallery).map(Number).filter(Boolean).slice(0, 60),
      amenities,
      checkInTime: hhmm(pol.check_in_time, '14:00'), checkOutTime: hhmm(pol.check_out_time, '11:00'),
      childMaxAge: Number.isInteger(Number(pol.child_max_age)) && pol.child_max_age !== null ? Math.min(17, Math.max(0, Number(pol.child_max_age))) : 12,
      // Stay packages: only when the field is in the Hotel type (removed by an admin → kept as they were).
      ...(registry.getSchema(uid)?.attributes?.[STAY_PACKAGES_FIELD] ? { stayPackages: stayPackagesFromEntry(d[STAY_PACKAGES_FIELD]) } : {}),
      policies: {
        cancellation: str(pol.cancellation_policy, 2000), children: str(pol.children_policy, 1000), pets: str(pol.pets_policy, 500), idProof: str(pol.id_proof, 500), other: str(pol.other_rules, 2000),
        coupleFriendly: Boolean(pol.couple_friendly), smokingAllowed: Boolean(pol.smoking_allowed), localIdAllowed: Boolean(pol.local_id_allowed),
      },
    };
  }

  async function uniqueSlug(base, exceptId) {
    const root = String(base || 'hotel').slice(0, 170);
    for (let i = 0; i < 200; i += 1) {
      const s = i ? `${root}-${i + 1}` : root;
      const hit = await Hotel.findOne({ where: { slug: s }, paranoid: false });
      if (!hit || hit.id === exceptId) return s;
    }
    return `${root}-${Date.now()}`;
  }

  /** The engine row of a Hotel / Homestay & Villa entry. */
  const hotelFor = (uid, id) => Hotel.findOne({ where: { entryUid: uid, entryId: Number(id) }, paranoid: false });

  /** Mirror one Hotel (or Homestay & Villa) entry into the booking engine. */
  async function syncEntry(id, { user = null, uid = HOTEL_UID } = {}) {
    if (!isPropertyUid(uid) || !registry.has(uid)) return null;
    const model = registry.getModel(uid);
    const row = await model.findByPk(id, { paranoid: false });
    let hotel = await hotelFor(uid, id);
    if (!row) return hotel;
    const raw = await entryService.rawFromRow(registry.getSchema(uid), row, registry.get(uid).links);
    const values = await valuesFrom(raw, uid);
    values.slug = await uniqueSlug(raw.data.slug || values.name, hotel?.id);
    const published = row.status === 'published';
    values.status = !published ? 'draft' : hotel?.status === 'closed' ? 'closed' : 'published';
    values.featured = Boolean(row.isFeatured);
    if (hotel) await hotel.update(values);
    else hotel = await Hotel.create({ ...values, entryUid: uid, entryId: Number(id), createdById: user?.id || row.createdById || null });
    // Trash state follows the entry.
    if (row.deletedAt && !hotel.deletedAt) await hotel.destroy();
    if (!row.deletedAt && hotel.deletedAt) await hotel.restore();
    return hotel;
  }

  /** Hotels made before this version (no entry yet) → create their Hotel entries once. */
  async function migrateLegacyHotels() {
    const legacy = await Hotel.findAll({ where: { entryId: null }, paranoid: false });
    if (!legacy.length || !registry.has(HOTEL_UID)) return 0;
    const cats = new Map((await HotelCategory.findAll()).map((c) => [c.id, c]));
    const label = Object.fromEntries(Object.entries(HOTEL_AMENITIES));
    let n = 0;
    busy = true;
    try {
      for (const h of legacy) {
        const pick = (kind, list) => (h.categoryIds || []).map((id) => cats.get(id)).find((c) => c?.kind === kind && list.includes(c.name))?.name || null;
        const hasOld = Boolean(registry.getSchema(HOTEL_UID)?.attributes?.hotel_class);
        const input = {
          name: h.name, slug: h.slug, star_rating: h.starRating,
          ...(hasOld ? { hotel_class: pick('class', HOTEL_CLASSES), property_type: pick('type', PROPERTY_TYPES), themes: (h.categoryIds || []).map((id) => cats.get(id)).filter((c) => c?.kind === 'theme' && THEMES.includes(c.name)).map((c) => c.name) } : {}),
          ...(!hasOld && (h.categoryIds || []).some((id) => cats.get(id)?.entryId) ? { categories: (h.categoryIds || []).map((id) => cats.get(id)?.entryId).filter(Boolean) } : {}),
          ...(registry.getSchema(HOTEL_UID)?.attributes?.hotel_location && h.locationId ? await (async () => { const l = await HotelLocation.findByPk(h.locationId); return l?.entryId ? { hotel_location: l.entryId } : {}; })() : {}),
          ...(registry.getSchema(HOTEL_UID)?.attributes?.categories && hasOld && (h.categoryIds || []).some((id) => cats.get(id)?.entryId) ? { categories: (h.categoryIds || []).map((id) => cats.get(id)?.entryId).filter(Boolean) } : {}),
          short_description: h.shortDescription, description: h.description, cover_image: h.coverImageId, gallery: h.galleryIds || [],
          location: compact({ address: h.address, city: h.city, state: h.state, postcode: h.postcode, country: h.country, latitude: h.latitude == null ? null : Number(h.latitude), longitude: h.longitude == null ? null : Number(h.longitude) }),
          contact: compact({ phone: h.phone, email: h.email, gstin: h.gstin }),
          policies: compact({ check_in_time: h.checkInTime, check_out_time: h.checkOutTime, child_max_age: h.childMaxAge, cancellation_policy: h.policies?.cancellation || null, children_policy: h.policies?.children || null, pets_policy: h.policies?.pets || null, id_proof: h.policies?.idProof || null, other_rules: h.policies?.other || null, couple_friendly: Boolean(h.policies?.coupleFriendly), local_id_allowed: Boolean(h.policies?.localIdAllowed), smoking_allowed: Boolean(h.policies?.smokingAllowed) }),
          amenities: compact({ hotel_amenities: (h.amenities || []).filter((k) => label[k]).map((k) => label[k]), other_amenities: (h.amenities || []).filter((k) => !label[k]).join(', ') || null }),
          highlights: (h.highlights || []).map((text) => ({ text })),
        };
        try {
          const e = await entryService.create(HOTEL_UID, input, { publish: h.status !== 'draft', meta: { source: 'hotel-migration' } });
          await h.update({ entryId: e.id });
          n += 1;
        } catch (err) {
          console.error(`[hotel] could not move “${h.name}” to the Hotel content type:`, err.details ? JSON.stringify(err.details) : err.message);
        }
      }
    } finally { busy = false; }
    for (const h of legacy) if (h.entryId) await syncEntry(h.entryId);
    return n;
  }

  function register() {
    const on = (event, fn) => hooks.register(event, async (p) => {
      if (!ctx.enabled() || busy || !isPropertyUid(p?.uid)) return;
      await fn(p);
    }, { plugin: 'hotel' });
    for (const ev of ['entry.afterCreate', 'entry.afterUpdate', 'entry.afterPublish', 'entry.afterUnpublish', 'entry.afterUnschedule', 'entry.afterRestore', 'entry.afterFeature', 'entry.afterTrash']) {
      on(ev, async (p) => {
        const h = await syncEntry(p.id, { user: p.user, uid: p.uid });
        // Rooms field changed → room types & rate plans follow (ids are written back into the entry).
        if (h && (ev === 'entry.afterCreate' || ev === 'entry.afterUpdate') && rooms.enabled(p.uid)) {
          const next = p.after?.data?.rooms;
          if (Array.isArray(next) && (ev === 'entry.afterCreate' ? next.length : JSON.stringify(next) !== JSON.stringify(p.before?.data?.rooms ?? null))) await rooms.apply(h, next, p.user);
        }
        if (h) await svc.audit({ action: `hotel.${ev.replace('entry.after', '').toLowerCase()}`, user: p.user, entityType: 'hotel', entityId: h.id, entityLabel: h.name, meta: { entryId: p.id, contentType: p.uid, status: h.status } });
      });
    }
    // Hotels with upcoming bookings cannot be moved to the Trash.
    on('entry.beforeTrash', async (p) => {
      const h = await Hotel.findOne({ where: { entryUid: p.uid, entryId: Number(p.id) } });
      if (!h) return;
      const upcoming = await HotelBooking.count({ where: { hotelId: h.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } });
      if (upcoming) throw new HttpError(409, `${h.name} has ${upcoming} upcoming booking(s). Cancel or move them first, or close the hotel for booking in its Rooms box.`);
    });
    // "Rooms & rates" panel in the Hotel editor.
    /** Hotel edit page → tab "Rooms & rates" (room types + rate plans edited in place). */
    const roomsPanel = async ({ hotel, user }) => {
      const can = async (a, s) => ctx.permissionService.can(user, a, s);
      const pr = { create: await can('create', 'hotel-properties'), read: true, update: await can('update', 'hotel-properties'), delete: await can('delete', 'hotel-properties') };
      const base = {
        id: 'rooms', placement: 'tab', tab: 'Rooms & rates', partial: 'plugins/hotel/editor-panel', scripts: ['/js/hotel-admin.js'],
        data: { ...catalog, hpHotel: null, hpRooms: [], hpPlans: [], hpUpcoming: 0, hpMoney: svc.wc()?.access ? svc.wc().access.viewMoney(svc.money) : svc.money, toMinor, hpOpen: null, hpImages: new Map(), hpPerms: { properties: pr }, hpCan: { rooms: pr.create, edit: pr.update } },
      };
      if (!hotel) return base;
      svc.loadRoomOptions();
      const rooms = await models.RoomType.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const upcoming = await HotelBooking.count({ where: { hotelId: hotel.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } });
      const images = await svc.imageMap(rooms.flatMap((r) => r.imageIds || []));
      base.badge = rooms.length;
      Object.assign(base.data, {
        ...catalog, hpHotel: hotel, hpRooms: rooms, hpPlans: plans, hpUpcoming: upcoming, hpImages: images,
        hpCan: { rooms: pr.create, edit: pr.update, calendar: await can('read', 'hotel-availability'), bookings: await can('read', 'hotel-bookings'), book: await can('create', 'hotel-bookings') },
      });
      return base;
    };
    /** Rooms field in use → a summary box (status, open / close for booking, links) instead of the old tab. */
    const summaryPanel = async ({ hotel, user, hidden = null }) => {
      const can = async (a, s) => ctx.permissionService.can(user, a, s);
      const rts = hotel ? await models.RoomType.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const plans = rts.length ? await models.RatePlan.findAll({ where: { roomTypeId: rts.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const upcoming = hotel ? await HotelBooking.count({ where: { hotelId: hotel.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } }) : 0;
      return {
        id: 'hotel-rooms-summary', placement: 'main', partial: 'plugins/hotel/editor-summary',
        data: {
          hsHotel: hotel, hsRooms: rts, hsPlans: plans, hsPrices: hotel ? (await svc.tablePrices([hotel])).plans : new Map(), hsUpcoming: upcoming, hsHidden: hidden, toMinor, ROOM_CATEGORIES,
          hsStayField: Boolean(registry.getSchema(hotel?.entryUid || HOTEL_UID)?.attributes?.[STAY_PACKAGES_FIELD]),
          hsMoney: svc.wc()?.access ? svc.wc().access.viewMoney(svc.money) : svc.money,
          hsCan: { edit: await can('update', 'hotel-properties'), calendar: await can('read', 'hotel-availability'), bookings: await can('read', 'hotel-bookings'), book: await can('create', 'hotel-bookings') },
        },
      };
    };
    hooks.register('entry.editorPanels', async ({ uid, id, user }) => {
      if (!ctx.enabled() || !isPropertyUid(uid) || !id) return null;
      if (!(await ctx.permissionService.can(user, 'read', 'hotel-properties'))) return null;
      let hotel = await hotelFor(uid, id);
      const acc = svc.wc()?.access;
      if (hotel && acc && !acc.hotelAllowed(await acc.scopeFor(user), hotel.id)) return null; // not one of this user's hotels
      if (acc) await acc.markVisibility(user);
      if (!hotel) hotel = await syncEntry(id, { user, uid });
      if (!hotel) return null;
      if (rooms.enabled(uid)) { const why = await rooms.restriction(user, hotel); return summaryPanel({ hotel, user, hidden: why === 'money' ? 'Prices are hidden for you, so rooms and rates are shown here read-only.' : why }); }
      return roomsPanel({ hotel, user });
    }, { plugin: 'hotel' });
    // New hotel (not saved yet): the tab explains that rooms come after the first save.
    hooks.register('entry.newEditorPanels', async ({ uid, user }) => {
      if (!ctx.enabled() || !isPropertyUid(uid)) return null;
      if (!(await ctx.permissionService.can(user, 'read', 'hotel-properties'))) return null;
      if (rooms.enabled(uid)) return null; // rooms are added in the Rooms field
      return roomsPanel({ hotel: null, user });
    }, { plugin: 'hotel' });
    rooms.register();
  }

  return { ensureContentType, ensureHomestayType, hotelFor, syncEntry, migrateLegacyHotels, register, valuesFrom, rooms };
}
