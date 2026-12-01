// Media tab: local songs and videos from a folder on this device.
// Routes: #/media[/albums|songs|artists|videos|folders[/path]|album/<key>|artist/<name>|watch]
import { h, icon, iconButton, img } from '../ui/dom.js';
import { empty } from '../ui/components.js';
import { formatTime } from '../ui/format.js';
import { link, go } from '../ui/router.js';

const PAGE = 300;
const TABS = [['albums', 'Albums'], ['artists', 'Artists'], ['songs', 'Songs'], ['videos', 'Videos'], ['folders', 'Folders']];

// Loads images only when they scroll into view.
const io = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        e.target._load?.();
      }
    }, { rootMargin: '300px' })
  : null;

function lazyArt(loader, cls = 'art') {
  const el = img('', '', cls);
  el._load = () => loader().then((url) => { if (url) { el.classList.remove('art-missing'); el.src = url; } }).catch(() => {});
  if (io) io.observe(el); else el._load();
  return el;
}

function songLine(ctx, list, i, { showAlbum = true, number = false } = {}) {
  const { media, player } = ctx;
  const t = list[i];
  const cur = media.isCurrent(t);
  const playing = cur && player.playing;
  return h('div', {
    class: `episode episode-line track-line ${cur ? 'is-current' : ''}`,
    onclick: (e) => { if (!e.target.closest('a')) media.playOrToggle(list, i); },
  },
    h('button', { class: `play-chip ${playing ? 'is-playing' : ''}`, type: 'button', 'aria-label': playing ? 'Pause' : 'Play' },
      icon(playing ? 'pause' : 'play', 18)),
    number ? h('span', { class: 'track-no muted mono' }, t.track || '') : null,
    h('div', { class: 'track-text' },
      h('span', { class: 'line-title' }, t.title),
      showAlbum ? h('span', { class: 'muted small track-sub' }, `${t.artist} · ${t.album}`) : null),
    h('span', { class: 'muted small mono' }, t.duration ? formatTime(t.duration) : ''));
}

function pagedList(items, render) {
  const box = h('div', { class: 'episode-list' });
  let shown = 0;
  const more = h('button', { class: 'btn wide', type: 'button', onclick: () => add() }, 'Show more');
  const add = () => {
    box.append(...items.slice(shown, shown + PAGE).map((_, k) => render(shown + k)));
    shown = Math.min(items.length, shown + PAGE);
    more.hidden = shown >= items.length;
  };
  add();
  return h('div', null, box, more);
}

function playButtons(ctx, list) {
  const { media, store } = ctx;
  return h('div', { class: 'btn-row' },
    h('button', { class: 'btn primary', type: 'button', onclick: () => { if (media.shuffle) media.toggleShuffle(); media.playList(list, 0); } },
      icon('play', 18), 'Play'),
    h('button', {
      class: 'btn', type: 'button',
      onclick: () => { if (!store.state.music?.shuffle) media.toggleShuffle(); media.playList(list, Math.floor(Math.random() * list.length)); },
    }, 'Shuffle'));
}

