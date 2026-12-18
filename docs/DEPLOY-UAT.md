# Deploying to the UAT server (Ubuntu + GitHub)

The UAT server runs the same code as your computer, taken from GitHub. You push from your computer; on the server one command pulls and restarts:

```
your computer ──git push──▶ GitHub ──./deploy/deploy.sh --env uat (on the server)──▶ UAT
```

What runs on the server: **Node.js 24**, **MySQL 8**, **PM2** (keeps the app running and restarts it after a reboot) and **Nginx** (HTTPS in front of the app). The app listens only on `127.0.0.1:1338`; visitors reach it through Nginx.

Paths below use `/var/www/tripquickly/backend` and the domain `uat-cms.tripquickly.com`. If you use others, change them here, in `deploy/nginx-uat.conf` and in `.env.uat`.

---

## 1. One-time server setup

Log in to the server over SSH as a user with `sudo` (not root), on Ubuntu 22.04 or 24.04.

### 1.1 Software

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl nginx mysql-server mysql-client certbot python3-certbot-nginx

# Node.js 24 (NodeSource) and PM2
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
node -v    # v24.x
```

### 1.2 Firewall

Only SSH and the web are open; port 1338 stays closed to the outside.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

### 1.3 Database

```bash
sudo mysql
```
```sql
CREATE DATABASE trip_quickly_uat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'tq_uat'@'localhost' IDENTIFIED BY 'a-long-random-password';
GRANT ALL PRIVILEGES ON trip_quickly_uat.* TO 'tq_uat'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

The tables are created by the app on its first start.

### 1.4 Access to the GitHub repository (deploy key)

The repository is private, so the server needs its own read-only key:

```bash
ssh-keygen -t ed25519 -C "uat-server" -f ~/.ssh/tripquickly_deploy -N ""
cat ~/.ssh/tripquickly_deploy.pub
```

On GitHub: **repository → Settings → Deploy keys → Add deploy key**, paste the key, leave *Allow write access* **off**. Then tell SSH to use it:

```bash
cat >> ~/.ssh/config <<'CFG'
Host github.com
  IdentityFile ~/.ssh/tripquickly_deploy
  IdentitiesOnly yes
CFG
ssh -T git@github.com    # "Hi tripquicklydevteam/backend! You've successfully authenticated…"
```

### 1.5 Get the code

```bash
sudo mkdir -p /var/www/tripquickly && sudo chown "$USER": /var/www/tripquickly
cd /var/www/tripquickly
git clone git@github.com:tripquicklydevteam/backend.git
cd backend
git checkout uat        # or stay on main — see "Which branch goes to UAT" below
```

### 1.6 Settings: `.env.uat`

`.env.uat` holds passwords and keys, so it is **never** in GitHub. Make it on the server from the template:

```bash
# paste the UAT block of docs/ENVIRONMENTS.md → "Server settings to copy"
nano .env.uat
```

Fill in at least:

| Setting | Value |
|---|---|
| `APP_URL` | `https://uat-cms.tripquickly.com` |
| `DB_NAME` / `DB_USER` / `DB_PASSWORD` | from step 1.3 |
| `JWT_SECRET`, `API_TOKEN_SALT`, `MFA_ENCRYPTION_KEY`, `API_SECRET` | **new** random values (not the ones from your computer or Production) |
| `CUSTOMER_OTP_SECRET` | new random value |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | the first Super Admin (created on the first start only) |
| `CORS_ORIGINS` | the UAT website address(es), comma-separated |
| `SMTP_*`, `MAIL_REDIRECT_TO` | your mail server; customer mail goes to the redirect address |
| `TRUST_PROXY` | `true` (Nginx is in front) |

Make a random value for each secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Protect the file and check it:

```bash
chmod 600 .env.uat
npm ci --omit=dev
npm run env:check:uat       # must end with "✓ UAT settings are OK."
```

### 1.7 First start

