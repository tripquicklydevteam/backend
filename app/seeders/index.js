/**
 * Database seeder — idempotent (safe to run repeatedly).
 *   npm run seed          seed missing defaults
 *   npm run seed:fresh    DROP every prefixed table, then seed from scratch
 *
 * Seeds the SYSTEM only: roles, permissions, Super Admin, theme, settings, API v1, the built-in components and
 * content types, and password-policy role overrides. No sample content — dummy data for every section comes
 * from app/seeders/demo (npm run demo:import, or Settings → Demo data).
 */
import packagePricingService from '../services/packagePricingService.js';
import { pathToFileURL } from 'node:url';
import config from '../config/index.js';
import sequelize from '../config/database.js';
import { Role, User, ApiVersion } from '../models/index.js';
import registry from '../models/registry.js';
import contentTypeService from '../services/contentTypeService.js';
import passwordService from '../services/passwordService.js';
import themeService from '../services/themeService.js';
import settingsService, { SETTING_DEFAULTS } from '../services/settingsService.js';
import requestContext from '../services/requestContext.js';
import hooks from '../services/hooks.js';
import { grantDefaultContentPermissions, grantSystemPermissions } from './permissions.js';

const ROLES = [
  { code: 'super-admin', name: 'Super Admin', description: 'Full, unrestricted access to everything.', adminAccess: true, level: 100 },
  { code: 'admin', name: 'Admin', description: 'Manages content, schema, users, API and settings.', adminAccess: true, level: 80 },
  { code: 'editor', name: 'Editor', description: 'Creates, edits and publishes all content.', adminAccess: true, level: 50 },
  { code: 'author', name: 'Author', description: 'Creates content and edits own entries; cannot publish.', adminAccess: true, level: 30 },
  { code: 'authenticated', name: 'Authenticated Public', description: 'Front-end users authenticated via the public API.', adminAccess: false, level: 10 },
];