// ---------- setup screens ----------
function setupScreen(ctx) {
  const { mediaLib: lib } = ctx;
  const run = (fn) => async () => { try { await fn(); } catch (e) { ctx.toast(e.message); } };

  if (lib.status === 'needs-permission') {
    return h('section', null, h('h1', null, 'Media'),
      h('div', { class: 'empty' },
        h('h3', null, `Reconnect to “${lib.folderName}”`),
        h('p', null, 'Your browser asks for permission again after a restart. Your library is remembered.'),
        h('div', { class: 'btn-row center' },
          h('button', { class: 'btn primary', type: 'button', onclick: run(() => lib.reconnect()) }, 'Allow access'),
          h('button', { class: 'btn', type: 'button', onclick: run(() => lib.chooseFolder()) }, 'Choose another folder'))));
  }

  return h('section', null, h('h1', null, 'Media'),
    h('div', { class: 'empty' },
      h('h3', null, 'Play songs and videos from your device'),
      h('p', null, lib.canRememberFolder
        ? 'Pick your music or video folder once. The app remembers it (the browser may ask for permission again after a restart). Nothing is uploaded.'
        : 'Pick a folder or some files. This browser can’t remember folders, so you’ll pick again next time. Nothing is uploaded.'),
      // Phones and tablets (Android, iOS) can't pick a whole folder, so picking files comes first there.
      matchMedia('(pointer: coarse)').matches && !lib.canRememberFolder
        ? h('div', { class: 'btn-row center' },
            h('button', { class: 'btn primary', type: 'button', onclick: run(() => lib.chooseFiles({ directory: false })) }, icon('music', 18), 'Choose songs or videos'),
            h('button', { class: 'btn', type: 'button', onclick: run(() => lib.chooseFolder()) }, icon('folder', 18), 'Choose folder'))
        : h('div', { class: 'btn-row center' },
            h('button', { class: 'btn primary', type: 'button', onclick: run(() => lib.chooseFolder()) }, icon('folder', 18), 'Choose folder'),
            lib.canRememberFolder ? null : h('button', { class: 'btn', type: 'button', onclick: run(() => lib.chooseFiles({ directory: false })) }, 'Choose files'))));
}

// ---------- tabs ----------
function albumsTab(ctx) {
  const albums = ctx.mediaLib.albums();
  if (!albums.length) return empty('No songs found', 'Audio files in the folder will show up here.');
  return h('div', { class: 'pod-grid album-grid' }, albums.map((a) => h('a', { class: 'pod-card album-card', href: link('media', 'album', a.key) },
    lazyArt(() => ctx.mediaLib.cover(a.key)),
    h('span', { class: 'pod-card-title' }, a.title),
    h('span', { class: 'muted small' }, a.artist))));
}

function artistsTab(ctx) {
  const artists = ctx.mediaLib.artists();
  if (!artists.length) return empty('No songs found', 'Audio files in the folder will show up here.');
  return h('div', { class: 'episode-list' }, artists.map((a) => h('a', { class: 'episode episode-line artist-line', href: link('media', 'artist', a.name) },
    h('span', { class: 'line-title' }, a.name),
    h('span', { class: 'muted small' }, `${a.albums.size} album${a.albums.size === 1 ? '' : 's'} · ${a.tracks.length} songs`))));
}

function filterBox(placeholder, onInput) {
  return h('input', { type: 'search', class: 'filter', placeholder, oninput: (e) => onInput(e.target.value.trim().toLowerCase()) });
}

function songsTab(ctx) {
  const all = ctx.mediaLib.tracks;
  if (!all.length) return empty('No songs found', 'Audio files in the folder will show up here.');
  const holder = h('div');
  const show = (q) => {
    const list = q ? all.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q)) : all;
    holder.replaceChildren(playButtons(ctx, list), list.length ? pagedList(list, (i) => songLine(ctx, list, i)) : empty('No matches', ''));
  };
  show(ctx.state.mediaFilter || '');
  return h('div', null, filterBox('Filter songs', (q) => { ctx.state.mediaFilter = q; show(q); }), holder);
}

function videoCard(ctx, list, i) {
  const v = list[i];
  return h('div', {
    class: 'pod-card video-card', role: 'button', tabindex: 0,
    onclick: () => { ctx.media.playList(list, i); go('media', 'watch'); },
    onkeydown: (e) => { if (e.key === 'Enter') { ctx.media.playList(list, i); go('media', 'watch'); } },
  },
    h('div', { class: 'video-thumb' }, lazyArt(() => ctx.mediaLib.thumbnail(v), 'thumb'),
      v.duration ? h('span', { class: 'video-dur' }, formatTime(v.duration)) : null),
    h('span', { class: 'pod-card-title' }, v.title),
    h('span', { class: 'muted small' }, v.folder.split('/').pop() || ''));
}

