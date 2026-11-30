// Service worker:
//  1. App shell: network-first (revalidated with the server, so updates show up on the
//     next load), falling back to the cache when offline or slow.
//  2. Downloaded episodes: served from the audio cache with HTTP Range support,
//     so <audio> can seek in offline files.
// Bump VERSION when you change the shell file list.

const VERSION = 'v7';
const SHELL_CACHE = `pp-shell-${VERSION}`;
const AUDIO_CACHE = 'pp-audio-v1'; // must match js/downloads/downloads.js

const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/config.js',
  'js/core/events.js', 'js/core/cache.js', 'js/core/store.js', 'js/core/util.js',
  'js/storage/index.js', 'js/storage/codec.js', 'js/storage/cookie-storage.js', 'js/storage/local-storage.js',
  'js/feeds/fetcher.js', 'js/feeds/parser.js', 'js/feeds/sanitize.js', 'js/feeds/feed-cache.js',
  'js/search/index.js', 'js/search/itunes.js', 'js/search/podcastindex.js',
  'js/services/library.js', 'js/services/playback.js', 'js/services/folders.js', 'js/services/chapters.js',
  'js/player/player.js', 'js/core/idb.js',
  'js/music/folder-access.js', 'js/music/scanner.js', 'js/music/tags.js', 'js/music/music-library.js', 'js/music/media-player.js',
  'js/ui/video-dock.js', 'js/views/media.js', 'js/downloads/downloads.js', 'js/opml/opml.js',
  'js/ui/dom.js', 'js/ui/format.js', 'js/ui/router.js', 'js/ui/components.js', 'js/ui/player-bar.js',
  'js/ui/dialog.js', 'js/ui/shortcuts.js', 'js/ui/animate.js', 'js/ui/library-cards.js', 'js/ui/episode-player.js',
  'js/views/home.js', 'js/views/podcast.js', 'js/views/episode.js', 'js/views/search.js',
  'js/views/queue.js', 'js/views/downloads.js', 'js/views/settings.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // credentials: 'omit' keeps the cookie-stored user data off the wire.
    await cache.addAll(SHELL.map((u) => new Request(u, { credentials: 'omit', cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('pp-shell-') && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    event.respondWith(shell(event));
    return;
  }
  // Cross-origin: only intercept if we have this file downloaded.
  event.respondWith(offlineAudio(req));
});

const NETWORK_TIMEOUT_MS = 4000; // then fall back to the cached copy

async function shell(event) {
  const req = event.request;
  const cache = await caches.open(SHELL_CACHE);
  const key = req.mode === 'navigate' ? 'index.html' : req;
  // cache: 'no-cache' makes the browser check with the server (a cheap 304 when unchanged)
  // instead of reusing its own HTTP-cached copy, which can be stale for a long time when
  // the server sends no Cache-Control header (e.g. python -m http.server).
  const network = fetch(new Request(req.mode === 'navigate' ? 'index.html' : req.url, { credentials: 'omit', cache: 'no-cache' }))
    .then((res) => { if (res.ok) event.waitUntil(cache.put(key, res.clone())); return res; })
    .catch(() => null);
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  const res = await Promise.race([network, timeout]);
  if (res && res.ok) return res;
  const cached = await cache.match(key, { ignoreSearch: req.mode === 'navigate' });
  if (cached) return cached;
  return (await network) || res || new Response('Offline', { status: 503 });
}

async function offlineAudio(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(req.url, { ignoreVary: true });
  if (!cached) return fetch(req);
  return rangeResponse(req, cached);
}

async function rangeResponse(req, cached) {
  const blob = await cached.blob();
  const type = cached.headers.get('Content-Type') || 'audio/mpeg';
  const size = blob.size;
  const range = req.headers.get('Range');
  if (!range) {
    return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  }
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start, end;
  if (!m) { start = 0; end = size - 1; }
  else if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1] || 0); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const part = blob.slice(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: {
      'Content-Type': type, 'Content-Length': String(part.size), 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`,
    },
  });
}
