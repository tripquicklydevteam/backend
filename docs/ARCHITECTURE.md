# Trip Quickly CMS — Architecture

## 1. Folder structure (MVC + plugins)

```text
backend/
├── app.js                      # Entry: boot kernel → auto-seed → Express app
├── app/                        # ← all MVC + plugin code
│   ├── config/                 # index.js (env), database.js (prefix hook), security.js
│   ├── models/                 # Core models, index.js (associations), registry.js (dynamic models)
│   ├── controllers/            # admin, auth, contentBuilder, dynamicContent, media, settings,
│   │                           # user, role, apiManagement, api (public REST)
│   ├── views/                  # EJS admin UI (partials, auth, builder, content, media, users,
│   │                           # roles, api, settings, plugins/*)
│   ├── routes/                 # admin.js, auth.js, api.js
│   ├── middlewares/            # auth, rbac, csrf, flash, locals, apiAuth, apiVersion,
│   │                           # auditLogger, securityHeaders, errorHandler
│   ├── services/               # kernel, fieldTypes, schemaService, tableSyncService,
│   │                           # contentTypeService, entryService, versionService, apiTokenService,
│   │                           # mediaService, permissionService, authService, passwordService, hooks…
│   ├── plugins/                # index.js (loader) + mfa/, audit-log/, content-history/, password-policy/,
│   │                           # notifications/ (email + MSG91 SMS), woocommerce/ (packages, orders, payments,
│   │                           # wallet, invoices; woocommerce/hotel/ = hotel booking engine), referral/, agents/,
│   │                           # contact-form/, api-endpoint-management/ (endpoint registry + switches, customer
│   │                           # sign-in & /me APIs, response fields, docs / Postman / OpenAPI, POST reads)
│   └── seeders/                # index.js (system: roles, Super Admin, built-in types), permissions.js,
│                               # dummy/ (dummy data: data.js lists, content.js, business.js, helpers.js, index.js CLI)
├── public/                     # css/admin.css, js/*.js, uploads/   (served statically)
├── data/                       # SQLite database (when DB_DIALECT=sqlite)
├── scripts/                    # smoke-test.js, env-check.js, api-load-test.mjs, build-api-docs.mjs (docs/ files),
│                               # (demo data: app/seeders/demo — npm run demo:import / demo:clear / demo:save)
├── env/                        # development / uat / production .env templates
└── docs/                       # ARCHITECTURE.md, ENVIRONMENTS.md, API.md / API.docx / openapi.json / Postman files
                                # (npm run docs:api), API-IMPLEMENTATION-PLAN.md, API-SECURITY-REVIEW.md
```

## 2. Table prefixing

`app/config/database.js` registers a **permanent `beforeDefine` hook** on the Sequelize instance:

```js
sequelize.addHook('beforeDefine', (attributes, options) => {
  const base = options.tableName || toSnake(options.modelName);
  options.tableName = physicalTable(base); // `${DB_TABLE_PREFIX}${base}`, idempotent
});
```

It fires for every model: core models, plugin models, auto-generated `through` models and the
runtime models of dynamic content types. DDL issued directly through `QueryInterface` (the table
syncer) uses the same `physicalTable()` helper, so both paths always agree.
Result with `DB_TABLE_PREFIX=tq_`: `tq_users`, `tq_roles`, `tq_pages`, `tq_blogs`,
`tq_blogs_tags_lnk`, `tq_audit_logs`, …

## 3. Dynamic schema → table engine

```
Builder UI (builder.js) ──JSON──▶ contentBuilderController
        │
        ▼
schemaService.normalize*()   validate names, types, relations, components, reserved words
        │
        ▼
tableSyncService             describeTable → createTable / addColumn / changeColumn /
        │                    removeColumn / addIndex / link-table create & drop
        ▼
ContentType row saved        (definition = source of truth)
        │
        ▼
registry.register()          sequelize.define(...) replaces the runtime model in memory
        │
        ▼
REST endpoints live          /api/:version/:plural resolved per request via the registry
```

**Column mapping** (`app/services/fieldTypes.js`)

| Field type | Storage |
|---|---|
| string, email, uid, enumeration | `VARCHAR(n)` (uid → unique index) |
| text / richtext | `TEXT` / `LONGTEXT` (rich text HTML sanitised server-side) |
| integer, biginteger, decimal(12,2), float | numeric columns |
| boolean, date, datetime, time | native types |
| json | `JSON` |
| media (single / multiple) | `INTEGER` media id / `JSON` id array |
| relation oneToOne, manyToOne | `<field>_id INTEGER` |
| relation oneToMany, manyToMany | link table `<collection>_<field>_lnk(entity_id, target_id, position)` |
| component (single / repeatable) | `JSON` object / array (no DDL when components change) |
| component inside component | nested JSON (single object or repeatable array), up to 5 levels; self/circular nesting is rejected |
| dynamiczone | `JSON` ordered array of `{ "__component": "category.name", …fields }` |

Every dynamic table also gets `id, created_by_id, updated_by_id, created_at, updated_at` and —
with draft & publish — `status, published_at`.

Columns are nullable at DB level; *required* is enforced by `entryService` so fields can be added
to tables that already contain rows. Changes are applied idempotently (the live table is described
first), so a half-applied change can be re-run safely.