```bash
mkdir -p logs
pm2 start ecosystem.config.cjs --only tq-uat
pm2 save
pm2 startup                 # prints one sudo command: run it, so PM2 starts after a reboot
curl http://127.0.0.1:1338/health     # {"status":"ok","environment":"uat",…}
```

On the first start the app creates the tables and the Super Admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (`AUTO_SEED=true`). Afterwards you can remove `SEED_ADMIN_PASSWORD` from `.env.uat`.

### 1.8 Nginx and HTTPS

```bash
sudo cp deploy/nginx-uat.conf /etc/nginx/sites-available/tripquickly-uat
sudo nano /etc/nginx/sites-available/tripquickly-uat     # check server_name and the /uploads/ path
sudo ln -s /etc/nginx/sites-available/tripquickly-uat /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d uat-cms.tripquickly.com          # HTTPS certificate, renews by itself
```

Point the domain's DNS **A record** at the server's IP before running `certbot`.

Open `https://uat-cms.tripquickly.com/admin` and sign in.

### 1.9 After the first sign-in (in the admin)

- **Payments:** Razorpay **test** keys (`rzp_test_…`). UAT refuses live keys.
- **Email & SMS settings:** MSG91 auth key, and the **test numbers** — outside Production only these numbers get an SMS (OTP and notifications).
- **Demo data (optional):** Settings → General → Demo data → Import, or `npm run demo:import:uat -- --yes` on the server. It is the data saved on Development (`npm run demo:save -- --yes`) and replaces all content and bookings of the UAT database.
- **API token** for the website / app: Settings → API Tokens.

Images you uploaded on your computer are not in GitHub (`public/uploads` is ignored); upload them again in UAT or import the demo data.

---

## 2. Every update

On **your computer**:

```bash
git add -A
git commit -m "What changed"
git push                    # to GitHub
```

On the **server**:

```bash
cd /var/www/tripquickly/backend
./deploy/deploy.sh --env uat
```

The script:

1. stops if `.env.uat` is missing or someone changed code on the server;
2. backs up the database to `backups/db-uat-<date>-<commit>.sql.gz` (keeps the last 10);
3. pulls from GitHub (`git pull --ff-only`);
4. installs packages exactly as in `package-lock.json`;
5. checks the UAT settings;
6. reloads the app in PM2 and waits until `/health` answers.

If any step after the pull fails, it **goes back to the previous version** by itself and tells you where to look. New database columns and tables are added automatically when the app starts.

Options: `--no-backup` skips the backup; `--branch uat` switches the server to that branch first.

### Which branch goes to UAT

Recommended: keep working on `main`, and move to UAT only what is ready, through a `uat` branch:

```bash
# once
git checkout -b uat && git push -u origin uat && git checkout main
# each release to UAT
git checkout uat && git merge main && git push && git checkout main
```

The server stays on `uat` (`git checkout uat` in step 1.5). If you prefer, the server can simply follow `main`.

---

## 3. Day-to-day on the server

| Task | Command |
|---|---|
| Is it running? | `pm2 status` |
| Live log | `pm2 logs tq-uat` (files: `logs/pm2-tq-uat-*.log`) |
| Application errors | admin → **Error Log** (files: `logs/error-log/`) |
| Restart | `pm2 reload tq-uat` |
| Health | `curl http://127.0.0.1:1338/health` |
| Settings changed in `.env.uat` | `npm run env:check:uat && pm2 reload tq-uat --update-env` |
| Restore a backup | `gunzip -c backups/db-uat-….sql.gz \| mysql -u tq_uat -p trip_quickly_uat`, then `pm2 reload tq-uat` |
| Go back one version by hand | `git reset --hard HEAD~1 && npm ci --omit=dev && pm2 reload tq-uat` |

## 4. Rules

- Change code **only** on your computer and push through GitHub. The deploy script refuses to run when files on the server were edited.
- `.env.uat`, `backups/`, `logs/` and `public/uploads/` stay on the server; they are never pushed.
- UAT has its own database, secrets, Razorpay test keys and mail redirect — never Production's.
- Run one copy of the app per database (`instances: 1` in `ecosystem.config.cjs`), so background jobs run once.
