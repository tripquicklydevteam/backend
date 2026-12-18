# Deployment: Development → UAT → Production (aaPanel, Node.js 24)

One Git repository, three environments. The **code** is identical everywhere; each server keeps its **own** settings file, database, logs and uploads, which Git never touches.

```
your computer (Development)  ──git push──▶  GitHub  ──deploy.sh --env uat──▶  UAT VPS
                                                     └─deploy.sh --env production --ref <approved tag>──▶  Production VPS
```

| | Development | UAT | Production |
|---|---|---|---|
| Start | `npm run dev` | `npm run start:uat` | `npm run start:prod` |
| `APP_ENV` / `NODE_ENV` | development / development | uat / production | production / production |
| Settings file | `.env.development` (+ `.env`, `.env.local`) | `.env.uat` **only** | `.env.production` **only** |
| Database | local only | its own (`trip_quickly_uat`) | its own |
| SMS codes (OTP) | not sent; any code of the right length works (`OTP_BYPASS=true`) | real SMS via MSG91, code checked (to the test numbers only) | real SMS via MSG91, code checked |
| Errors shown | full details + stack trace (`DEBUG=true`) | generic message + error reference | generic message + error reference |
| Logs | readable text, `LOG_LEVEL=debug` | JSON lines, `info` | JSON lines, `info` |