const COMPONENTS = [
  {
    category: 'shared', name: 'seo', displayName: 'SEO Meta', icon: '🔎',
    attributes: [
      { name: 'meta_title', type: 'string', maxLength: 70, required: true },
      { name: 'meta_description', type: 'text', maxLength: 170 },
      { name: 'keywords', type: 'string' },
      { name: 'canonical_url', type: 'string' },
      { name: 'og_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'no_index', type: 'boolean', default: false },
    ],
  },
  {
    category: 'shared', name: 'faq-item', displayName: 'FAQ Item', icon: '❓',
    attributes: [
      { name: 'question', type: 'string', required: true },
      { name: 'answer', type: 'richtext' },
    ],
  },
  {
    category: 'travel', name: 'itinerary-day', displayName: 'Itinerary Day', icon: '🗺',
    attributes: [
      { name: 'day', type: 'integer', min: 1, required: true },
      { name: 'title', type: 'string', required: true },
      { name: 'description', type: 'richtext' },
      { name: 'meals', type: 'enumeration', enum: ['None', 'Breakfast', 'Half board', 'Full board', 'All inclusive'] },
      { name: 'photos', type: 'media', multiple: true, allowedTypes: ['images'] },
    ],
  },
  {
    category: 'travel', name: 'pricing-tier', displayName: 'Pricing Tier', icon: '💳',
    attributes: [
      { name: 'name', type: 'string', required: true },
      { name: 'price', type: 'decimal', min: 0, required: true },
      { name: 'currency', type: 'enumeration', enum: ['INR', 'USD', 'EUR', 'GBP', 'AED'], default: 'INR' },
      { name: 'includes', type: 'text' },
    ],
  },
  {
    category: 'travel', name: 'inclusions', displayName: 'Inclusions', icon: 'i:list',
    description: 'Enumeration with multiple selection (checkboxes).',
    attributes: [
      {
        name: 'items', type: 'enumeration', multiple: true, required: true, min: 1,
        enum: ['Flights', 'Hotel stay', 'Breakfast', 'All meals', 'Airport transfers', 'Sightseeing', 'Tour guide', 'Travel insurance', 'Visa assistance', 'Entry tickets'],
        description: 'Tick everything included in the package.',
      },
      { name: 'notes', type: 'text', maxLength: 500 },
    ],
  },
  // Exclusions, Sightseeing and Activity: built like Inclusions (checkboxes + notes).
  {
    category: 'travel', name: 'exclusions', displayName: 'Exclusions', icon: 'i:list',
    description: 'Enumeration with multiple selection (checkboxes).',
    attributes: [
      {
        name: 'items', type: 'enumeration', multiple: true, required: true, min: 1,
        enum: ['Flights', 'Train / bus tickets', 'Lunch and dinner', 'Personal expenses', 'Travel insurance', 'Visa fees', 'Entry tickets', 'Camera fees', 'Tips and porterage', 'Optional activities'],
        description: 'Tick everything not included in the package.',
      },
      { name: 'notes', type: 'text', maxLength: 500 },
    ],
  },
  {
    category: 'travel', name: 'sightseeing', displayName: 'Sightseeing', icon: 'i:list',
    description: 'Enumeration with multiple selection (checkboxes).',
    attributes: [
      {
        name: 'items', type: 'enumeration', multiple: true, required: true, min: 1,
        enum: ['City tour', 'Monuments & heritage sites', 'Temples & religious sites', 'Museums', 'Viewpoints', 'Lakes & waterfalls', 'Beaches', 'Wildlife & national parks', 'Gardens & parks', 'Local markets', 'Boat ride / cruise', 'Cable car / ropeway'],
        description: 'Tick the sightseeing the package covers.',
      },
      { name: 'notes', type: 'text', maxLength: 500 },
    ],
  },
  {
    category: 'travel', name: 'activity', displayName: 'Activity', icon: 'i:list',
    description: 'Enumeration with multiple selection (checkboxes).',
    attributes: [
      {
        name: 'items', type: 'enumeration', multiple: true, required: true, min: 1,
        enum: ['Trekking', 'Camping', 'River rafting', 'Paragliding', 'Skiing', 'Scuba diving', 'Snorkelling', 'Water sports', 'Jeep safari', 'Camel safari', 'Houseboat stay', 'Cultural show', 'Cooking class', 'Shopping'],
        description: 'Tick the activities the package includes.',
      },
      { name: 'notes', type: 'text', maxLength: 500 },
    ],
  },
  {
    category: 'pricing', name: 'date-range-price', displayName: 'Date Range Price', icon: 'i:calendar',
    description: 'One date-range field + a price.',
    attributes: [
      { name: 'period', type: 'daterange', required: true, description: 'Start and end date of this price.' },
      { name: 'price', type: 'decimal', required: true, min: 0 },
    ],
  },
  {
    category: 'pricing', name: 'season-price', displayName: 'Season Price', icon: 'i:percent',
    description: 'Start date + end date + price.',
    attributes: [
      { name: 'start_date', type: 'date', required: true },
      { name: 'end_date', type: 'date', required: true, afterField: 'start_date' },
      { name: 'price', type: 'decimal', required: true, min: 0 },
    ],
  },
  {
    category: 'travel', name: 'dynamic-pricing', displayName: 'Dynamic Pricing', icon: 'i:percent',
    description: 'Group Package departures: package date with its booking window (start/end, before the package date).',
    attributes: [
      { name: 'package_booking_date', type: 'date', required: true, description: 'Date of the package / trip.' },
      { name: 'start_date', type: 'date', required: true, beforeField: 'package_booking_date', afterPrevious: 'end_date', description: 'Booking window starts — before the package booking date and, in a repeatable list, after the previous row\'s end date.' },
      { name: 'end_date', type: 'date', required: true, afterField: 'start_date', beforeField: 'package_booking_date', description: 'Booking window ends — on or after the start date and before the package booking date.' },
    ],
  },
  {
    category: 'travel', name: 'dynamic-pricing-pp', displayName: 'Dynamic Pricing PP', icon: 'i:percent',
    description: 'Personal Package departures — same rules as Dynamic Pricing: package date with its booking window (start/end, before the package date).',
    attributes: [
      { name: 'package_booking_date', type: 'date', required: true, description: 'Date of the package / trip.' },
      { name: 'start_date', type: 'date', required: true, beforeField: 'package_booking_date', afterPrevious: 'end_date', description: 'Booking window starts — before the package booking date and, in a repeatable list, after the previous row\'s end date.' },
      { name: 'end_date', type: 'date', required: true, afterField: 'start_date', beforeField: 'package_booking_date', description: 'Booking window ends — on or after the start date and before the package booking date.' },
    ],
  },
];

const CONTENT_TYPES = [
  {
    kind: 'collectionType', displayName: 'Page', singularName: 'page', pluralName: 'pages', icon: '📄', isSystem: true, draftAndPublish: true,
    description: 'Static website pages.',
    attributes: [
      { name: 'title', type: 'string', required: true, maxLength: 200 },
      { name: 'slug', type: 'uid', targetField: 'title', required: true },
      { name: 'content', type: 'richtext', format: 'html' },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'collectionType', displayName: 'Blog', singularName: 'blog', pluralName: 'blogs', icon: '✍️', isSystem: true, draftAndPublish: true,
    description: 'Travel stories, guides and news.',
    attributes: [
      { name: 'title', type: 'string', required: true, maxLength: 200 },
      { name: 'slug', type: 'uid', targetField: 'title', required: true },
      { name: 'excerpt', type: 'text', maxLength: 400 },
      { name: 'body', type: 'richtext', format: 'html' },
      { name: 'featured_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'author', type: 'relation', relation: 'manyToOne', target: 'admin::user' },
      { name: 'tags', type: 'json' },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'collectionType', displayName: 'Destination', singularName: 'destination', pluralName: 'destinations', icon: 'i:map-pin', isSystem: true, draftAndPublish: true,
    description: 'Nested destinations: Country › Zone › State › Place / Location. India and everything under it is National; all other countries are International.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 150 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'level', type: 'enumeration', enum: ['Country', 'Zone', 'State', 'Place'], default: 'Country', required: true, description: 'Country › Zone › State › Place / Location.' },
      { name: 'parent', type: 'relation', relation: 'manyToOne', target: 'destination', description: 'The destination one level up (a Zone’s Country, a State’s Zone, a Place’s State). Leave empty for a Country.' },
      { name: 'code', type: 'string', maxLength: 10, description: 'Countries only: ISO code, e.g. IN, TH, AE. India (IN) is National.' },
      { name: 'region', type: 'enumeration', enum: ['National', 'International'], readOnly: true, description: 'Set automatically: National for India, International for every other country.' },
      { name: 'full_path', type: 'string', maxLength: 1000, readOnly: true, description: 'Set automatically, e.g. India › North India › Himachal Pradesh › Manali.' },
      { name: 'short_description', type: 'text', maxLength: 500 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'gallery', type: 'media', multiple: true, allowedTypes: ['images', 'videos'] },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'collectionType', displayName: 'Package Category', singularName: 'package-category', pluralName: 'package-categories', icon: 'i:layers', isSystem: true, draftAndPublish: true,
    description: 'Nested package categories with unlimited levels: Main Category › Subcategory › Sub-item category › … Used by Group Package and Personal Package.',
    attributes: [
      { name: 'name', type: 'string', required: true, maxLength: 150 },
      { name: 'slug', type: 'uid', targetField: 'name', required: true },
      { name: 'parent', type: 'relation', relation: 'manyToOne', target: 'package-category', description: 'The category one level up. Leave empty for a Main Category.' },
      { name: 'level', type: 'integer', readOnly: true, description: 'Set automatically: 1 = Main Category, 2 = Subcategory, 3 = Sub-item category, …' },
      { name: 'full_path', type: 'string', maxLength: 1000, readOnly: true, description: 'Set automatically, e.g. Adventure › Trekking › Himalayan Treks.' },
      { name: 'sort_order', type: 'integer', default: 0, description: 'Lower numbers are shown first among categories at the same level.' },
      { name: 'short_description', type: 'text', maxLength: 500 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'collectionType', displayName: 'Group Package', singularName: 'group-package', pluralName: 'group-packages', icon: 'i:users', isSystem: true, draftAndPublish: true,
    description: 'Group tour packages. Each package covers many destinations.',
    attributes: [
      { name: 'title', type: 'string', required: true, maxLength: 200 },
      { name: 'slug', type: 'uid', targetField: 'title', required: true },
      { name: 'destinations', type: 'relation', relation: 'manyToMany', target: 'destination', description: 'All places this package visits (any level: country, zone, state or place).' },
      { name: 'categories', type: 'relation', relation: 'manyToMany', target: 'package-category', description: 'Package categories (any level: main category, subcategory, sub-item category…).' },
      { name: 'duration_days', type: 'integer', min: 1 },
      { name: 'duration_nights', type: 'integer', min: 0 },
      { name: 'hotel_category_rating', type: 'enumeration', enum: ['1 Star', '2 Star', '3 Star', '4 Star', '5 Star'], description: 'Star rating of the hotels in this package.' },
      { name: 'train_ticket_included', type: 'boolean', default: false, description: 'Train tickets are included in the package price.' },
      { name: 'flight_ticket_included', type: 'boolean', default: false, description: 'Flight tickets are included in the package price.' },
      { name: 'excerpt', type: 'text', maxLength: 400 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'featured_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'gallery', type: 'media', multiple: true, allowedTypes: ['images', 'videos'] },
      { name: 'inclusions', type: 'component', component: 'travel.inclusions', repeatable: false },
      { name: 'itinerary', type: 'component', component: 'travel.itinerary-day', repeatable: true },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'collectionType', displayName: 'Personal Package', singularName: 'personal-package', pluralName: 'personal-packages', icon: 'i:user', isSystem: true, draftAndPublish: true,
    description: 'Private / customised trips, priced per date with Dynamic Pricing PP. Each package covers many destinations.',
    attributes: [
      { name: 'title', type: 'string', required: true, maxLength: 200 },
      { name: 'slug', type: 'uid', targetField: 'title', required: true },
      { name: 'destinations', type: 'relation', relation: 'manyToMany', target: 'destination', description: 'All places this package visits (any level: country, zone, state or place).' },
      { name: 'categories', type: 'relation', relation: 'manyToMany', target: 'package-category', description: 'Package categories (any level: main category, subcategory, sub-item category…).' },
      { name: 'duration_days', type: 'integer', min: 1 },
      { name: 'duration_nights', type: 'integer', min: 0 },
      { name: 'trip_type', type: 'enumeration', enum: ['Family', 'Honeymoon', 'Friends', 'Solo', 'Corporate'] },
      { name: 'hotel_category', type: 'enumeration', enum: ['Budget', 'Standard', 'Deluxe', 'Luxury'] },
      { name: 'hotel_category_rating', type: 'enumeration', enum: ['1 Star', '2 Star', '3 Star', '4 Star', '5 Star'], description: 'Star rating of the hotels in this package.' },
      { name: 'train_ticket_included', type: 'boolean', default: false, description: 'Train tickets are included in the package price.' },
      { name: 'flight_ticket_included', type: 'boolean', default: false, description: 'Flight tickets are included in the package price.' },
      { name: 'excerpt', type: 'text', maxLength: 400 },
      { name: 'description', type: 'richtext', format: 'html' },
      { name: 'featured_image', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'gallery', type: 'media', multiple: true, allowedTypes: ['images', 'videos'] },
      { name: 'inclusions', type: 'component', component: 'travel.inclusions', repeatable: false },
      { name: 'itinerary', type: 'component', component: 'travel.itinerary-day', repeatable: true },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
  {
    kind: 'singleType', displayName: 'Site Settings', singularName: 'site-setting', pluralName: 'site-settings', icon: '⚙️', isSystem: true, draftAndPublish: false,
    description: 'Global website identity: name, logo, favicon, contact and default SEO.',
    attributes: [
      { name: 'site_name', type: 'string', maxLength: 150 },
      { name: 'tagline', type: 'string', maxLength: 200 },
      { name: 'favicon', type: 'media', multiple: false, allowedTypes: ['images'], description: 'Square image (PNG, SVG or ICO, 512×512 recommended). Also replaces the admin brand mark.' },
      { name: 'logo', type: 'media', multiple: false, allowedTypes: ['images'] },
      { name: 'contact_email', type: 'email' },
      { name: 'contact_phone', type: 'string', maxLength: 40 },
      { name: 'address', type: 'text', maxLength: 500 },
      { name: 'seo', type: 'component', component: 'shared.seo', repeatable: false },
    ],
  },
];

const log = (...a) => console.log('[seed]', ...a);

/**
 * Idempotently create the built-in components and system content types.
 * Runs on every start, so new built-ins (e.g. Site Settings) appear on
 * existing installs without re-seeding.
 */
export async function ensureSystemContent() {
  return requestContext.run({ source: 'seed' }, async () => {
    for (const c of COMPONENTS) {
      if (!registry.getComponent(`${c.category}.${c.name}`)) {
        await contentTypeService.createComponent(c);
        log(`component ${c.category}.${c.name}`);
      }
    }
    // Upgrade: Dynamic Pricing created before the "after previous row" rule existed.
    const dp = registry.getComponent('travel.dynamic-pricing');
    // Runs once (remembered in settings), so removing the rule in the builder later is respected.
    const UPGRADE_KEY = 'upgrade.dynamic_pricing_after_previous';
    if (dp && !(await settingsService.get(UPGRADE_KEY)) && dp.attributes?.start_date?.type === 'date' && dp.attributes.end_date && dp.attributes.start_date.afterPrevious === undefined) {
      const attributes = Object.entries(dp.attributes).map(([name, a]) => (name === 'start_date' ? { name, ...a, afterPrevious: 'end_date' } : { name, ...a }));
      await contentTypeService.updateComponent('travel.dynamic-pricing', { displayName: dp.displayName, description: dp.description, icon: dp.icon, attributes });
      log('component travel.dynamic-pricing: start date must be after the previous row\'s end date');
    }
    if (dp && !(await settingsService.get(UPGRADE_KEY))) await settingsService.set(UPGRADE_KEY, true);
    // Upgrade (once): Price / Old Price removed from the pricing components. Old row values are simply ignored.
    const NO_PRICE_KEY = 'upgrade.dynamic_pricing_no_price_fields';
    if (!(await settingsService.get(NO_PRICE_KEY))) {
      for (const uid of ['travel.dynamic-pricing', 'travel.dynamic-pricing-pp']) {
        const comp = registry.getComponent(uid);
        if (!comp || !(comp.attributes?.price || comp.attributes?.old_price)) continue;
        const attributes = Object.entries(comp.attributes).filter(([name]) => !['price', 'old_price'].includes(name)).map(([name, a]) => ({ name, ...a }));
        const def = COMPONENTS.find((c) => `${c.category}.${c.name}` === uid);
        await contentTypeService.updateComponent(uid, { displayName: comp.displayName, description: def?.description || comp.description, icon: comp.icon, attributes });
        log(`component ${uid}: removed Price / Old Price`);
      }
      await settingsService.set(NO_PRICE_KEY, true);
    }
    for (const ct of CONTENT_TYPES) {
      if (registry.has(ct.singularName)) continue;
      // Skip if a user already made a type with the same API ids.
      if (registry.all().some((s) => [s.singularName, s.pluralName].some((n) => [ct.singularName, ct.pluralName].includes(n)))) continue;
      const schema = await contentTypeService.create(ct);
      await grantDefaultContentPermissions(registry.getSchema(schema.uid), { includeAuthenticated: true });
      log(`content type ${schema.displayName} → table ${config.db.tablePrefix}${schema.collectionName}`);
    }
    // Upgrade (once): Group / Personal Packages created before Package Category get a "categories" field.
    const CAT_KEY = 'upgrade.packages_categories_field';
    if (registry.has('package-category') && !(await settingsService.get(CAT_KEY))) {
      for (const uid of ['group-package', 'personal-package']) {
        const t = registry.getSchema(uid);
        if (!t || Object.values(t.attributes).some((a) => a.type === 'relation' && a.target === 'package-category')) continue;
        if (t.attributes.categories) continue; // a user-made field with that name
        const list = Object.entries(t.attributes).map(([name, a]) => ({ name, ...a }));
        const at = list.findIndex((a) => a.name === 'destinations');
        list.splice(at >= 0 ? at + 1 : list.length, 0, { name: 'categories', type: 'relation', relation: 'manyToMany', target: 'package-category', description: 'Package categories (any level: main category, subcategory, sub-item category…).' });
        await contentTypeService.update(uid, { displayName: t.displayName, description: t.description, icon: t.icon, draftAndPublish: t.draftAndPublish, attributes: list });
        log(`content type ${t.displayName}: added Package Category relation (categories)`);
      }
      await settingsService.set(CAT_KEY, true);
    }
    // Same logic for both packages: dynamic-pricing-pp = dynamic-pricing; each type on its own component.
    await packagePricingService.sync();
  });
}

export async function runSeed() {
  return requestContext.run({ source: 'seed' }, async () => {
    // Roles
    for (const r of ROLES) {
      const [role, created] = await Role.findOrCreate({ where: { code: r.code }, defaults: { ...r, isSystem: true } });
      if (created) log(`role ${role.name}`);
      else if (role.level === null || role.level === undefined) await role.update({ level: r.level }); // roles from before levels
    }
    await grantSystemPermissions();

    // Settings & theme
    for (const [k, v] of Object.entries(SETTING_DEFAULTS)) {
      const current = await settingsService.getAll();
      if (!(k in current)) await settingsService.set(k, v);
    }
    await themeService.get();

    // Super Admin
    const superRole = await Role.findOne({ where: { code: 'super-admin' } });
    let admin = await User.findOne({ where: { email: config.seed.adminEmail } });
    if (!admin) {
      admin = await User.create({
        email: config.seed.adminEmail,
        firstname: config.seed.adminFirstname,
        lastname: config.seed.adminLastname,
        roleId: superRole.id,
        passwordHash: await passwordService.hash(config.seed.adminPassword),
        passwordChangedAt: new Date(),
      });
      await hooks.run('password.changed', { user: admin, hash: admin.passwordHash });
      log(`super admin ${admin.email}`);
    }

    // API v1
    if (!(await ApiVersion.count())) {
      await ApiVersion.create({ name: 'v1', label: 'Version 1', description: 'Initial public API.', status: 'active', isDefault: true, contentTypes: null });
      log('api version v1 (default)');
    }

    // Components + system content types (Page, Blog, Site Settings)
    await ensureSystemContent();

    // Password-policy override for Super Admins (stricter + 90-day expiry)
    const PasswordPolicy = sequelize.models.PasswordPolicy;
    if (PasswordPolicy && !(await PasswordPolicy.findOne({ where: { roleId: superRole.id } }))) {
      await PasswordPolicy.create({
        roleId: superRole.id, enabled: true, minLength: 12, requireUppercase: true, requireLowercase: true, requireNumber: true,
        requireSymbol: true, expiryDays: 90, maxFailedAttempts: 5, lockoutMinutes: 30, historyCount: 10,
      });
      log('password policy override for Super Admin');
    }

    return { admin };
  });
}

// CLI entry: node seeders/index.js [--fresh]
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { boot } = await import('../services/kernel.js');
  const fresh = process.argv.includes('--fresh');
  try {
    await boot({ fresh });
    await runSeed();
    log(`done. Sign in at ${config.appUrl}/admin with ${config.seed.adminEmail}`);
    await sequelize.close();
    process.exit(0);
  } catch (err) {
    console.error('[seed] failed:', err);
    process.exit(1);
  }
}
