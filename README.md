# jsplayer

A private media player (podcasts, plus your own music and videos) that runs entirely in your browser. It's a static site (plain JavaScript modules, no build step) that you can host on GitHub Pages and install as an app on your phone or desktop.

- Search (Apple Podcasts directory, or Podcast Index through the worker) or paste any RSS URL
- Library of podcast cards organised in nested folders. Double-click (or double-tap) a folder to open it; the "Up" card goes back one level. Drag cards onto a folder or the Up card to move them, or use the ⋯ menu on touch screens.
- Each podcast's episodes listed one per line. An episode's page shows its description and a full player.
- Sections (chapters): previous/next section buttons, section markers on the seek bar and a clickable list. Chapters come from Podcasting 2.0 `podcast:chapters` JSON or Podlove `psc:chapters` in the feed. Headphone and lock-screen next/previous buttons also jump between sections.
- Transcript links
- **Media tab: your own songs and videos.** Pick a folder; the app scans it (subfolders too), reads titles, artists, albums, track numbers and cover art (MP3/ID3, FLAC, Ogg/Opus, M4A), and makes thumbnails for videos (MP4, M4V, MOV, WebM, and MKV where the browser can play it). Browse by Albums, Artists, Songs, Videos or Folders. Shuffle and repeat. Videos open on a watch page (fullscreen and picture-in-picture) and keep playing in a small floating window while you browse. Nothing is uploaded.
- Queue (nothing plays next unless you queue it), resume where you stopped, mark played
- Speed control, sleep timer, skip buttons, lock-screen and headphone controls (Media Session API)
- Keyboard: **?** lists all shortcuts, Space play/pause, ←/→ skip, **P** hides or shows the player bar (remembered). Keys are set in `js/config.js` → `shortcuts`
- Gentle animations (player bar, expanding sections, dialogs, notices); off when the system asks for reduced motion
- Works on phones (tested as Android with DuckDuckGo, and with Firefox): bottom navigation with icons, finger-sized buttons, single tap to open folders, a "Player" button to bring back a hidden player bar. In DuckDuckGo, use "Fireproof Site" so the Fire button doesn't erase your library
- Offline downloads (Cache API, and seeking works offline)
- OPML import/export and full JSON backup and restore
- **User data stored in first-party cookies on your device.** There's no account and no server-side database.

## Deploy with one command

The scripts create the local git repository, create the GitHub repository (named after this folder), push, turn on GitHub Pages and wait until the site is live. Run them again any time to publish your changes.

