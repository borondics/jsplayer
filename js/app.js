// Composition root: builds every module and wires them together.
// To swap a part (storage, search, player…), change the factory used here.

import { config } from './config.js';
import { Emitter } from './core/events.js';
import { createStore } from './core/store.js';
import { createStorage } from './storage/index.js';
import { createFetcher } from './feeds/fetcher.js';
import { createFeedCache } from './feeds/feed-cache.js';
import { createSearch } from './search/index.js';
import { createLibrary } from './services/library.js';
import { createFolders } from './services/folders.js';
import { createPlayer } from './player/player.js';
import { createPlayback } from './services/playback.js';
import { createChapters } from './services/chapters.js';
import { createDownloads } from './downloads/downloads.js';
import { mountPlayerBar } from './ui/player-bar.js';
import { createShortcuts } from './ui/shortcuts.js';
import { animateDetails, removeAnimated } from './ui/animate.js';
import { createVideoDock } from './ui/video-dock.js';
import { createMusicLibrary } from './music/music-library.js';
import { createMediaPlayer } from './music/media-player.js';
import { parseRoute } from './ui/router.js';
import { h, icon } from './ui/dom.js';
import { spinner, empty } from './ui/components.js';

import { homeView } from './views/home.js';
import { podcastView } from './views/podcast.js';
import { episodeView } from './views/episode.js';
import { searchView } from './views/search.js';
import { queueView } from './views/queue.js';
import { downloadsView } from './views/downloads.js';
import { settingsView } from './views/settings.js';
import { mediaView } from './views/media.js';

const VIEWS = {
  home: homeView, podcast: podcastView, episode: episodeView, search: searchView,
  queue: queueView, downloads: downloadsView, settings: settingsView, media: mediaView,
};