function videosTab(ctx) {
  const all = ctx.mediaLib.videos;
  if (!all.length) return empty('No videos found', 'MP4, MOV, WebM and MKV files in the folder will show up here.');
  const holder = h('div');
  const show = (q) => {
    const list = q ? all.filter((v) => `${v.title} ${v.folder}`.toLowerCase().includes(q)) : all;
    holder.replaceChildren(h('div', { class: 'pod-grid video-grid' }, list.slice(0, PAGE).map((_, i) => videoCard(ctx, list, i))));
  };
  show(ctx.state.videoFilter || '');
  return h('div', null, filterBox('Filter videos', (q) => { ctx.state.videoFilter = q; show(q); }), holder);
}

function foldersTab(ctx, path = '') {
  const { mediaLib: lib, media } = ctx;
  const { dirs, tracks } = lib.folder(path);
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const rows = [];
  if (path) rows.push(h('a', { class: 'episode episode-line folder-line', href: parent ? link('media', 'folders', parent) : link('media', 'folders') },
    icon('arrowUp', 20), h('span', { class: 'line-title' }, 'Up'), h('span', { class: 'muted small' }, parent || lib.folderName)));
  for (const d of dirs) rows.push(h('a', { class: 'episode episode-line folder-line', href: link('media', 'folders', d.path) },
    icon('folder', 20), h('span', { class: 'line-title' }, d.name), h('span', { class: 'muted small' }, `${d.count} file${d.count === 1 ? '' : 's'}`)));
  tracks.forEach((t, i) => rows.push(t.kind === 'video'
    ? h('div', { class: 'episode episode-line folder-line', onclick: () => { media.playList(tracks, i); go('media', 'watch'); } },
        icon('play', 20), h('span', { class: 'line-title' }, t.title), h('span', { class: 'badge' }, 'Video'))
    : songLine(ctx, tracks, i, { showAlbum: false })));
  return h('div', null,
    h('p', { class: 'muted crumbs-line' }, `${lib.folderName}${path ? ' / ' + path.split('/').join(' / ') : ''}`),
    tracks.length ? playButtons(ctx, tracks) : null,
    h('div', { class: 'episode-list' }, rows.length ? rows : empty('Empty folder', '')));
}

function albumPage(ctx, key) {
  const a = ctx.mediaLib.album(key);
  if (!a) return empty('Album not found', 'Try rescanning the folder.');
  return h('section', null,
    h('a', { class: 'muted', href: link('media', 'albums') }, '‹ Albums'),
    h('header', { class: 'pod-head' },
      lazyArt(() => ctx.mediaLib.cover(a.key), 'art art-lg'),
      h('div', null,
        h('h1', null, a.title),
        h('p', { class: 'muted' }, h('a', { href: link('media', 'artist', a.artist) }, a.artist), a.year ? ` · ${a.year}` : '', ` · ${a.tracks.length} songs`),
        playButtons(ctx, a.tracks))),
    h('div', { class: 'episode-list' }, a.tracks.map((_, i) => songLine(ctx, a.tracks, i, { showAlbum: false, number: true }))));
}

function artistPage(ctx, name) {
  const artist = ctx.mediaLib.artists().find((a) => a.name === name);
  if (!artist) return empty('Artist not found', '');
  const albums = ctx.mediaLib.albums().filter((a) => artist.albums.has(a.key));
  return h('section', null,
    h('a', { class: 'muted', href: link('media', 'artists') }, '‹ Artists'),
    h('h1', null, artist.name),
    playButtons(ctx, artist.tracks),
    h('div', { class: 'pod-grid album-grid' }, albums.map((a) => h('a', { class: 'pod-card album-card', href: link('media', 'album', a.key) },
      lazyArt(() => ctx.mediaLib.cover(a.key)),
      h('span', { class: 'pod-card-title' }, a.title),
      h('span', { class: 'muted small' }, a.year || '')))),
    h('h2', null, 'Songs'),
    pagedList(artist.tracks, (i) => songLine(ctx, artist.tracks, i)));
}

