/**
 * Hotel ⇄ Content-Type Builder
 * ────────────────────────────
 * Hotel details live in the "Hotel" collection type (API id hotel-property), so roles with
 * Content Manager permissions edit them, and anyone allowed in the Content-Type Builder can add,
 * change or remove fields. Fields are grouped in components (hotel.location, hotel.contact,
 * hotel.policies, hotel.amenities, hotel.highlight, hotel.nearby-place).
 *
 * The booking engine keeps its own copy (tq_hotels) for fast search: every save, publish,
 * unpublish, trash and restore of a Hotel entry is mirrored here. Rooms, rates, availability
 * and bookings stay in the Hotel plugin and appear as a "Rooms & rates" panel in the editor.
 */
import { Op } from 'sequelize';
import { HttpError } from '../../services/errors.js';
import { HOTEL_AMENITIES } from './catalog.js';

export const HOTEL_UID = 'hotel-property';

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
    description: 'Hotels for the Hotel booking plugin. Publish a hotel to make it bookable; rooms, rates and availability are in the “Rooms & rates” panel.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 160 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'star_rating', type: 'integer', min: 1, max: 5, description: '1 to 5 stars. Leave empty if unrated.' },
      { name: 'hotel_class', type: 'enumeration', enum: HOTEL_CLASSES, description: 'Budget, Deluxe, Super Deluxe, Luxury…' },
      { name: 'property_type', type: 'enumeration', enum: PROPERTY_TYPES },
      { name: 'themes', type: 'enumeration', multiple: true, enum: THEMES },
      ...(registry.has('destination') ? [{ name: 'destination', type: 'relation', relation: 'manyToOne', target: 'destination', description: 'Where the hotel is (any level: country, zone, state or place). Guests searching a parent place find it too.' }] : []),
      { name: 'short_description', type: 'text', maxLength: 300 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'cover_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'gallery', type: 'media', multiple: true, allowedTypes: ['images', 'videos'] },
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

  /** Create the components and the Hotel content type once (they are then normal builder items). */
  async function ensureContentType() {
    const { default: contentTypeService } = await import('../../services/contentTypeService.js');
    for (const c of HOTEL_COMPONENTS) {
      if (!registry.getComponent(`${c.category}.${c.name}`)) await contentTypeService.createComponent(c);
    }
    if (registry.has(HOTEL_UID)) return false;
    const schema = await contentTypeService.create(hotelContentType(registry));
    try {
      const { grantDefaultContentPermissions } = await import('../../seeders/permissions.js');
      await grantDefaultContentPermissions(registry.getSchema(schema.uid), { includeAuthenticated: true });
    } catch (err) { console.error('[hotel] content permissions failed:', err.message); }
    console.log('[hotel] content type “Hotel” (hotel-property) created');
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

  /** Destination (nested content type) → matching chain in the hotel location tree. */
  async function locationFromDestination(destId) {
    if (!destId || !registry.has('destination')) return null;
    const model = registry.getModel('destination');
    const chain = [];
    let id = destId;
    for (let i = 0; id && i < 20; i += 1) {
      const row = await model.findByPk(id, { paranoid: false });
      if (!row) break;
      chain.unshift(row.get({ plain: true }));
      id = row.parent_id;
    }
    const KIND = { Country: 'country', Zone: 'region', State: 'state', Place: 'city' };
    let parentId = null;
    let last = null;
    for (const d of chain) {
      const slug = String(d.slug || d.name || `destination-${d.id}`).slice(0, 110);
      let loc = await HotelLocation.findOne({ where: { slug } });
      if (!loc) loc = await HotelLocation.create({ name: String(d.name).slice(0, 100), slug, parentId, kind: KIND[d.level] || 'city', level: chain.indexOf(d), fullPath: chain.slice(0, chain.indexOf(d) + 1).map((x) => x.name).join(' › ') });
      else if (loc.name !== d.name || loc.parentId !== parentId) await loc.update({ name: String(d.name).slice(0, 100), parentId, fullPath: chain.slice(0, chain.indexOf(d) + 1).map((x) => x.name).join(' › '), level: chain.indexOf(d) });
      parentId = loc.id;
      last = loc;
    }
    return last?.id || null;
  }

  /** Map the entry's fields to the booking engine's hotel row. */
  async function valuesFrom(raw) {
    const d = raw.data || {};
    const loc = obj(d.location);
    const con = obj(d.contact);
    const pol = obj(d.policies);
    const am = obj(d.amenities);
    const amenities = arr(am.hotel_amenities).map((l) => AMENITY_KEY[String(l).toLowerCase()] || String(l))
      .concat(String(am.other_amenities || '').split(',').map((s) => s.trim()).filter(Boolean)).slice(0, 80);
    const categoryIds = [await categoryId(d.hotel_class, 'class'), await categoryId(d.property_type, 'type'), ...(await Promise.all(arr(d.themes).map((t) => categoryId(t, 'theme'))))].filter(Boolean);
    const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const star = num(d.star_rating);
    return {
      name: str(d.name, 160) || `Hotel #${raw.id}`,
      starRating: star && star >= 1 && star <= 5 ? Math.round(star) : null,
      categoryIds: [...new Set(categoryIds)],
      locationId: await locationFromDestination(d.destination),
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

  /** Mirror one Hotel entry into the booking engine. */
  async function syncEntry(id, { user = null } = {}) {
    if (!registry.has(HOTEL_UID)) return null;
    const model = registry.getModel(HOTEL_UID);
    const row = await model.findByPk(id, { paranoid: false });
    let hotel = await Hotel.findOne({ where: { entryId: Number(id) }, paranoid: false });
    if (!row) return hotel;
    const raw = await entryService.rawFromRow(registry.getSchema(HOTEL_UID), row, registry.get(HOTEL_UID).links);
    const values = await valuesFrom(raw);
    values.slug = await uniqueSlug(raw.data.slug || values.name, hotel?.id);
    const published = row.status === 'published';
    values.status = !published ? 'draft' : hotel?.status === 'closed' ? 'closed' : 'published';
    values.featured = Boolean(row.isFeatured);
    if (hotel) await hotel.update(values);
    else hotel = await Hotel.create({ ...values, entryId: Number(id), createdById: user?.id || row.createdById || null });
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
        const input = {
          name: h.name, slug: h.slug, star_rating: h.starRating, hotel_class: pick('class', HOTEL_CLASSES), property_type: pick('type', PROPERTY_TYPES),
          themes: (h.categoryIds || []).map((id) => cats.get(id)).filter((c) => c?.kind === 'theme' && THEMES.includes(c.name)).map((c) => c.name),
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
      if (!ctx.enabled() || busy || p?.uid !== HOTEL_UID) return;
      await fn(p);
    }, { plugin: 'hotel' });
    for (const ev of ['entry.afterCreate', 'entry.afterUpdate', 'entry.afterPublish', 'entry.afterUnpublish', 'entry.afterUnschedule', 'entry.afterRestore', 'entry.afterFeature', 'entry.afterTrash']) {
      on(ev, async (p) => {
        const h = await syncEntry(p.id, { user: p.user });
        if (h) await svc.audit({ action: `hotel.${ev.replace('entry.after', '').toLowerCase()}`, user: p.user, entityType: 'hotel', entityId: h.id, entityLabel: h.name, meta: { entryId: p.id, status: h.status } });
      });
    }
    // Hotels with upcoming bookings cannot be moved to the Trash.
    on('entry.beforeTrash', async (p) => {
      const h = await Hotel.findOne({ where: { entryId: Number(p.id) } });
      if (!h) return;
      const upcoming = await HotelBooking.count({ where: { hotelId: h.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } });
      if (upcoming) throw new HttpError(409, `${h.name} has ${upcoming} upcoming booking(s). Cancel or move them first, or close the hotel for booking in its “Rooms & rates” panel.`);
    });
    // "Rooms & rates" panel in the Hotel editor.
    hooks.register('entry.editorPanels', async ({ uid, id, user }) => {
      if (!ctx.enabled() || uid !== HOTEL_UID || !id) return null;
      if (!(await ctx.permissionService.can(user, 'read', 'hotel-properties'))) return null;
      let hotel = await Hotel.findOne({ where: { entryId: Number(id) }, paranoid: false });
      if (!hotel) hotel = await syncEntry(id, { user });
      if (!hotel) return null;
      const rooms = await models.RoomType.findAll({ where: { hotelId: hotel.id }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
      const plans = rooms.length ? await models.RatePlan.findAll({ where: { roomTypeId: rooms.map((r) => r.id) }, order: [['sortOrder', 'ASC'], ['id', 'ASC']] }) : [];
      const can = async (a, s) => ctx.permissionService.can(user, a, s);
      const upcoming = await HotelBooking.count({ where: { hotelId: hotel.id, status: { [Op.in]: ['pending', 'confirmed', 'checked_in'] }, checkOut: { [Op.gte]: svc.today() } } });
      return {
        id: 'hotel-rooms', placement: 'main', partial: 'plugins/hotel/editor-panel',
        data: {
          hpHotel: hotel, hpRooms: rooms, hpPlans: plans, hpUpcoming: upcoming, hpMoney: svc.money,
          hpCan: { rooms: await can('create', 'hotel-properties'), edit: await can('update', 'hotel-properties'), calendar: await can('read', 'hotel-availability'), bookings: await can('read', 'hotel-bookings'), book: await can('create', 'hotel-bookings') },
        },
      };
    }, { plugin: 'hotel' });
  }

  return { ensureContentType, syncEntry, migrateLegacyHotels, register, valuesFrom };
}