async function main() {
  const bus = new Emitter();
  const storage = createStorage(config);
  const store = createStore({ storage, config, bus });
  await store.init();

  const getProxy = () => store.state.set.proxy || '';
  const fetcher = createFetcher({ getProxy });
  const feedCache = createFeedCache();
  const library = createLibrary({ store, fetcher, feedCache, bus, config });
  const folders = createFolders({ store });
  folders.repair();
  bus.on('state:replaced', () => folders.repair());
  const search = createSearch({ fetcher, store });
  const videoDock = createVideoDock({ bus });
  const player = createPlayer({ bus, mount: videoDock.mount });
  videoDock.connect(player);
  const playback = createPlayback({ store, player, library, bus });
  const chapters = createChapters({ bus, player, fetcher });
  const downloads = createDownloads({ bus, getProxy });
  const mediaLib = createMusicLibrary({ bus, store });
  const media = createMediaPlayer({ player, bus, store, lib: mediaLib });
  await downloads.init();

  const toastBox = document.getElementById('toasts');
  const toast = (msg, ms = 4500) => {
    const t = h('div', { class: 'toast', role: 'status' }, msg);
    toastBox.append(t);
    setTimeout(() => removeAnimated(t), ms);
  };
  bus.on('toast', toast);
  bus.on('player:error', (e) => toast(e.message));
  if (!storage.available()) {
    toast(`Your browser is blocking ${storage.kind === 'cookie' ? 'cookies' : 'site data'} for ${location.host}, so your library and settings won't be saved. Allow them for this site to keep your data.`);
  } else if (!window.isSecureContext) {
    toast(`Opened over plain http from ${location.host}, so offline features (downloads, offline feeds) are off. Use http://localhost or https for those.`);
  }
  // DuckDuckGo's Fire button erases site data, which is where the library lives.
  if (/DuckDuckGo\//.test(navigator.userAgent) && !store.state.set.ddgTip) {
    toast('DuckDuckGo tip: open the ⋮ menu and choose "Fireproof Site", or the Fire button will also erase your jsplayer library.', 10000);
    store.update((s) => { s.set.ddgTip = true; }, 'settings:changed');
  }
  bus.on('storage:full', () => toast('Storage is full, so new changes won\'t be kept after you close the app. Remove some subscriptions, or switch storage to "local" in config.js.'));

  animateDetails();
  const shortcuts = createShortcuts({ helpKey: config.shortcuts?.help || '?' });
  const ctx = { config, bus, shortcuts, store, fetcher, feedCache, library, folders, search, player, playback, chapters, downloads, mediaLib, media, videoDock, toast, state: {} };
  window.jsplayer = ctx; // handy for debugging in the console

  // Headphone/lock-screen next/previous: jump between sections when the episode has them.
  player.bindMediaKeys({
    next: () => (player.episode?.kind ? media.next() : chapters.has() ? chapters.next() : playback.next()),
    prev: () => (player.episode?.kind ? media.prev() : chapters.has() ? chapters.prev() : player.seek(0)),
    skipBack: () => store.state.set.skipB,
    skipForward: () => store.state.set.skipF,
  });
  mountPlayerBar(document.getElementById('player'), ctx);

  // ----- view rendering -----
  const main = document.getElementById('view');
  let renderToken = 0;
  let unsubs = [];
  let cleanups = []; // views register teardown (e.g. bus listeners) via ctx.onCleanup

  async function render({ keepScroll = false } = {}) {
    const token = ++renderToken;
    const { name, params } = parseRoute();
    const view = VIEWS[name] || null;
    const scroll = keepScroll ? scrollY : 0;

    for (const nav of document.querySelectorAll('.nav a')) nav.classList.toggle('active', nav.dataset.view === name);
    unsubs.forEach((u) => u()); unsubs = [];
    cleanups.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); cleanups = [];
    ctx.onCleanup = (fn) => { if (token === renderToken) cleanups.push(fn); else fn(); };

    if (!view) { main.replaceChildren(empty('Not found', 'That page does not exist.')); return; }
    if (!keepScroll) main.replaceChildren(spinner());
    let node;
    try { node = await view.render(ctx, params); } catch (e) { console.error(e); node = empty('Something went wrong', e.message); }
    if (token !== renderToken) return; // a newer render started
    if (!keepScroll && node instanceof Element) node.classList.add('view-enter'); // fade in on navigation only
    main.replaceChildren(node);
    document.title = view.title ? `${view.title} · ${config.appName}` : config.appName;
    if (keepScroll) scrollTo(0, scroll); else scrollTo(0, 0);

    let pending = false;
    const rerender = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; if (token === renderToken) render({ keepScroll: true }); });
    };
    const events = typeof view.events === 'function' ? view.events(params) : (view.events || []);
    unsubs = events.map((ev) => bus.on(ev, rerender));
  }

  // Live download percentages without re-rendering the whole view.
  bus.on('downloads:progress', ({ url, received, total }) => {
    for (const el of document.querySelectorAll('[data-dl]')) {
      if (el.dataset.dl === url) el.textContent = `Downloading ${total ? Math.round((received / total) * 100) + '%' : Math.round(received / 1048576) + ' MB'}`;
    }
  });

  // Navigation icons (labels stay in index.html; CSS shows icons on phone-sized screens).
  const NAV_ICONS = { home: 'home', search: 'search', queue: 'queue', media: 'music', downloads: 'download', settings: 'settings' };
  for (const a of document.querySelectorAll('.nav a')) if (NAV_ICONS[a.dataset.view]) a.prepend(icon(NAV_ICONS[a.dataset.view], 22));

  addEventListener('hashchange', () => render());
  await render();
  playback.restore();
  mediaLib.init().catch((e) => console.warn('media init failed', e));

  // Refresh feeds in the background once per session.
  if (navigator.onLine && store.state.subs.length) library.refreshAll().catch(() => {});

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  }
}

main().catch((e) => {
  console.error(e);
  document.getElementById('view').textContent = `Failed to start: ${e.message}`;
});
