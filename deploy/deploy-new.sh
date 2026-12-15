#!/bin/bash
# Install / update the NEW backend next to the old one. Does NOT switch traffic (use switch-backend.sh).
# Usage on the server:  ./deploy-new.sh /var/www/eatiefy-new      (folder holding Backend/ and deploy/)
set -euo pipefail
ROOT="${1:?folder of the new project, e.g. /var/www/eatiefy-new}"
cd "$ROOT/Backend"
[ -f .env ] || { echo "Missing $ROOT/Backend/.env (copy .env.example and fill it in)"; exit 1; }
npm ci --omit=dev
# images live in ONE shared folder, never inside a release folder
[ -d /var/www/uploads ] || { echo "Missing /var/www/uploads"; exit 1; }
cd "$ROOT"
export NEW_API_PORT NEW_SOCKET_PORT
set -a; source deploy/server.env; set +a
# start/reload ONLY the api + socket; jobs stay stopped until switch-backend.sh new
pm2 startOrReload deploy/ecosystem.new.config.cjs --only "eatiefy-new-api,eatiefy-new-socket"
pm2 save
echo "New API on :$NEW_API_PORT. Test it: curl http://127.0.0.1:$NEW_API_PORT/health"
