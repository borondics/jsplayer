#!/usr/bin/env bash
# Podplayer: create the git repo, push it to GitHub, turn on GitHub Pages and wait
# until the site is live. Safe to run again: it then just publishes your changes.
#
# Needs: git, GitHub CLI (https://cli.github.com). Optional: Node.js + Perl (for --with-worker).
#
# Usage: ./deploy.sh [options]
#   -n, --name NAME     repository name (default: this folder's name)
#       --user-site     use the USERNAME.github.io repository (site at https://USERNAME.github.io/)
#       --private       private repository (GitHub Pages on private repos needs a paid plan)
#       --with-worker   also deploy the Cloudflare CORS proxy (worker/) and point the app at it
#   -m, --message MSG   commit message (default: "Deploy Podplayer <date>")
#   -h, --help          show this help

set -euo pipefail

REPO_NAME=""
VISIBILITY="public"
USER_SITE=0
WITH_WORKER=0
BRANCH="main"
MESSAGE="Deploy Podplayer $(date '+%Y-%m-%d %H:%M')"

while [[ $# -gt 0 ]]; do
  case "$1" in
    -n|--name) REPO_NAME="${2:?missing name}"; shift 2 ;;
    --user-site) USER_SITE=1; shift ;;
    --private) VISIBILITY="private"; shift ;;
    --with-worker) WITH_WORKER=1; shift ;;
    -m|--message) MESSAGE="${2:?missing message}"; shift 2 ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
  esac
done

say()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m  %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m  %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✘\033[0m  %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed. $2"; }

cd "$(dirname "$0")"
# Default repository name: the project folder's name, cleaned to GitHub's allowed characters.
if [[ -z "$REPO_NAME" ]]; then
  REPO_NAME="$(basename "$(pwd -P)" | sed -E 's/[^A-Za-z0-9._-]+/-/g; s/^-+|-+$//g')"
  [[ -n "$REPO_NAME" ]] || REPO_NAME="podplayer"
fi
[[ -f index.html && -f sw.js ]] || die "Run this script from the Podplayer folder (index.html not found)."

# ---------- 1. Tools and login ----------
need git "Install it from https://git-scm.com/downloads"
need gh  "Install the GitHub CLI from https://cli.github.com (macOS: brew install gh)"

if ! gh auth status >/dev/null 2>&1; then
  say "Logging in to GitHub (a browser window will open)…"
  gh auth login --hostname github.com --git-protocol https --web
fi
gh auth setup-git >/dev/null 2>&1 || true

OWNER="$(gh api user --jq .login)"
[[ -n "$OWNER" ]] || die "Could not read your GitHub username."
[[ $USER_SITE == 1 ]] && REPO_NAME="${OWNER}.github.io"
FULL="${OWNER}/${REPO_NAME}"
ORIGIN_URL="https://${OWNER}.github.io"
ok "GitHub user: ${OWNER} → repository ${FULL}"

# ---------- 2. Optional: Cloudflare Worker proxy ----------
if [[ $WITH_WORKER == 1 ]]; then
  say "Setting up the Cloudflare proxy (worker/setup.sh)…"
  if ! bash worker/setup.sh --origin "$ORIGIN_URL"; then
    warn "Proxy setup failed; continuing without it. Run worker/setup.sh later, then ./deploy.sh again."
  fi
fi

# ---------- 3. Local git repository ----------
touch .nojekyll # serve files as-is (no Jekyll processing)
[[ -f .gitignore ]] || printf '.DS_Store\nnode_modules/\nworker/.wrangler/\n*.log\n' > .gitignore

if [[ ! -d .git ]]; then
  say "Creating local git repository…"
  git init -q
  git checkout -q -b "$BRANCH" 2>/dev/null || git branch -M "$BRANCH"
fi
# Current branch (works before the first commit too); stay on it if you use another name.
CURRENT_BRANCH="$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
[[ -n "$CURRENT_BRANCH" ]] && BRANCH="$CURRENT_BRANCH"

# Commit identity: reuse yours if set, otherwise your GitHub noreply address.
if [[ -z "$(git config user.name || true)" ]]; then
  git config user.name "$(gh api user --jq '.name // .login')"
fi
if [[ -z "$(git config user.email || true)" ]]; then
  git config user.email "$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')"
fi

git add -A
if git diff --cached --quiet; then
  ok "No changes to commit."
else
  git commit -q -m "$MESSAGE"
  ok "Committed: $MESSAGE"
fi
git rev-parse HEAD >/dev/null 2>&1 || die "Nothing to publish (empty repository)."

# ---------- 4. GitHub repository + push ----------
if gh repo view "$FULL" >/dev/null 2>&1; then
  say "Repository ${FULL} exists; pushing changes…"
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "https://github.com/${FULL}.git"
  else
    git remote add origin "https://github.com/${FULL}.git"
  fi
  git push -u origin "$BRANCH"
else
  say "Creating ${VISIBILITY} repository ${FULL} and pushing…"
  git remote remove origin >/dev/null 2>&1 || true
  gh repo create "$FULL" "--${VISIBILITY}" --source . --remote origin --push \
    --description "Podplayer: a private podcast and media player that runs in the browser"
fi
ok "Code is on https://github.com/${FULL}"

# ---------- 5. GitHub Pages ----------
if gh api "repos/${FULL}/pages" >/dev/null 2>&1; then
  ok "GitHub Pages already enabled."
else
  say "Enabling GitHub Pages (branch ${BRANCH}, folder /)…"
  if ! gh api -X POST "repos/${FULL}/pages" -f "source[branch]=${BRANCH}" -f "source[path]=/" >/dev/null; then
    [[ "$VISIBILITY" == "private" ]] && die "Could not enable Pages. Pages for private repositories needs a paid GitHub plan; rerun without --private."
    die "Could not enable GitHub Pages. Enable it manually: Settings → Pages → Deploy from a branch → ${BRANCH} / (root)."
  fi
fi

# Ask for a fresh build (needed when re-running without changes) and wait for it.
gh api -X POST "repos/${FULL}/pages/builds" >/dev/null 2>&1 || true
say "Waiting for the site to build (usually under a minute)…"
STATUS="unknown"
for _ in $(seq 1 60); do
  STATUS="$(gh api "repos/${FULL}/pages/builds/latest" --jq .status 2>/dev/null || echo pending)"
  case "$STATUS" in
    built) break ;;
    errored) die "GitHub Pages build failed. See https://github.com/${FULL}/actions" ;;
  esac
  sleep 5
done

SITE_URL="$(gh api "repos/${FULL}/pages" --jq .html_url 2>/dev/null || echo "${ORIGIN_URL}/${REPO_NAME}/")"
if [[ "$STATUS" == "built" ]]; then
  ok "Deployed! Open ${SITE_URL}"
else
  warn "Still building (status: ${STATUS}). It should appear shortly at ${SITE_URL}"
fi
if [[ $WITH_WORKER == 0 ]] && ! grep -q "proxyUrl: 'https" js/config.js; then
  echo "   Tip: many podcast feeds need the free CORS proxy. Run again with --with-worker to set it up."
fi