## 4. API versions

`ApiVersion` rows define `/api/v1`, `/api/v2` … with `status` (active / deprecated / inactive),
`isDefault`, per-version rate limits, an optional list of exposed content types and an optional
**schema snapshot** (frozen field set). Deprecated versions emit `Deprecation`, `Sunset` and
`Link: <…>; rel="successor-version"` headers. `/api/default` and `/api/latest` are aliases.

## 5. Security layers (public API)

1. CORS allow-list → 2. global rate limit → 3. version resolution + per-version limit →
4. credential check (`x-api-secret`, `Bearer tq_…` token with expiry/IP allowlist/usage log, or
end-user JWT) → 5. RBAC / token scope per content type and action → 6. draft visibility rules.

Admin panel: JWT in HTTP-only cookie (token-version revocation), SameSite cookies + synchronizer
CSRF tokens, Helmet CSP (no inline scripts), bcrypt, auth rate limiting, MFA and password policy.

## 6. ER overview

```mermaid
erDiagram
  ROLE ||--o{ USER : has
  ROLE ||--o{ PERMISSION : grants
  USER ||--o| USER_MFA : "mfa plugin"
  USER ||--o{ PASSWORD_HISTORY : "password-policy"
  ROLE ||--o| PASSWORD_POLICY : "override"
  USER ||--o{ API_TOKEN : creates
  API_TOKEN ||--o{ API_TOKEN_USAGE : logs
  MEDIA_FOLDER ||--o{ MEDIA : contains
  MEDIA_FOLDER ||--o{ MEDIA_FOLDER : nests
  CONTENT_TYPE ||--|| DYNAMIC_TABLE : "defines tq_<collection>"
  COMPONENT }o--o{ CONTENT_TYPE : "embedded as JSON"
  DYNAMIC_TABLE ||--o{ LINK_TABLE : "oneToMany / manyToMany"
  DYNAMIC_TABLE }o--|| USER : "created_by / relations"
  DYNAMIC_TABLE }o--o{ MEDIA : "media ids"
  DYNAMIC_TABLE ||--o{ CONTENT_REVISION : "content-history"
  API_VERSION }o--o{ CONTENT_TYPE : exposes
  AUDIT_LOG }o--|| USER : actor
```

No DB-level foreign-key constraints are created (portable across SQLite/MySQL/PostgreSQL and safe
for SQLite table rebuilds); referential clean-up is done in `entryService.remove()`.

## 7. Dynamic zones

A **Dynamic zone** field (builder group *Blocks*) works like Strapi 5's: in a collection or single
type you list the components editors may use, plus an optional min/max. Editors then build the
entry from those blocks — add, reorder, duplicate and remove them freely. Dynamic zones cannot be
nested inside components.

Stored and returned as an ordered array; media inside blocks is populated automatically:

```json
"sections": [
  { "__component": "blocks.hero", "heading": "Monsoon deals", "image": { "id": 4, "url": "/uploads/…" } },
  { "__component": "shared.faq-item", "question": "Can I cancel?", "answer": "<p>Yes…</p>" }
]
```

Writes through the API use the same shape (media as ids). Each item is validated against its own
component schema; errors are reported per item, e.g. `sections[2].heading`.

## 8. Plugin contract

See the header of `app/plugins/index.js`. Plugins get a context with core services, register models in
`register()`, subscribe to hooks in `bootstrap()` (checking `ctx.enabled()` at call time) and expose
admin routes / nav items / settings pages. Hook points used by the built-ins:

`auth.beforeLogin`, `auth.loginFailed`, `auth.loginSucceeded`, `auth.loginSteps`, `auth.sessionStarted`,
`auth.logout`, `api.beforeIssueJwt`, `password.validate`, `password.changed`, `password.lockout`,
`entry.afterCreate|Update|Delete|Publish|Unpublish`, `entry.editorPanels`, `schema.changed`,
`role.changed`, `user.*`, `api.token`, `api.version`, `settings.changed`, `theme.changed`,
`plugin.toggled`, `media.uploaded`, `http.mutation`, `profile.sections`, `user.adminSections`,
`dashboard.widgets`.

### Website pages

`siteRoutes(router, ctx)` of a plugin is mounted at the root, after `/admin`, `/api` and the static files and before the 404 page. The `website` plugin uses it: `GET /<slug>` → published `page` entry → its dynamic zone `sections` → `views/website/page.ejs` includes `blocks/<name>.ejs` for each block → `layout.ejs`. Addresses without a published page fall through to the 404 page.

## API request flow (public API)

```
/api/…  ──▶ postAliases (POST read → same GET request, body → path values + query)
        ──▶ plugin routers at old addresses (/api/store, /api/hotels …) and /api/:version/<section>
        ──▶ endpoint guard (registry entry? switched on for the version? Idempotency-Key; response-field shaper)
        ──▶ API secret / customer or user token ──▶ module handler (WooCommerce, hotel, referral, agents, contact,
            customer) or content API (/api/:version/:plural …)
```

The endpoint registry (`app/plugins/api-endpoint-management/registry.js`) is the single list behind the guard, the
switches page, response fields, the POST read addresses and every documentation download.