function watchPage(ctx) {
  const { player, media, videoDock } = ctx;
  if (player.episode?.kind !== 'video') {
    return empty('No video playing', 'Pick a video in the Videos tab.', h('a', { class: 'btn primary', href: link('media', 'videos') }, 'Videos'));
  }
  const stage = h('div', { class: 'video-stage' });
  // Move the shared player element in after the page is on screen.
  setTimeout(() => { if (stage.isConnected) ctx.onCleanup(videoDock.attach(stage)); }, 0);
  const upNext = media.queue.slice(media.position + 1, media.position + 13);
  return h('section', { class: 'watch' },
    h('a', { class: 'muted', href: link('media', 'videos') }, '‹ Videos'),
    stage,
    h('h1', null, player.episode.title),
    h('p', { class: 'muted' }, player.episode.podcastTitle),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', type: 'button', onclick: () => media.prev() }, icon('prevSection', 18), 'Previous'),
      h('button', { class: 'btn', type: 'button', onclick: () => media.next() }, 'Next', icon('nextSection', 18)),
      document.pictureInPictureEnabled ? h('button', { class: 'btn', type: 'button', onclick: () => player.element.requestPictureInPicture().catch((e) => ctx.toast(e.message)) }, 'Picture in picture') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => (player.element.requestFullscreen || player.element.webkitEnterFullscreen)?.call(player.element) }, 'Fullscreen')),
    upNext.length ? [h('h2', null, 'Up next'), h('div', { class: 'episode-list' }, upNext.map((v) =>
      h('div', { class: 'episode episode-line folder-line', onclick: () => { const q = media.queue; media.playList(q, q.indexOf(v)); } },
        icon('play', 18), h('span', { class: 'line-title' }, v.title))))] : null);
}

export const mediaView = {
  title: 'Media',
  // The watch page updates itself; re-rendering it would move the video around.
  events: (params) => (params[0] === 'watch'
    ? ['media:changed', 'music:status']
    : ['music:changed', 'music:status', 'media:changed', 'player:state', 'music:settings']),

  async render(ctx, [tab, arg]) {
    const lib = ctx.mediaLib;
    const hasLibrary = lib.tracks.length || lib.videos.length;
    if ((lib.status === 'none' || lib.status === 'needs-permission') && !hasLibrary) return setupScreen(ctx);
    if (tab === 'watch') return watchPage(ctx);
    if (tab === 'album') return albumPage(ctx, arg);
    if (tab === 'artist') return artistPage(ctx, arg);

    const active = TABS.some(([id]) => id === tab) ? tab : (lib.tracks.length || !lib.videos.length ? 'albums' : 'videos');
    const progress = h('p', { class: 'muted small scan-progress' });
    const off = ctx.bus.on('music:progress', ({ done, total, finding }) => {
      progress.textContent = finding ? `Looking for files… ${total || ''}` : `Reading tags… ${done} / ${total}`;
    });
    ctx.onCleanup(off);
    if (lib.status === 'scanning') progress.textContent = 'Scanning…';

    const needsPerm = lib.status === 'needs-permission';
    const body = { albums: albumsTab, artists: artistsTab, songs: songsTab, videos: videosTab, folders: (c) => foldersTab(c, arg || '') }[active](ctx);

    return h('section', null,
      h('div', { class: 'view-head' },
        h('div', null, h('h1', null, 'Media'),
          h('p', { class: 'muted small' }, `${lib.folderName} · ${lib.tracks.length} songs · ${lib.videos.length} videos`)),
        h('div', { class: 'btn-row' },
          lib.mode === 'handle' ? iconButton('refresh', 'Rescan folder', () => lib.rescan().catch((e) => ctx.toast(e.message))) : null,
          h('button', { class: 'btn', type: 'button', onclick: () => lib.chooseFolder().catch((e) => ctx.toast(e.message)) }, icon('folder', 18), 'Change folder'),
          h('button', { class: 'btn', type: 'button', onclick: () => { if (confirm('Forget this folder? Your files are not touched.')) lib.forget(); } }, 'Forget'))),
      needsPerm ? h('div', { class: 'notice' }, 'Showing your saved library. ',
        h('button', { class: 'btn small primary', type: 'button', onclick: () => lib.reconnect().catch((e) => ctx.toast(e.message)) }, 'Allow access'), ' to play files.') : null,
      progress,
      h('nav', { class: 'tabs' }, TABS.map(([id, label]) => h('a', { href: link('media', id), class: id === active ? 'active' : '' }, label))),
      body);
  },
};
