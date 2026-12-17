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
#   * Ctrl+C / SIGTERM / any failure tears everything down (EXIT trap)
#
# Usage:
#   deploy/scripts/serve-secure.sh [DIST_DIR]
#
# Configuration precedence (highest first):
#   CLI argument > environment variable > deploy/.env > built-in default
# Applies to DIST_DIR and to NGROK_AUTHTOKEN, MINECRAFT_AUTH_USER,
# MINECRAFT_AUTH_PASS and AUTO_SHUTDOWN_MINUTES. deploy/.env is parsed as
# literal KEY=value lines (whitelisted keys only) - it is never sourced or
# evaluated as shell, and values get no quoting/expansion treatment beyond
# stripping one pair of surrounding quotes.
# ---------------------------------------------------------------------------
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPLOY_DIR="$ROOT/deploy"
CLI_DIST_DIR="${1:-}"

log()  { printf '%s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

compose() { ( cd "$DEPLOY_DIR" && docker compose "$@" ); }

# --- teardown: one idempotent path for EXIT / INT / TERM / timer -----------
STACK_STARTED=""
TIMER_PID=""
CLEANED=""
cleanup() {
  local rc=$?
  [[ -n "$CLEANED" ]] && exit "$rc"
  CLEANED="yes"
  trap - EXIT INT TERM USR1
  if [[ -n "$TIMER_PID" ]]; then
    kill "$TIMER_PID" 2>/dev/null || true
  fi
  if [[ -n "$STACK_STARTED" ]]; then
    log ""
    log "shutting down: nginx + ngrok..."
    compose down --remove-orphans >/dev/null 2>&1 || true
    log "tunnel closed, containers removed, credentials deleted. bye."
  fi
  rm -f "$DEPLOY_DIR/.htpasswd"
  exit "$rc"
}
# Installed before credentials are written or compose starts, so a failure
# at any later step (auth check, bundle check, tunnel check) cannot leak
# running containers or a live .htpasswd. INT/TERM/USR1 just pick the exit
# code; the EXIT trap does the actual teardown exactly once.
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 0' USR1   # auto-shutdown timer (normal, successful end)

# --- parse deploy/.env safely (no source/eval, whitelist only) -------------
# Environment variables already set (non-empty) win over .env values.
load_env_file() {
  local file="$1" line key value
  [[ -f "$file" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"                       # tolerate CRLF
    [[ "$line" =~ ^[[:space:]]*($|#) ]] && continue
    [[ "$line" == *=* ]] || { log "ignoring malformed .env line (no '=')"; continue; }
    key="${line%%=*}"
    value="${line#*=}"
    key="${key//[[:space:]]/}"
    # Strip one pair of surrounding quotes; everything else is literal.
    if [[ ${#value} -ge 2 ]]; then
      if [[ "$value" == \"*\" || "$value" == \'*\' ]]; then
        value="${value:1:${#value}-2}"
      fi
    fi
    case "$key" in
      NGROK_AUTHTOKEN|MINECRAFT_AUTH_USER|MINECRAFT_AUTH_PASS|AUTO_SHUTDOWN_MINUTES|DIST_DIR)
        if [[ -z "${!key:-}" ]]; then
          export "$key=$value"
        fi
        ;;
      *)
        log "ignoring unknown .env key: $key"
        ;;
    esac
  done < "$file"
}
load_env_file "$DEPLOY_DIR/.env"

# --- resolve + validate configuration ---------------------------------------
DIST_DIR="${CLI_DIST_DIR:-${DIST_DIR:-$ROOT/dist}}"
AUTO_SHUTDOWN_MINUTES="${AUTO_SHUTDOWN_MINUTES:-5}"
AUTH_USER="${MINECRAFT_AUTH_USER:-abgh}"
PASS="${MINECRAFT_AUTH_PASS:-}"
# The password must not ride along in the environment of child processes
# (compose, curl): only this shell needs it, in a non-exported variable.
unset MINECRAFT_AUTH_PASS

if [[ ! "$AUTO_SHUTDOWN_MINUTES" =~ ^[0-9]+$ ]] || (( AUTO_SHUTDOWN_MINUTES < 1 || AUTO_SHUTDOWN_MINUTES > 1440 )); then
  fail "AUTO_SHUTDOWN_MINUTES must be an integer in 1..1440 (got: $AUTO_SHUTDOWN_MINUTES)"
fi
# ':' or whitespace would corrupt the htpasswd user:hash format.
if [[ ! "$AUTH_USER" =~ ^[A-Za-z0-9._-]+$ ]]; then
  fail "MINECRAFT_AUTH_USER must match [A-Za-z0-9._-]+ (got: $AUTH_USER)"
fi
if [[ "$PASS" == *$'\n'* || "$PASS" == *$'\r'* ]]; then
  fail "MINECRAFT_AUTH_PASS must not contain newlines"
fi

# --- preflight --------------------------------------------------------------
command -v docker >/dev/null 2>&1 || fail "docker is not installed"
docker compose version >/dev/null 2>&1 || fail "docker compose plugin is missing"
command -v openssl >/dev/null 2>&1 || fail "openssl is required (htpasswd hashing)"
command -v curl >/dev/null 2>&1 || fail "curl is required (health checks)"

[[ -d "$DIST_DIR" ]] || fail "dist directory not found: $DIST_DIR"
DIST_DIR="$(cd -- "$DIST_DIR" && pwd)"
[[ -f "$DIST_DIR/index.html" ]] || fail "no index.html in $DIST_DIR - run 'bun run build' first"
export DIST_DIR

# --- per-run credentials ----------------------------------------------------
GENERATED_PASS=""
if [[ -z "$PASS" ]]; then
  PASS="$(openssl rand -base64 30 | tr -d '/+=' | cut -c1-20)"
  GENERATED_PASS="yes"
fi

umask 077
# SHA-512-crypt ($6$), password fed via stdin so it never appears in argv
# (visible in `ps`). nginx verifies $6$ via the system crypt(). The old
# apr1 (iterated MD5) hash is gone. bcrypt would need htpasswd - not a
# dependency here; $6$ with a 20-char generated password is proportionate
# for a 5-minute demo.
HASH="$(printf '%s' "$PASS" | openssl passwd -6 -stdin)"
printf '%s:%s\n' "$AUTH_USER" "$HASH" > "$DEPLOY_DIR/.htpasswd"
log "credentials written: deploy/.htpasswd ($AUTH_USER, sha512-crypt)"

# Authenticated curl without the password in argv: credentials go through a
# curl config on stdin (-K -), with backslash/quote escaped for that syntax.
curl_auth() {
  local esc_user="${AUTH_USER//\\/\\\\}" esc_pass="${PASS//\\/\\\\}"
  esc_user="${esc_user//\"/\\\"}"
  esc_pass="${esc_pass//\"/\\\"}"
  printf 'user = "%s:%s"\n' "$esc_user" "$esc_pass" | curl -K - --max-time 5 -s "$@"
}
http_code() { curl --max-time 5 -s -o /dev/null -w '%{http_code}' "$@" || true; }
http_code_auth() { curl_auth -o /dev/null -w '%{http_code}' "$@" || true; }

# --- start the stack --------------------------------------------------------
STACK_STARTED="yes"
if [[ -n "${NGROK_AUTHTOKEN:-}" ]]; then
  log "starting nginx + ngrok..."
  compose up -d --quiet-pull 2>/dev/null || compose up -d || fail "docker compose up failed"
else
  log "NGROK_AUTHTOKEN not set - starting nginx only (no public tunnel)"
  compose up -d web --quiet-pull 2>/dev/null || compose up -d web || fail "docker compose up failed"
fi

# --- verify: auth enforced, bundle served, assets 404, headers present -----
CHECKS=()
auth_code=""
for _ in $(seq 1 40); do
  auth_code="$(http_code http://127.0.0.1:8081/)"
  [[ "$auth_code" == "401" ]] && break
  sleep 0.25
done
[[ "$auth_code" == "401" ]] || fail "nginx is not enforcing auth (last HTTP $auth_code). Logs: docker compose -f deploy/docker-compose.yml logs web"
CHECKS+=("anonymous=401")

ok_code="$(http_code_auth http://127.0.0.1:8081/)"
[[ "$ok_code" == "200" ]] || fail "credential check failed (HTTP $ok_code)"
CHECKS+=("authed=200")

# A missing hashed asset must 404, not fall back to index.html (which would
# mask a stale deploy behind a MIME-type console error).
missing_code="$(http_code_auth http://127.0.0.1:8081/assets/__definitely-missing__.js)"
[[ "$missing_code" == "404" ]] || fail "missing asset returned HTTP $missing_code, expected 404 (SPA fallback masking assets?)"
CHECKS+=("missing-asset=404")

headers="$(curl_auth -I http://127.0.0.1:8081/ || true)"
grep -qi '^content-security-policy:' <<<"$headers" || fail "CSP header missing from response"
grep -qi '^x-content-type-options: nosniff' <<<"$headers" || fail "X-Content-Type-Options header missing"
CHECKS+=("csp+nosniff headers")

ASSET_PATH="$(grep -oE '\./assets/[A-Za-z0-9._-]+\.js' "$DIST_DIR/index.html" | head -1 || true)"
if [[ -n "$ASSET_PATH" ]]; then
  asset_code="$(http_code_auth "http://127.0.0.1:8081/${ASSET_PATH#./}")"
  [[ "$asset_code" == "200" ]] || fail "game bundle not served (${ASSET_PATH#./}: HTTP $asset_code)"
  CHECKS+=("bundle=200")
  if [[ -f "$DIST_DIR/${ASSET_PATH#./}.gz" ]]; then
    encoding="$(curl_auth -I -H 'Accept-Encoding: gzip' "http://127.0.0.1:8081/${ASSET_PATH#./}" | grep -i '^content-encoding:' || true)"
    [[ "$encoding" == *gzip* ]] || fail "precompressed .gz exists but was not served (Content-Encoding: ${encoding:-none})"
    CHECKS+=("gzip-static")
  fi
fi
log "verified: ${CHECKS[*]}"

# --- discover + verify the public URL ---------------------------------------
# Only claim "live" once the tunnel URL exists AND answers through ngrok.
PUBLIC_URL=""
if [[ -n "${NGROK_AUTHTOKEN:-}" ]]; then
  for _ in $(seq 1 60); do
    PUBLIC_URL="$(curl --max-time 5 -s http://127.0.0.1:4040/api/tunnels | grep -oE 'https://[^"]+' | head -1 || true)"
    [[ -n "$PUBLIC_URL" ]] && break
    sleep 0.5
  done
  [[ -n "$PUBLIC_URL" ]] || fail "ngrok tunnel did not come up (no public URL from the agent API). Logs: docker compose -f deploy/docker-compose.yml logs tunnel"

  tunnel_code=""
  for _ in $(seq 1 20); do
    # ngrok-skip-browser-warning bypasses the free-tier interstitial page.
    tunnel_code="$(curl_auth --max-time 10 -o /dev/null -w '%{http_code}' \
      -H 'ngrok-skip-browser-warning: 1' "$PUBLIC_URL/" || true)"
    [[ "$tunnel_code" == "200" ]] && break
    sleep 0.5
  done
  [[ "$tunnel_code" == "200" ]] || fail "public URL $PUBLIC_URL did not answer 200 through the tunnel (last HTTP $tunnel_code)"
  log "verified through ngrok: $PUBLIC_URL = 200"
fi

PASS_NOTE=""
[[ -n "$GENERATED_PASS" ]] && PASS_NOTE="  (generated for this run)"

cat <<BANNER

====================================================================
  Voxel Sandbox is live
====================================================================
  Public URL : ${PUBLIC_URL:-<none - set NGROK_AUTHTOKEN in deploy/.env>}
  Username   : $AUTH_USER
  Password   : $PASS$PASS_NOTE
  Local      : http://127.0.0.1:8081  (Basic auth required)
  Dashboard  : http://127.0.0.1:4040  (ngrok inspector - NO auth of its
               own, loopback only; it can replay requests incl. the
               Authorization header, so treat it as sensitive)
  Lifetime   : ${AUTO_SHUTDOWN_MINUTES} minute(s), then auto-shutdown
  Stop now   : Ctrl+C
====================================================================
BANNER

# --- auto-shutdown ----------------------------------------------------------
# The timer signals the parent (USR1) so teardown runs through the single
# EXIT-trap path instead of a subshell copy of cleanup.
( sleep $((AUTO_SHUTDOWN_MINUTES * 60))
  log ""
  log "${AUTO_SHUTDOWN_MINUTES} min elapsed - shutting down."
  kill -USR1 $$ ) &
TIMER_PID=$!

while kill -0 "$TIMER_PID" 2>/dev/null; do
  wait "$TIMER_PID" 2>/dev/null || true
done
