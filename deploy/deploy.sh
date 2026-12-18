#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Trip Quickly CMS — update a server from GitHub (run ON the server, in the project folder).
#
#    UAT:         ./deploy/deploy.sh --env uat                      (latest commit of the branch this folder is on)
#    Production:  ./deploy/deploy.sh --env production --ref v1.4.0  (only the commit / tag approved in UAT)
#
#  Steps: checks → database backup → git → npm ci (no dev packages) → settings check → restart → /health.
#  If the new version does not come up, it goes back to the previous commit by itself.
#  .env.uat / .env.production, backups/, logs/ and public/uploads/ are never touched by git.
#
#  Options:
#    --env uat|production   required
#    --ref REF              commit, tag or branch to deploy (required for production)
#    --branch NAME          UAT: switch this folder to another branch first (e.g. uat)
#    --pm2-name NAME        PM2 process name (default tq-uat / tq-prod; aaPanel shows it in its Node project list)
#    --no-backup            skip the database backup
#    --yes                  do not ask for confirmation (production)
#  Restart: PM2 when the process exists; else the command in RESTART_CMD (e.g. an aaPanel restart command);
#  else you are asked to restart the project in aaPanel, and the script waits for /health.
# ─────────────────────────────────────────────────────────────────────────────
set -Eeuo pipefail

ENV_NAME=""; REF=""; BRANCH=""; PM2_NAME=""; BACKUP=1; YES=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --env) ENV_NAME="${2:-}"; shift ;;
    --ref) REF="${2:-}"; shift ;;
    --branch) BRANCH="${2:-}"; shift ;;
    --pm2-name) PM2_NAME="${2:-}"; shift ;;
    --no-backup) BACKUP=0 ;;
    --yes|-y) YES=1 ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
  shift
done

say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*"; exit 1; }

case "$ENV_NAME" in
  uat) ENV_FILE=".env.uat"; NPM_CHECK="env:check:uat"; PM2_NAME="${PM2_NAME:-tq-uat}" ;;
  production|prod) ENV_NAME="production"; ENV_FILE=".env.production"; NPM_CHECK="env:check:prod"; PM2_NAME="${PM2_NAME:-tq-prod}" ;;
  *) fail "Choose the server: --env uat or --env production" ;;
esac
[[ "$ENV_NAME" == "production" && -z "$REF" ]] && fail "Production deploys only an approved commit or tag: --ref <commit|tag> (the one tested in UAT)."

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

# ── 1. Checks ──
[[ -f "$ENV_FILE" ]] || fail "$ENV_FILE is missing. Create it on this server from the block in docs/ENVIRONMENTS.md (\"Server settings to copy\")."
[[ -f ".env" || -f ".env.local" || -f ".env.development" ]] && echo "  Note: .env / .env.local / .env.development exist here — they are ignored on $ENV_NAME (only $ENV_FILE is read)."
command -v node >/dev/null || fail "Node.js is not installed."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" -ge 24 ]] || fail "Node.js 24 or newer is needed (found $(node -v)). In aaPanel: Node.js version manager → 24."
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  git status --short --untracked-files=no
  fail "This folder has local code changes. Code changes go through GitHub — undo them (git checkout -- .) and run again."
fi

