#!/bin/bash
# Point the public site (nginx) at the OLD or the NEW backend, and make sure only that stack runs
# its background jobs (scheduler + queue workers). Both stacks may share one database, and two
# schedulers would double-run every job (auto-reject, payouts, notifications).
#
# Usage:  sudo ./switch-backend.sh new|old|status
# Edit deploy/server.env first (ports and PM2 names of the old app).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/server.env"
UPSTREAM_FILE=/etc/nginx/conf.d/eatiefy-upstream.conf

write_upstream() { # $1 api port, $2 socket port
  cat > "$UPSTREAM_FILE.tmp" <<CONF
# Managed by deploy/switch-backend.sh - do not edit by hand.
upstream eatiefy_api    { server 127.0.0.1:$1; keepalive 32; }
upstream eatiefy_socket { server 127.0.0.1:$2; }
CONF
}
reload_nginx() { nginx -t && systemctl reload nginx; }

case "${1:-status}" in
  status)
    echo "nginx points at:"; cat "$UPSTREAM_FILE" 2>/dev/null || echo "  (no upstream file yet)"; pm2 list ;;
  new|old)
    TARGET="$1"
    if [ "$TARGET" = new ]; then API=$NEW_API_PORT; SOCK=$NEW_SOCKET_PORT; START="$NEW_JOB_PROCESSES"; STOP="$OLD_JOB_PROCESSES"
    else                         API=$OLD_API_PORT; SOCK=$OLD_SOCKET_PORT; START="$OLD_JOB_PROCESSES"; STOP="$NEW_JOB_PROCESSES"; fi
    # The target must answer before we send customers to it.
    curl -fsS -m 5 "http://127.0.0.1:$API/health" >/dev/null || curl -fsS -m 5 "http://127.0.0.1:$API/" >/dev/null \
      || { echo "ABORT: nothing answers on port $API - start the $TARGET app first."; exit 1; }
    PREV="$(cat "$UPSTREAM_FILE" 2>/dev/null || true)"
    write_upstream "$API" "$SOCK"; mv "$UPSTREAM_FILE.tmp" "$UPSTREAM_FILE"
    if ! reload_nginx; then echo "nginx rejected the change - restoring"; printf '%s\n' "$PREV" > "$UPSTREAM_FILE"; reload_nginx; exit 1; fi
    # one stack runs the jobs, never both
    for p in $STOP;  do pm2 stop  "$p" 2>/dev/null || true; done
    for p in $START; do pm2 start "$p" 2>/dev/null || pm2 restart "$p" 2>/dev/null || true; done
    pm2 save >/dev/null
    echo "Now serving: $TARGET  (api :$API, socket :$SOCK)" ;;
  *) echo "usage: $0 new|old|status"; exit 2 ;;
esac
