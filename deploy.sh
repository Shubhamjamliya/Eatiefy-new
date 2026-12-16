#!/bin/bash
# Eatiefy (NEW) deploy. Run ON THE SERVER from /root/Eatiefy-new:
#
#   ./deploy.sh            pull latest code, then deploy backend + web
#   ./deploy.sh backend    backend only
#   ./deploy.sh web        web only
#   ./deploy.sh --no-pull  deploy what is already in the folder (no git pull)
#   ./deploy.sh rollback   put the previous web build back
#
# Folder layout (everything lives in /root/Eatiefy-new):
#   Backend/   API + socket + scheduler  (PM2: eatiefy-new-api, eatiefy-new-socket, eatiefy-new-scheduler)
#   Frontend/  web source; built into Frontend/dist, then copied to /var/www/eatiefy-new-web (nginx serves that)
#   deploy/    PM2 config + ports
# This script never touches the OLD app (/root/Eatiefy, PM2 "eatiefy*", port 5000, eatiefy.com).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_LIVE=/var/www/eatiefy-new-web
SITE_URL=https://app.eatiefy.com
export NEW_API_PORT=6000 NEW_SOCKET_PORT=6001

PULL=1; DO_BACKEND=1; DO_WEB=1; ROLLBACK=0
for a in "$@"; do
  case "$a" in
    backend) DO_WEB=0 ;;
    web) DO_BACKEND=0 ;;
    --no-pull) PULL=0 ;;
    rollback) ROLLBACK=1 ;;
    *) echo "Unknown option: $a"; exit 1 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }

if [ "$ROLLBACK" = 1 ]; then
  [ -d "$WEB_LIVE.prev" ] || { echo "No previous web build ($WEB_LIVE.prev)"; exit 1; }
  rsync -a --delete "$WEB_LIVE.prev/" "$WEB_LIVE/"
  echo "Web rolled back to the previous build."
  exit 0
fi

cd "$ROOT"

if [ "$PULL" = 1 ]; then
  say "Pulling latest code"
  git pull --ff-only origin main
fi

if [ "$DO_BACKEND" = 1 ]; then
  say "Backend"
  [ -f Backend/.env ] || { echo "Missing Backend/.env (it is not in git; create it once on the server)"; exit 1; }
  [ -d /var/www/uploads ] || { echo "Missing /var/www/uploads (shared images folder)"; exit 1; }
  (cd Backend && npm ci --omit=dev --no-audit --no-fund)
  pm2 startOrReload deploy/ecosystem.new.config.cjs --only "eatiefy-new-api,eatiefy-new-socket,eatiefy-new-scheduler" --update-env
  pm2 save >/dev/null
fi

if [ "$DO_WEB" = 1 ]; then
  say "Web"
  cd "$ROOT/Frontend"
  if [ ! -f .env.production ]; then
    printf 'VITE_API_BASE_URL=%s/api/v1\nVITE_SOCKET_BASE_URL=%s\n' "$SITE_URL" "$SITE_URL" > .env.production
  fi
  npm ci --no-audit --no-fund
  npx vite build
  [ -f dist/index.html ] || { echo "Web build failed: dist/index.html missing"; exit 1; }
  # keep the last live build for ./deploy.sh rollback
  rm -rf "$WEB_LIVE.prev"
  [ -d "$WEB_LIVE" ] && cp -a "$WEB_LIVE" "$WEB_LIVE.prev"
  mkdir -p "$WEB_LIVE"
  rsync -a --delete dist/ "$WEB_LIVE/"
  cd "$ROOT"
fi

say "Checking"
sleep 3
ok=1
for u in "$SITE_URL/health" "$SITE_URL/"; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$u" || true)
  echo "$u -> $code"
  [ "$code" = 200 ] || ok=0
done
pm2 list | grep eatiefy-new || true
[ "$ok" = 1 ] && echo "Deploy OK." || { echo "Deploy finished but a check failed. Run ./deploy.sh rollback for the web, or pm2 logs eatiefy-new-api."; exit 1; }
