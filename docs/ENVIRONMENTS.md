# Environments: Development, UAT, Production

The CMS runs in one of three environments. Each one has its own settings file, database, mail rules and payment mode, so testing never touches live customers or live money.

| | Development | UAT | Production |
|---|---|---|---|
| Used for | Building on your own computer | Team / client testing before go-live | The live site |
| Start | `npm run dev` | `npm run start:uat` | `npm run start:prod` |
| Settings file | `.env.development` | `.env.uat` | `.env.production` |
| Template | `.env.example` | [UAT block](#server-settings-to-copy) | [Production block](#server-settings-to-copy) |
| Default database | `data/trip-quickly.sqlite` / `trip_quickly` | `data/trip-quickly-uat.sqlite` / `trip_quickly_uat` | `data/trip-quickly.sqlite` / `trip_quickly` (set your own on the live server) |
| Default port | 1337 | 1338 (template) | 1337 |
| Hardened (secure cookies, HSTS, no stack traces, real secrets required) | no | yes | yes |
| HTTPS `APP_URL` + `COOKIE_SECURE=true` required | no | no — `http://` works (secure cookies, HSTS and upgrade-insecure-requests switch on only with `https://`; `COOKIE_SECURE=true` on `http://` is refused) | yes |
| Emails | console, or allow-list / redirect | allow-list, others redirected to `MAIL_REDIRECT_TO` | sent to real recipients |
| Subject prefix | `[DEV] ` | `[UAT] ` | none |
| Razorpay | test keys only | test keys only | live keys |
| Search engines | blocked | blocked | allowed |
| Admin banner / tab prefix | blue `DEV` | amber `UAT` | none |

## Choosing the environment
The first match wins:
1. Command line: `node app.js --env=uat` (also `--env uat` or `-e uat`) — what the npm scripts use; works the same on Windows, Linux and macOS.
2. `APP_ENV` environment variable (for PM2, Docker, IIS, systemd).
3. `APP_ENV` inside `.env.local` or `.env`.
Nothing else: without one of these the app stops with "APP_ENV is not set" (it never guesses from `NODE_ENV`, which could pick the wrong database). `NODE_ENV` must be `development` in Development and `production` in UAT and Production; it is filled in when empty, and any other value stops the start.

Short names work too: `dev`/`local` → Development, `staging`/`test`/`qa` → UAT, `prod`/`live` → Production. An unknown name stops the server with an error.

## Settings files
Files are read in this order, and the first file that sets a value wins:

| Environment | Files read |
|---|---|
| Development | `.env.development.local` → `.env.development` → `.env.local` → `.env` |
| UAT | `.env.uat.local` → `.env.uat` — **only** |
| Production | `.env.production.local` → `.env.production` — **only** |

UAT and Production never read `.env`, `.env.local` or `.env.development`, so a developer's values (local database, debug, OTP bypass) can never reach a server, even if such a file is copied there by mistake. `ENV_FILES=none` reads no file at all — every value then comes from the process environment (aaPanel, PM2, Docker).

Database settings accept two spellings: `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`, or the original `DB_HOST` … `DB_PASSWORD`. Set one of each pair; both set with different values stops the start.

Values already set by the operating system or PM2 are never overwritten. All of these files are ignored by git; the templates live in the `env/` folder.

**Set up a server:** copy the template, fill in the blanks, then check it:

```bash
nano .env.uat                         # paste the UAT block of "Server settings to copy" and fill it in
npm run env:check:uat                 # shows database, mail, payments, missing secrets
npm run seed:uat                      # first time only (or AUTO_SEED=true)
npm run start:uat
```

`env:check` never prints secrets, only whether they are set. It exits with an error when the server would refuse to start.

## Server settings to copy
Create the file on the server (`nano .env.uat` or `nano .env.production`, then `chmod 600` on it), paste the block and fill in the empty values. Each secret needs its own new random value: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. All other settings and what they mean: `.env.example`.

**UAT — `.env.uat`**

```ini
APP_ENV=uat
NODE_ENV=production
PORT=1338
APP_URL=https://uat-cms.tripquickly.com
DB_DIALECT=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=trip_quickly_uat
DB_USER=tq_uat
DB_PASSWORD=
DB_SSL=false
JWT_SECRET=
API_TOKEN_SALT=
MFA_ENCRYPTION_KEY=
API_SECRET=
API_DOCS_PUBLIC=false
COOKIE_SECURE=
CORS_ORIGINS=https://uat.tripquickly.com
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM="Trip Quickly UAT <no-reply@tripquickly.com>"
MAIL_ALLOWLIST=@tripquickly.com
MAIL_REDIRECT_TO=qa@tripquickly.com
MAIL_SUBJECT_PREFIX="[UAT] "
PAYMENTS_ALLOW_LIVE_KEYS=false
JOBS_ENABLED=true
NO_INDEX=true
ENV_BANNER=UAT — test data only. Payments are in Razorpay test mode.
SEED_ADMIN_EMAIL=admin@tripquickly.com
SEED_ADMIN_PASSWORD=
AUTO_SEED=true
OTP_ENABLED=true
OTP_BYPASS=false
DEBUG=false
LOG_LEVEL=info
CUSTOMER_OTP_REQUIRED=true
CUSTOMER_LOGIN_OTP_REQUIRED=true
CUSTOMER_OTP_PROVIDER=msg91
CUSTOMER_OTP_MSG91_TEMPLATE_ID=66156552d6fc054e8c17da22
CUSTOMER_OTP_MSG91_NAME_VAR=var1
CUSTOMER_OTP_MSG91_VAR=var2
CUSTOMER_OTP_MSG91_MINUTES_VAR=var3
CUSTOMER_OTP_SECRET=
TRUST_PROXY=true
```

**Production — `.env.production`**

```ini
APP_ENV=production
NODE_ENV=production
PORT=1337
APP_URL=https://cms.tripquickly.com
DB_DIALECT=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=trip_quickly
DB_USER=tq_prod
DB_PASSWORD=
DB_SSL=false
JWT_SECRET=
API_TOKEN_SALT=
MFA_ENCRYPTION_KEY=
API_SECRET=
API_DOCS_PUBLIC=false
COOKIE_SECURE=true
CORS_ORIGINS=https://tripquickly.com,https://www.tripquickly.com
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM="Trip Quickly <no-reply@tripquickly.com>"
MAIL_SUBJECT_PREFIX=
PAYMENTS_ALLOW_LIVE_KEYS=true
JOBS_ENABLED=true
NO_INDEX=false
SEED_ADMIN_EMAIL=admin@tripquickly.com
SEED_ADMIN_PASSWORD=
AUTO_SEED=false
OTP_ENABLED=true
OTP_BYPASS=false
DEBUG=false
LOG_LEVEL=info
CUSTOMER_OTP_REQUIRED=true
CUSTOMER_OTP_PROVIDER=msg91
CUSTOMER_OTP_MSG91_TEMPLATE_ID=66156552d6fc054e8c17da22
CUSTOMER_OTP_MSG91_NAME_VAR=var1
CUSTOMER_OTP_MSG91_VAR=var2
CUSTOMER_OTP_MSG91_MINUTES_VAR=var3
CUSTOMER_OTP_SECRET=
TRUST_PROXY=false
```

## Startup checks
Every start (and `npm run env:check`, `env:check:uat`, `env:check:prod`) checks the settings and **refuses to start** when something is unsafe. The same checks run in `npm test`.

| Setting | Development | UAT | Production |
|---|---|---|---|
| `APP_ENV` | required (`npm run dev` sets it) | required | required |
| `NODE_ENV` | `development` | `production` | `production` |
| `OTP_ENABLED` | default `false` | **must be `true`** | **must be `true`** |
| `OTP_BYPASS` | default `true` | **refused if `true`** | **refused if `true`** |
| `CUSTOMER_OTP_REQUIRED` | any | must be `true` | must be `true` |
| `CUSTOMER_LOGIN_OTP_REQUIRED` (SMS code at every sign-in, also after phone + password) | default `false` | default `true`; **`false` refused** | default `false` |
| `DEBUG` | default `true` | refused if `true` | refused if `true` |
| `LOG_LEVEL` | default `debug` | default `info`; `debug` refused | default `info`; `debug` refused |
| Database host | local only (`DEV_ALLOW_REMOTE_DATABASE=true` for a shared dev database) | any | any |
| Database name | must not say uat / staging / prod / live | must not say prod / live | must not say uat / staging / dev / test / demo |
| Database user / password | any | own user (not `root`), password required | own user (not `root`), password required |
| Secrets (`JWT_SECRET`, `API_TOKEN_SALT`, `MFA_ENCRYPTION_KEY`, `API_SECRET`, `CUSTOMER_OTP_SECRET`) | dev defaults | required, 32+ chars | required, 32+ chars |

`DB_ALLOW_NAME_MISMATCH=true` skips only the name check (for a database whose name happens to contain such a word).

### SMS codes (OTP) per environment
The customer flows that use a code are: **register** (verify the number), **sign in with a code**, **resend**, **forgot / reset password** and **change mobile number** (all in `app/plugins/api-endpoint-management/customer/auth.js`). Staff MFA uses an authenticator app (TOTP), is not an SMS code and is never bypassed.

- **Development (`OTP_BYPASS=true`)**: nothing is sent and no provider is needed. Every flow still has its code step, so the website / app is built exactly as for Production: ask for a code, then send **any** code of `CUSTOMER_OTP_LENGTH` digits (there is no fixed code). A code must still have been asked for and must not have expired. The code is never written to a log. `GET /api/v1/customer/auth/config` answers `devOtpBypass: true` so the frontend can show a hint. To test real SMS from a computer: `OTP_ENABLED=true`, `OTP_BYPASS=false` (only the test numbers in Email & SMS settings receive it).
- **UAT and Production**: real SMS through MSG91 (template `CUSTOMER_OTP_MSG91_TEMPLATE_ID`), and the code must be right. Codes expire (`CUSTOMER_OTP_TTL_SECONDS`), have a resend cooldown (`CUSTOMER_OTP_RESEND_SECONDS`), a hourly limit per number (`CUSTOMER_OTP_MAX_PER_HOUR`) and a try limit (`CUSTOMER_OTP_MAX_ATTEMPTS`). Codes are stored only as an HMAC with `CUSTOMER_OTP_SECRET`. In UAT only the test numbers receive SMS.
- The bypass has two locks: the startup check refuses `OTP_BYPASS` outside Development, and the code check itself also asks the running environment — so even a changed setting cannot open it on a server.
- The old `CUSTOMER_OTP_PROVIDER=log` (it printed the code) is no longer used: in Development it now means the bypass; on a server it stops the start.

### Each environment its own database
Besides the name and host checks above, every database is **stamped** with its environment on its first start (table `<prefix>system_environment`). Every later start compares the stamp with `APP_ENV` and stops on a mismatch — so a computer can never start against the UAT or Production database, nor UAT against Production's, even when the names are the same. A copy made on purpose (e.g. Production data restored into UAT) is claimed with `npm run db:claim -- --env=uat` (Production also needs `--yes`).

Schema changes are additive only: the app creates missing tables and adds missing columns at start, and never drops or alters existing ones. `npm run seed:fresh` (drop every table) is refused on Production, and on UAT needs `ALLOW_DB_RESET=true` for that one run. Demo data import / clear is refused on Production.

### Logs and errors
- **Development**: readable console output, `LOG_LEVEL=debug`, error pages with the stack trace (`DEBUG=true`).
- **UAT / Production**: `LOG_LEVEL=info`; when run by PM2 / aaPanel every line is one JSON object (`{"time","level","env","msg"}`, HTTP requests as `"type":"http"`), secret-looking values masked; in a terminal it stays readable (`LOG_FORMAT=json|pretty` forces one). Visitors and API clients get a generic message and an **error reference** — never a stack trace or internal message. Every server error is written with its reference to the **Error Log** (admin → Error Log, daily `.log` files kept 180 days).

## Safety rules outside Production
- **Mail:** only addresses on `MAIL_ALLOWLIST` (full emails or `@domain`) receive mail. Everything else goes to `MAIL_REDIRECT_TO`, and the real recipient is shown in the subject. With no redirect, the mail is only logged.
- **Payments:** Razorpay live keys (`rzp_live_…`) are refused unless `PAYMENTS_ALLOW_LIVE_KEYS=true`. Production with test keys logs a warning.
- **Search engines:** every response has `X-Robots-Tag: noindex, nofollow` and `/robots.txt` disallows everything (`NO_INDEX`).
- **Visibility:** a coloured strip at the top of the admin and the sign-in page shows the environment and the mail mode. `ENV_BANNER` adds your own text. Responses carry `X-App-Env`, and `/health` reports the environment.

## Other settings
| Setting | Meaning |
|---|---|
| `JOBS_ENABLED` | Background jobs: pending-payment sweeps, reminders, scheduled publishing, Trash, audit archive. Set `false` on every server but one when several share a database. |
| `NO_INDEX` | Block search engines (default: on except in Production). |
| `ENV_BANNER` | Extra text for the admin strip. |
| `MAIL_ALLOWLIST`, `MAIL_REDIRECT_TO`, `MAIL_SUBJECT_PREFIX` | Mail rules above (allow-list and redirect are ignored in Production). |
| `PAYMENTS_ALLOW_LIVE_KEYS` | Allow live Razorpay keys (default: Production only). |

Payment keys and other settings saved in the admin live in each environment's own database, so UAT and Production keep separate Razorpay keys automatically.

If UAT and Production run from the **same folder** on one server, also give UAT its own `UPLOAD_DIR` (for example `./public/uploads-uat`) so uploaded images stay apart.

## PM2
`ecosystem.config.cjs` defines `tq-uat` and `tq-prod`:

```bash
pm2 start ecosystem.config.cjs --only tq-uat
pm2 start ecosystem.config.cjs --only tq-prod
```

## Demo data in each environment
The same demo data can be imported everywhere (admin → Settings → Demo data, or `npm run demo:import:dev | :uat | :prod -- --yes`). It is saved on Development only. Production accepts an import or a clear only while it holds no real customers, orders or bookings. Nothing is imported automatically.

## Moving data from Production to UAT
Copy a database backup into the UAT database (never the other way). Afterwards, in UAT: replace the Razorpay keys with test keys in Payments settings, and keep `MAIL_REDIRECT_TO` set so copied customers never receive mail.

## Deploying
aaPanel (UAT and Production), the release flow, rollback and the Production security checklist: [DEPLOYMENT.md](DEPLOYMENT.md). A plain Ubuntu server without aaPanel: [DEPLOY-UAT.md](DEPLOY-UAT.md).
