#!/usr/bin/env bash
# Podplayer: set up the Cloudflare Worker CORS proxy (free plan is enough).
#
# What it does:
#   1. checks Node.js, logs you in to Cloudflare (browser) if needed
#   2. limits the proxy to your site's web pages (ALLOWED_ORIGINS in wrangler.toml)
#   3. deploys the worker
#   4. optionally stores Podcast Index API keys as encrypted secrets
#   5. tests the proxy and writes its URL into ../js/config.js
#
# Usage: worker/setup.sh [options]
#   --origin URL        site allowed to use the proxy, e.g. https://you.github.io
#                       (default: detected from the GitHub CLI or the git remote)
#   --allow-localhost   also allow http://localhost:8000 (for local testing)
#   --podcast-index     ask for Podcast Index API key + secret and store them
#   --name NAME         worker name (default: from wrangler.toml)
#   -h, --help          show this help

set -euo pipefail
cd "$(dirname "$0")"

ORIGIN=""; LOCALHOST=0; ASK_PI=0; NAME=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --origin) ORIGIN="${2:?missing URL}"; shift 2 ;;
    --allow-localhost) LOCALHOST=1; shift ;;
    --podcast-index) ASK_PI=1; shift ;;
    --name) NAME="${2:?missing name}"; shift 2 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
  esac
done

say()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m  %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m  %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✘\033[0m  %s\n' "$*" >&2; exit 1; }
# Replace with values passed through the environment, so slashes etc. are safe.
set_toml() { KEY="$1" VAL="$2" perl -0pi -e 's/^\Q$ENV{KEY}\E = .*$/$ENV{KEY} = "$ENV{VAL}"/m' wrangler.toml; }
set_js()   { KEY="$1" VAL="$2" perl -0pi -e "s/\Q\$ENV{KEY}\E: '[^']*'/\$ENV{KEY}: '\$ENV{VAL}'/" ../js/config.js; }

command -v node >/dev/null 2>&1 && command -v npx >/dev/null 2>&1 || die "Node.js is needed: install it from https://nodejs.org (then open a new terminal)."
command -v perl >/dev/null 2>&1 || die "Perl is needed to edit config files."
WRANGLER=(npx --yes wrangler@4)

# ---------- 1. Which site may use the proxy ----------
if [[ -z "$ORIGIN" ]] && command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  ORIGIN="https://$(gh api user --jq .login).github.io"
fi
if [[ -z "$ORIGIN" ]]; then
  REMOTE="$(git -C .. remote get-url origin 2>/dev/null || true)"
  if [[ "$REMOTE" =~ github\.com[:/]([^/]+)/ ]]; then ORIGIN="https://${BASH_REMATCH[1]}.github.io"; fi
fi
if [[ -z "$ORIGIN" ]]; then
  read -r -p "Your site's address (e.g. https://you.github.io): " ORIGIN
fi
ORIGIN="$(printf '%s' "$ORIGIN" | tr '[:upper:]' '[:lower:]' | sed -E 's#^(https?://[^/]+).*#\1#')"
[[ "$ORIGIN" =~ ^https?://[^/]+$ ]] || die "Not a valid origin: $ORIGIN"
ORIGINS="$ORIGIN"
[[ $LOCALHOST == 1 ]] && ORIGINS="$ORIGINS,http://localhost:8000"
set_toml ALLOWED_ORIGINS "$ORIGINS"
[[ -n "$NAME" ]] && set_toml name "$NAME"
ok "Proxy will accept requests from: $ORIGINS"

# ---------- 2. Cloudflare login ----------
if ! "${WRANGLER[@]}" whoami 2>/dev/null | grep -qiE "associated with|logged in with"; then
  say "Logging in to Cloudflare (a browser window will open; create a free account if you have none)…"
  "${WRANGLER[@]}" login
fi

# ---------- 3. Deploy ----------
say "Deploying the worker…"
LOG="$(mktemp)"
if ! "${WRANGLER[@]}" deploy 2>&1 | tee "$LOG"; then rm -f "$LOG"; die "Deploy failed (see above)."; fi
URL="$(grep -oE 'https://[A-Za-z0-9.-]+\.workers\.dev' "$LOG" | head -n1 || true)"
rm -f "$LOG"
if [[ -z "$URL" ]]; then
  warn "Couldn't read the worker address from the output."
  read -r -p "Paste the worker URL (https://….workers.dev): " URL
fi
URL="${URL%/}"
ok "Worker deployed: $URL"

# ---------- 4. Podcast Index keys (optional) ----------
if [[ $ASK_PI == 1 ]]; then
  echo "Get free keys at https://api.podcastindex.org (they're stored encrypted in Cloudflare, never in the app)."
  read -r -p "Podcast Index API key: " PI_KEY
  read -r -s -p "Podcast Index API secret: " PI_SECRET; echo
  printf '%s' "$PI_KEY" | "${WRANGLER[@]}" secret put PI_KEY >/dev/null
  printf '%s' "$PI_SECRET" | "${WRANGLER[@]}" secret put PI_SECRET >/dev/null
  ok "Podcast Index keys saved."
fi

# ---------- 5. Test and configure the app ----------
say "Testing the proxy (new workers can take a few seconds to appear)…"
HEALTH=""
for _ in $(seq 1 10); do
  HEALTH="$(curl -fsS -H "Origin: $ORIGIN" "$URL/health" 2>/dev/null || true)"
  [[ "$HEALTH" == *'"ok":true'* ]] && break
  sleep 3
done
if [[ "$HEALTH" == *'"ok":true'* ]]; then ok "Proxy responds: $HEALTH"; else warn "No answer from $URL/health yet; it may need a minute."; fi

if [[ -f ../js/config.js ]]; then
  set_js proxyUrl "$URL/?url="
  WHAT="proxy"
  if [[ $ASK_PI == 1 || "$HEALTH" == *'"podcastIndex":true'* ]]; then
    set_js podcastIndexEndpoint "$URL/search"
    set_js searchProvider "podcastindex"
    WHAT="proxy and Podcast Index search"
  fi
  ok "Updated js/config.js ($WHAT)."
fi
echo
echo "Proxy URL for Settings → CORS proxy:  $URL/?url="
echo "Redeploy the site (./deploy.sh) so the app uses it by default."
