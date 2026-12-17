#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Voxel Sandbox - hardened public hosting, one command
#
#   internet --HTTPS--> ngrok TLS edge --> nginx (Basic auth + CSP + limits)
#                                              --> dist/ static files
#
#   * credentials are generated per run and deleted on shutdown
#   * only 127.0.0.1 is published; nothing on the LAN/host is exposed
#   * auto-shutdown after AUTO_SHUTDOWN_MINUTES (default 5)
#   * Ctrl+C tears everything down immediately
#
# Usage:
#   deploy/scripts/serve-secure.sh [DIST_DIR]
#
# DIST_DIR resolution order: $1 > $DIST_DIR > <repo>/dist
# Examples:
#   deploy/scripts/serve-secure.sh
#   deploy/scripts/serve-secure.sh /hermes/data/.../minecraft-webapp/dist
# ---------------------------------------------------------------------------
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPLOY_DIR="$ROOT/deploy"
DIST_DIR="${1:-${DIST_DIR:-$ROOT/dist}}"
AUTO_SHUTDOWN_MINUTES="${AUTO_SHUTDOWN_MINUTES:-5}"

log()  { printf '%s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# --- preflight --------------------------------------------------------------
command -v docker >/dev/null 2>&1 || fail "docker is not installed"
docker compose version >/dev/null 2>&1 || fail "docker compose plugin is missing"
command -v openssl >/dev/null 2>&1 || fail "openssl is required (htpasswd hashing)"
command -v curl >/dev/null 2>&1 || fail "curl is required (health checks)"

[[ -d "$DIST_DIR" ]] && DIST_DIR="$(cd -- "$DIST_DIR" && pwd)" || fail "dist directory not found: $DIST_DIR"
[[ -f "$DIST_DIR/index.html" ]] || fail "no index.html in $DIST_DIR - run 'npm run build' first"
DIST_DIR="$(cd -- "$DIST_DIR" && pwd)"
export DIST_DIR

# Optional deploy/.env (NGROK_AUTHTOKEN, MINECRAFT_AUTH_USER, ...)
if [[ -f "$DEPLOY_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$DEPLOY_DIR/.env"
  set +a
fi

AUTH_USER="${MINECRAFT_AUTH_USER:-abgh}"
PASS="${MINECRAFT_AUTH_PASS:-}"
GENERATED_PASS=""
if [[ -z "$PASS" ]]; then
  PASS="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
  GENERATED_PASS="yes"
fi

# --- per-run credentials ----------------------------------------------------
umask 077
HASH="$(openssl passwd -apr1 "$PASS")"
printf '%s:%s\n' "$AUTH_USER" "$HASH" > "$DEPLOY_DIR/.htpasswd"
log "credentials written: deploy/.htpasswd ($AUTH_USER)"

compose() { ( cd "$DEPLOY_DIR" && docker compose "$@" ); }

cleanup() {
  trap - INT TERM
  log ""
  log "shutting down: nginx + ngrok..."
  compose down --remove-orphans >/dev/null 2>&1 || true
  rm -f "$DEPLOY_DIR/.htpasswd"
  log "tunnel closed, containers removed, credentials deleted. bye."
  exit 0
}
trap cleanup INT TERM

# --- start the stack --------------------------------------------------------
if [[ -n "${NGROK_AUTHTOKEN:-}" ]]; then
  log "starting nginx + ngrok..."
  compose up -d --quiet-pull 2>/dev/null || compose up -d || fail "docker compose up failed"
else
  log "NGROK_AUTHTOKEN not set - starting nginx only (no public tunnel)"
  compose up -d web --quiet-pull 2>/dev/null || compose up -d web || fail "docker compose up failed"
fi

# --- verify: auth enforced, bundle served -----------------------------------
auth_code=""
for _ in $(seq 1 40); do
  auth_code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8081/ || true)"
  [[ "$auth_code" == "401" ]] && break
  sleep 0.25
done
[[ "$auth_code" == "401" ]] || fail "nginx is not enforcing auth (last HTTP $auth_code). Logs: docker compose -f deploy/docker-compose.yml logs web"

ok_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$AUTH_USER:$PASS" http://127.0.0.1:8081/ || true)"
[[ "$ok_code" == "200" ]] || fail "credential check failed (HTTP $ok_code)"

ASSET_PATH="$(grep -oE '\./assets/[A-Za-z0-9._-]+\.js' "$DIST_DIR/index.html" | head -1 || true)"
if [[ -n "$ASSET_PATH" ]]; then
  asset_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$AUTH_USER:$PASS" "http://127.0.0.1:8081/${ASSET_PATH#./}" || true)"
  [[ "$asset_code" == "200" ]] || fail "game bundle not served (${ASSET_PATH#./}: HTTP $asset_code)"
  log "verified: anonymous=401, authed=200, bundle=200"
else
  log "verified: anonymous=401, authed=200"
fi

# --- discover the public URL ------------------------------------------------
PUBLIC_URL=""
if [[ -n "${NGROK_AUTHTOKEN:-}" ]]; then
  for _ in $(seq 1 60); do
    PUBLIC_URL="$(curl -s http://127.0.0.1:4040/api/tunnels | grep -oE 'https://[^"]+' | head -1 || true)"
    [[ -n "$PUBLIC_URL" ]] && break
    sleep 0.5
  done
fi

PASS_NOTE=""
[[ -n "$GENERATED_PASS" ]] && PASS_NOTE="  (generated for this run)"

cat <<BANNER

====================================================================
  Voxel Sandbox is live
====================================================================
  Public URL : ${PUBLIC_URL:-<none - set NGROK_AUTHTOKEN in deploy/.env>}
  Username   : $AUTH_USER
  Password   : $PASS
$PASS_NOTE
  Local      : http://127.0.0.1:8081  (Basic auth required)
  Dashboard  : http://127.0.0.1:4040  (ngrok requests)
  Lifetime   : ${AUTO_SHUTDOWN_MINUTES} minute(s), then auto-shutdown
  Stop now   : Ctrl+C
====================================================================
BANNER

# --- auto-shutdown ----------------------------------------------------------
( sleep $((AUTO_SHUTDOWN_MINUTES * 60)); log ""; log "${AUTO_SHUTDOWN_MINUTES} min elapsed - shutting down."; cleanup ) &
TIMER_PID=$!

while kill -0 "$TIMER_PID" 2>/dev/null; do
  wait "$TIMER_PID" 2>/dev/null || true
done