**You need:** [git](https://git-scm.com/downloads) and the [GitHub CLI](https://cli.github.com) (`brew install gh` / `winget install GitHub.cli`). For the proxy, you also need [Node.js](https://nodejs.org) and a free Cloudflare account. The scripts open your browser to log in when needed.

macOS / Linux:

```sh
./deploy.sh                 # repo named after this folder, public, GitHub Pages on
./deploy.sh --with-worker   # also set up the Cloudflare proxy first (recommended)
./deploy.sh --user-site     # publish as https://USERNAME.github.io/ instead
./deploy.sh --help
```

Windows (PowerShell):

```powershell
.\deploy.ps1
.\deploy.ps1 -WithWorker
# if scripts are blocked:
powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -WithWorker
```

The site appears at `https://USERNAME.github.io/FOLDER-NAME/`. Install it from the browser menu: **Install app** on Android or desktop, or **Share → Add to Home Screen** on iOS.

Local testing: run `python3 -m http.server 8000` in this folder and open http://localhost:8000. Use `localhost` rather than an IP address: browsers only allow offline downloads, the offline feed cache and the service worker on `https` or `localhost`. The app still runs over plain `http` from another address (e.g. testing on your phone at `http://192.168.x.x:8000`), just without those features. The app also needs cookies allowed for the site; it warns you if they are blocked. After changing files, a normal reload picks them up (the service worker checks the server first and only uses its cached copy offline).

Automated tests: `python3 tests/run.py` (or `--offline` to skip the ones that search and load a real feed). They drive headless Google Chrome and need `pip install websocket-client`; set `CHROME=/path/to/chrome` if Chrome isn't in the usual macOS place. Screenshots land in `tests/out/`.

## Cloudflare proxy (CORS) setup

Browsers can only read a feed if the podcast host allows it (CORS), and many don't. The app tries a direct request first and falls back to your proxy, a small Cloudflare Worker in `worker/` (the free plan is plenty).

```sh
worker/setup.sh                    # macOS / Linux
worker/setup.sh --podcast-index    # also store Podcast Index API keys (free at api.podcastindex.org)
worker/setup.sh --allow-localhost  # also allow http://localhost:8000 for local testing
```

```powershell
.\worker\setup.ps1 -PodcastIndex -AllowLocalhost    # Windows
```

The setup script:

1. logs you in to Cloudflare;
2. limits the proxy to web pages on your site (`ALLOWED_ORIGINS` in `worker/wrangler.toml`, detected from your GitHub account). This stops other websites using it from visitors' browsers, but it isn't a password: a script outside a browser can send a fake `Origin` header;
3. deploys the worker;
4. optionally stores the Podcast Index keys as encrypted secrets;
5. checks `/health`;
6. writes the proxy URL into `js/config.js`.

Then run the deploy script again, so the published app uses the proxy by default. You can also paste the URL into the app under **Settings → CORS proxy**.

`deploy.sh --with-worker` does both in one go.

## Where the data lives

| What | Where | Notes |
|---|---|---|
| Subscriptions, folders, positions, queue, settings | Cookies `pp_state_*` | Compressed (deflate and base64url), split into chunks of ≤3.8 KB, scoped to the app's path, `SameSite=Strict; Secure`, renewed on every save (browsers cap cookie lifetime at about 400 days) |
| Feed contents | Cache API `pp-feeds-v1` | Re-fetchable, not user data |
| Downloaded audio | Cache API `pp-audio-v1` | Served by `sw.js` with Range support |
| Media folder name, shuffle/repeat | Cookie (`state.music`) | |
| Media folder access handle, song index, cover art and thumbnails | IndexedDB `jsplayer` | A folder *handle* can't be stored in a cookie, and browsers never expose real paths |

Things to know about cookies:

- **Size.** The compressed state is capped at `cookie.maxBytes` (6,000 characters by default), which holds roughly 100+ subscriptions plus a few hundred playback positions. When it's full, the oldest positions are pruned first. Cookies travel with every request to your site, so keep the cap below about 8 KB. The service worker fetches app files with `credentials: 'omit'`, so after the first visit your data isn't sent to GitHub.
- **Per browser.** Data stays in the browser it was created in. Use **Settings → Back up everything / Restore backup**, or OPML, to move between devices.
- **Clearing cookies deletes your library.** Keep a backup.
- To store data in localStorage instead (about 5 MB, never sent anywhere), set `storage: 'local'` in `js/config.js`.

## Media folder: browser support

- **Chrome, Edge, Opera on desktop (File System Access API):** pick the folder once. On later visits the library appears straight away. The browser may ask "Allow access?" again after a restart (one click). Choosing "Allow on every visit" in Chrome removes even that.
- **Firefox, Safari, Android, iPhone:** these can't remember folders. Pick the folder (or files on iPhone) each session. The song index is still cached, so re-reading is fast.
- Rescan with the ↻ button after adding music. Only new or changed files are re-read.

## Architecture

Every part is a small module created by a factory function. `js/app.js` is the only place that wires them together, so to replace a part you change a single line there.

```
index.html, css/app.css, sw.js, manifest.webmanifest
js/
  app.js                 composition root: builds and connects every module
  config.js              defaults (proxy, search provider, storage backend, cookie budget)
  core/
    events.js            event bus (modules communicate through events, not imports)
    store.js             user state, debounced saving, pruning when over budget
    util.js              hashing, debounce, concurrency helper
  storage/               adapters share one interface: available() / load(key) / save(key, obj) / clear(key)
    cookie-storage.js    chunked, compressed cookies (default)
    local-storage.js     localStorage alternative
    codec.js             JSON → deflate → base64url
    index.js             picks the adapter from config.storage
  feeds/
    fetcher.js           direct fetch with CORS-proxy fallback
    parser.js            RSS, iTunes and Podcasting 2.0 tags → { podcast, episodes }
    sanitize.js          allowlist HTML sanitizer for show notes (never uses innerHTML)
    feed-cache.js        parsed feeds in memory and Cache API
  search/                provider registry: { id, label, search(term, ctx) }
    itunes.js, podcastindex.js, index.js
  services/
    library.js           subscriptions, feed loading and refresh
    folders.js           nested folders: create, rename, move, delete (contents move up)
    chapters.js          sections of the playing episode; next/previous section
    playback.js          queue, saved progress, connects player and store
  player/player.js       <audio> + Media Session; no knowledge of storage
  downloads/downloads.js offline audio in the Cache API
  opml/opml.js           OPML and JSON backup
  core/idb.js            tiny IndexedDB key-value helper
  music/
    folder-access.js     pick/remember the folder (File System Access API) or fallback picker
    scanner.js           finds audio/video files recursively
    tags.js              tag reader: ID3v2/v1, FLAC, Ogg Vorbis/Opus, MP4 (no libraries)
    music-library.js     songs/videos, albums/artists/folders, covers, video thumbnails
    media-player.js      queue for local items: next/prev, shuffle, repeat
  ui/                    DOM helpers, router, shared components, player bar,
                         library-cards.js (podcast/folder/up cards, drag-and-drop),
                         episode-player.js (full player on the episode page), dialog.js,
                         video-dock.js (moves the shared video element: watch page / floating)
  views/                 one module per screen: { title, events, render(ctx, params) }
worker/                  Cloudflare Worker (worker.js, wrangler.toml) + setup.sh / setup.ps1
deploy.sh, deploy.ps1    create repo, push, enable GitHub Pages, wait until live
```

How to change common parts:

- **Storage:** add `storage/your-adapter.js` with the same three methods and register it in `storage/index.js`. A sync adapter (gPodder API, WebDAV) could go here.
- **Search:** add a provider in `search/` and list it in `search/index.js`. It appears in Settings automatically.
- **New screen:** add `views/x.js` and register it in `VIEWS` in `app.js`. It's reachable at `#/x`.
- **Look:** the theme colours are CSS variables at the top of `css/app.css`.
- **App shell files:** if you add or rename files, update the `SHELL` list in `sw.js` and bump `VERSION`.

## Security notes

- Show notes are untrusted HTML. They're rebuilt through an allowlist sanitizer, and scripts, iframes, images and event handlers are dropped.
- A Content-Security-Policy in `index.html` allows scripts only from your own site.
- The worker only proxies http(s) URLs and, once `ALLOWED_ORIGINS` is set, only for your site.