env_get() { { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | sed -e 's/\r$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
first() { local v; for k in "$@"; do v="$(env_get "$k")"; [[ -n "$v" ]] && { echo "$v"; return; }; done; }
PORT="$(env_get PORT)"; PORT="${PORT:-1337}"
PREV="$(git rev-parse HEAD)"
CUR_BRANCH="$(git symbolic-ref --short -q HEAD || true)"

# ── 2. Database backup ──
if [[ "$BACKUP" == 1 && "$(env_get DB_DIALECT)" == "mysql" ]]; then
  if command -v mysqldump >/dev/null; then
    say "Backing up the database"
    mkdir -p backups
    FILE="backups/db-${ENV_NAME}-$(date +%Y%m%d-%H%M%S)-${PREV:0:7}.sql.gz"
    DBP="$(first DATABASE_PORT DB_PORT)"; DBP="${DBP:-3306}"
    MYSQL_PWD="$(first DATABASE_PASSWORD DB_PASSWORD)" mysqldump --single-transaction --quick --no-tablespaces \
      -h "$(first DATABASE_HOST DB_HOST)" -P "$DBP" -u "$(first DATABASE_USER DB_USER)" "$(first DATABASE_NAME DB_NAME)" | gzip > "$FILE"
    chmod 600 "$FILE"
    echo "  $FILE ($(du -h "$FILE" | cut -f1))"
    ls -1t backups/db-${ENV_NAME}-*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f   # keep the newest 10
  else
    echo "  mysqldump not found — no backup (install the MySQL client, or back up in aaPanel → Databases)."
  fi
fi

# ── 3. Code ──
say "Getting the code from GitHub"
git fetch --prune --tags origin
if [[ "$ENV_NAME" == "production" ]]; then
  TARGET="$(git rev-parse --verify --quiet "${REF}^{commit}" || git rev-parse --verify --quiet "origin/${REF}^{commit}" || true)"
  [[ -n "$TARGET" ]] || fail "\"$REF\" is not a commit, tag or branch on GitHub."
  echo "  Deploying $(git log -1 --format='%h %s (%an, %ad)' --date=short "$TARGET")"
  if [[ "$YES" != 1 ]]; then
    read -r -p "  Type the first 7 characters of the commit to deploy it to PRODUCTION: " CONFIRM
    [[ "$CONFIRM" == "${TARGET:0:7}" ]] || fail "Not confirmed — nothing changed."
  fi
  git checkout --quiet --detach "$TARGET"
else
  [[ -n "$BRANCH" ]] && git checkout "$BRANCH"
  if [[ -n "$REF" ]]; then git checkout --quiet --detach "$REF"
  else
    [[ -n "$(git symbolic-ref --short -q HEAD || true)" ]] || fail "This folder is not on a branch (an earlier --ref deploy). Add --branch uat (or main)."
    git pull --ff-only
  fi
fi
NEW="$(git rev-parse HEAD)"
if [[ "$NEW" == "$PREV" ]]; then echo "  Already on $(git log -1 --format='%h %s')."; else git log --oneline "$PREV..$NEW" 2>/dev/null | head -20 || true; fi

restart() {
  mkdir -p logs
  if command -v pm2 >/dev/null && pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
    pm2 reload "$PM2_NAME" --update-env && pm2 save >/dev/null
  elif [[ -n "${RESTART_CMD:-}" ]]; then
    bash -c "$RESTART_CMD"
  elif command -v pm2 >/dev/null; then
    pm2 start ecosystem.config.cjs --only "$PM2_NAME" && pm2 save >/dev/null
  else
    printf '\n\033[1;33m  Restart the project now in aaPanel → Website → Node project → %s → Restart.\033[0m\n' "$PM2_NAME"
  fi
}

rollback() {
  printf '\n\033[1;33m↩ Going back to %s\033[0m\n' "${PREV:0:7}"
  if [[ -n "$CUR_BRANCH" && -z "$REF" && "$(git symbolic-ref --short -q HEAD || true)" == "$CUR_BRANCH" ]]; then git reset --hard "$PREV"; else git checkout --quiet --detach "$PREV"; fi
  npm ci --omit=dev --no-audit --no-fund
  restart
  fail "Deploy failed — the previous version ($( git log -1 --format='%h' "$PREV")) is back. Logs: pm2 logs $PM2_NAME --lines 100 (or aaPanel → Node project → Logs)."
}

# ── 4. Packages (exactly as in package-lock.json, no dev packages) ──
say "Installing packages"
npm ci --omit=dev --no-audit --no-fund || rollback

# ── 5. Settings check (refuses unsafe settings: OTP bypass, debug, wrong database …) ──
say "Checking the $ENV_NAME settings"
npm run --silent "$NPM_CHECK" || rollback

# ── 6. Restart and wait for /health ──
say "Restarting"
restart
say "Waiting for http://127.0.0.1:$PORT/health"
for i in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q "\"environment\":\"$ENV_NAME\""; then
    printf '\n\033[1;32m✔ %s is up: %s\033[0m\n' "$ENV_NAME" "$(git log -1 --format='%h %s')"
    exit 0
  fi
  sleep 2
done
[[ "$NEW" == "$PREV" ]] && fail "The app does not answer on port $PORT. Logs: pm2 logs $PM2_NAME --lines 100"
rollback