The server **refuses to start** when a setting is unsafe for its environment (see [ENVIRONMENTS.md](ENVIRONMENTS.md#startup-checks)), and every database remembers which environment it belongs to, so a computer or server can never start against another environment's data.

---

## 1. Before every release (your computer)

```bash
npm test                         # automated tests (environment rules, OTP, database isolation)
npm run env:check                # your Development settings
git add -A
git commit -m "Short description of the change"
git push
```

`.env*` files (except the `*.example` templates), `backups/`, `logs/`, `public/uploads/` and `data/` are in `.gitignore` and are never pushed.

---

## 2. UAT server with aaPanel — first time

### 2.1 Software (aaPanel → App Store)

- **Node.js version manager** → install **Node 24.x** and set it as the default (command line `node -v` → v24).
- **MySQL 8**, **Nginx**.
- **PM2 Manager** (optional; the Node project manager below also works).
- Terminal: `apt install -y git mysql-client` (for `git` and the database backup in the deploy script).

### 2.2 Database (aaPanel → Databases → Add database)

- Name `trip_quickly_uat`, user `tq_uat`, a strong password, access **localhost** only.
- Never the Production database, never the `root` user (the app refuses both).

### 2.3 Code

aaPanel → Terminal (or SSH):

```bash
# read-only deploy key for the private repository (GitHub → repo → Settings → Deploy keys, write access OFF)
ssh-keygen -t ed25519 -C "uat-server" -f ~/.ssh/tripquickly_deploy -N "" && cat ~/.ssh/tripquickly_deploy.pub
printf 'Host github.com\n  IdentityFile ~/.ssh/tripquickly_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
ssh -T git@github.com

mkdir -p /www/wwwroot/tripquickly && cd /www/wwwroot/tripquickly
git clone git@github.com:tripquicklydevteam/backend.git uat-backend
cd uat-backend
git checkout uat          # the branch UAT follows (or main)
```

### 2.4 Settings file `.env.uat` (on the server only)

```bash
# paste the UAT block of docs/ENVIRONMENTS.md → "Server settings to copy"
nano .env.uat             # or aaPanel → Files → edit
chmod 600 .env.uat
```

Fill in: `APP_URL`, `DATABASE_HOST/PORT/NAME/USER/PASSWORD` (or the `DB_*` names), new random `JWT_SECRET`, `API_TOKEN_SALT`, `MFA_ENCRYPTION_KEY`, `API_SECRET`, `CUSTOMER_OTP_SECRET` (each: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`), SMTP, `CORS_ORIGINS`, `SEED_ADMIN_EMAIL/PASSWORD`. Keep `OTP_ENABLED=true`, `OTP_BYPASS=false`, `DEBUG=false`, `LOG_LEVEL=info`, `TRUST_PROXY=true`. **Never copy values from your computer's `.env` files.**

```bash
npm ci --omit=dev
npm run env:check:uat     # must end with "✓ UAT settings are OK."
```

### 2.5 Run it (choose one)

**A. aaPanel → Website → Node project → Add Node project**
- Project directory: `/www/wwwroot/tripquickly/uat-backend`
- Project name: `tq-uat` · Node version: v24 · Port: `1338` (= `PORT` in `.env.uat`)
- Run command / startup option: `npm run start:uat` (custom command) — **not** `npm start`
- Run user: the same user that owns the folder
- Save → Start. Then **Domain** tab: add `uat-cms.tripquickly.com` (aaPanel writes the Nginx reverse proxy).

**B. PM2** (Terminal): `pm2 start ecosystem.config.cjs --only tq-uat && pm2 save && pm2 startup`

Check: `curl http://127.0.0.1:1338/health` → `{"status":"ok","environment":"uat",…}`. The first start creates the tables, marks the database as the UAT database and creates the Super Admin from `SEED_ADMIN_*`.

### 2.6 Domain and HTTPS

- aaPanel → Website → (the site / Node project) → **SSL** → Let's Encrypt → Apply, then **Force HTTPS**.
- Nginx settings for the site: `client_max_body_size 60m;` (uploads up to 50 MB). The full reference config is [deploy/nginx-uat.conf](../deploy/nginx-uat.conf).
- Firewall (aaPanel → Security): open 80 / 443 / SSH only; **do not** open 1338.

### 2.7 In the admin

Razorpay **test** keys · MSG91 auth key and **test numbers** (Email & SMS settings: outside Production only these numbers receive SMS) · API token for the website / app.

---

## 3. UAT — every update

```bash
cd /www/wwwroot/tripquickly/uat-backend
./deploy/deploy.sh --env uat            # same as ./deploy/deploy-uat.sh
```

It backs up the database (`backups/`, last 10 kept), pulls the branch, runs `npm ci --omit=dev`, runs `npm run env:check:uat`, restarts (`pm2 reload tq-uat`, or `RESTART_CMD`, or asks you to press Restart in aaPanel) and waits until `/health` reports `uat`. If anything fails after the pull, it puts the previous version back.

- aaPanel Node project with another name: `--pm2-name <name>`; run the script as the same user that runs the project.
- Settings changed in `.env.uat`: `npm run env:check:uat`, then restart the project.

When UAT is approved, **tag the exact commit** that was tested:

```bash
git tag -a v1.4.0 -m "Approved in UAT on 2026-12-20" <commit>   # the commit shown by deploy.sh ("uat is up: <commit> …")
git push origin v1.4.0
```

---

## 4. Production server with aaPanel — first time

Same as UAT (sections 2.1 – 2.7) on the Production VPS, with:

| | Production |
|---|---|
| Folder | `/www/wwwroot/tripquickly/backend` |
| Database | its own name (e.g. `trip_quickly`), user `tq_prod` — not containing "uat"/"dev"/"test" |
| Settings | `.env.production` from the Production block of [ENVIRONMENTS.md](ENVIRONMENTS.md#server-settings-to-copy) — new secrets (never UAT's), `APP_URL=https://…`, `COOKIE_SECURE=true`, real SMTP |
| Check | `npm run env:check:prod` |
| Node project | name `tq-prod`, run command `npm run start:prod`, port from `.env.production` |
| PM2 | `pm2 start ecosystem.config.cjs --only tq-prod` |
| Code | `git checkout v1.4.0` (the approved tag), not a branch |
| Admin | Razorpay **live** keys, MSG91 key (all numbers receive SMS) |

---

## 5. Production — every release

Only a commit or tag approved in UAT, and only by a person:

```bash
cd /www/wwwroot/tripquickly/backend
./deploy/deploy.sh --env production --ref v1.4.0
# shows the commit, asks you to type its first 7 characters, then deploys
```

Nothing deploys to Production automatically: there is no CI deploy, `--ref` is required, and the confirmation must be typed. Backup, settings check (`env:check:prod`), restart and the `/health` check (`"environment":"production"`) run as for UAT.

---

## 6. Rollback

**Automatic:** `deploy.sh` goes back to the previous commit when installing, the settings check or the start fails.

**By hand — code:**

```bash
git log --oneline -5                                   # find the last good commit / tag
./deploy/deploy.sh --env production --ref v1.3.2       # Production: deploy the previous tag
./deploy/deploy.sh --env uat --ref <commit>            # UAT: a specific commit (then --branch uat to follow the branch again)
```

**By hand — database** (only when a release changed data badly; the app itself only ever *adds* tables and columns):

```bash
ls -1t backups/                                         # newest first: db-<env>-<date>-<commit>.sql.gz
gunzip -c backups/db-production-20261220-101500-ab12cd3.sql.gz | mysql -u tq_prod -p trip_quickly
# then restart the project
```

---

## 7. Production security checklist

- [ ] `.env.production` exists only on the server, `chmod 600`, owned by the run user; never in Git, never copied from UAT or a computer.
- [ ] All secrets are new random values, 32+ characters (`JWT_SECRET`, `API_TOKEN_SALT`, `MFA_ENCRYPTION_KEY`, `API_SECRET`, `CUSTOMER_OTP_SECRET`).
- [ ] `npm run env:check:prod` → "✓ Production settings are OK." (it refuses `OTP_BYPASS=true`, `OTP_ENABLED=false`, `DEBUG=true`, `LOG_LEVEL=debug`, `NODE_ENV≠production`, a database named for UAT / Development, the `root` database user, missing secrets, `http://` `APP_URL`).
- [ ] Database user has rights on the Production database only; MySQL listens on localhost; port 3306 closed in the firewall.
- [ ] Only 80, 443 and SSH open; the app port (1337 / 1338) is reachable only through Nginx.
- [ ] HTTPS with automatic renewal; Force HTTPS on; `TRUST_PROXY=true`.
- [ ] `API_DOCS_PUBLIC=false` (no public Swagger), `NO_INDEX` unset (Production is indexed).
- [ ] Razorpay **live** keys; MSG91 key set; a real SMS code received on a real phone after go-live.
- [ ] Super Admin has MFA enabled; `SEED_ADMIN_PASSWORD` removed from the file after the first start.
- [ ] Backups: `deploy.sh` keeps the last 10 dumps; also schedule a daily aaPanel database backup **off the server**.
- [ ] Monitoring: admin → **Error Log** (daily `.log` files, 180 days), `/health` checked by an uptime monitor, PM2 / aaPanel logs.
- [ ] Demo data, if it was imported to look at the new server, is cleared (admin → Settings → Demo data → Clear) and *Website pages → Bring back* pressed.
- [ ] Deploy key on the server is **read-only**; GitHub account uses 2FA.
