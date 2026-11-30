// Local media library: the chosen folder, its songs (with tags) and videos.
//
// Status: 'none' (no folder) | 'needs-permission' (remembered folder, browser
// wants a click) | 'scanning' | 'ready'. Emits 'music:status', 'music:changed',
// 'music:progress'. The folder *name* and mode are kept in the cookie state
// (state.music); the folder handle and the tag index live in IndexedDB.
import { idb } from '../core/idb.js';
import { hashId } from '../core/util.js';
import { canRememberFolder, pickFolder, savedFolder, folderPermission, forgetFolder, pickFiles } from './folder-access.js';
import { scanHandle, scanFileList, fileHandleAt } from './scanner.js';
import { readTags } from './tags.js';

const INDEX_KEY = 'music-index';

const stripExt = (n) => n.replace(/\.[^.]+$/, '');
const cleanTitle = (n) => stripExt(n).replace(/^\d{1,3}[\s._-]+/, '').replace(/_/g, ' ').trim() || stripExt(n);

function grabFrame(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (fn, val) => { clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); fn(val); };
    const timer = setTimeout(() => done(reject, new Error('timeout')), 10000);
    v.muted = true; v.preload = 'metadata'; v.playsInline = true;
    v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(30, (v.duration || 10) * 0.1); }, { once: true });
    v.addEventListener('seeked', () => {
      if (!v.videoWidth) return done(reject, new Error('no video track'));
      const c = document.createElement('canvas');
      c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? done(resolve, b) : done(reject, new Error('encode failed'))), 'image/jpeg', 0.75);
    }, { once: true });
    v.addEventListener('error', () => done(reject, new Error('cannot decode')), { once: true });
    v.src = url;
  });
}

export function createMusicLibrary({ bus, store }) {
  let status = 'none';
  let root = null;            // FileSystemDirectoryHandle (handle mode)
  let files = new Map();      // path -> File (picker mode)
  let tracks = [];            // songs
  let videos = [];
  let byId = new Map();       // path -> song or video
  let scannedThisSession = false;
  const coverUrls = new Map(); // albumKey / 'thumb:key' -> Promise<url|null>
  let thumbQueue = Promise.resolve(); // thumbnails are made one at a time

  const setStatus = (s) => { status = s; bus.emit('music:status', s); };

  function build(t, entryName) {
    const parts = t.path.split('/');
    const folder = parts.slice(0, -1).join('/');
    if (t.kind === 'video') {
      return { ...t, kind: 'video', title: t.title || cleanTitle(entryName || parts[parts.length - 1]), folder, key: 'v:' + hashId(t.path) };
    }
    const title = t.title || cleanTitle(entryName || parts[parts.length - 1]);
    const album = t.album || (parts.length > 1 ? parts[parts.length - 2] : 'Unknown album');
    const artist = t.artist || t.albumArtist || (parts.length > 2 ? parts[parts.length - 3] : 'Unknown artist');
    const albumArtist = t.albumArtist || artist;
    return {
      ...t, kind: 'audio', title, album, artist, albumArtist, folder,
      key: 'm:' + hashId(t.path),
      albumKey: hashId(`${albumArtist.toLowerCase()}|${album.toLowerCase()}|${t.album ? '' : folder}`),
    };
  }

  function setTracks(list) {
    const all = list.map((t) => build(t, t.name));
    videos = all.filter((t) => t.kind === 'video')
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));
    tracks = all.filter((t) => t.kind !== 'video').sort((a, b) =>
      a.albumArtist.localeCompare(b.albumArtist) || a.album.localeCompare(b.album) ||
      (a.disc || 1) - (b.disc || 1) || (a.track || 999) - (b.track || 999) || a.path.localeCompare(b.path));
    byId = new Map(all.map((t) => [t.path, t]));
    bus.emit('music:changed', tracks);
  }

  async function loadIndex() {
    try { return (await idb.get('kv', INDEX_KEY)) || null; } catch { return null; }
  }

  async function saveIndex(list) {
    try { await idb.set('kv', INDEX_KEY, { savedAt: Date.now(), tracks: list }); } catch (e) { console.warn('index not saved', e); }
  }

  async function scan(entries) {
    setStatus('scanning');
    const cached = new Map(((await loadIndex())?.tracks || []).map((t) => [t.path, t]));
    const result = new Array(entries.length);
    let done = 0;
    let i = 0;
    const worker = async () => {
      while (i < entries.length) {
        const idx = i++;
        const entry = entries[idx];
        try {
          const file = entry.file || await entry.handle.getFile();
          const old = cached.get(entry.path);
          if (old && old.size === file.size && old.mtime === file.lastModified) result[idx] = old;
          else {
            // Videos: only MP4/MOV carry a readable duration; other tags are ignored.
            const tags = entry.kind === 'video'
              ? (/\.(mp4|m4v|mov)$/i.test(entry.name) ? { duration: (await readTags(file)).duration } : {})
              : await readTags(file);
            delete tags.picture;
            result[idx] = { path: entry.path, name: entry.name, kind: entry.kind, size: file.size, mtime: file.lastModified, ...tags };
          }
        } catch (e) { console.warn('[music] skipped', entry.path, e); }
        done++;
        if (done % 10 === 0 || done === entries.length) bus.emit('music:progress', { done, total: entries.length });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const list = result.filter(Boolean);
    await saveIndex(list);
    coverUrls.clear();
    setTracks(list);
    scannedThisSession = true;
    setStatus('ready');
    return list.length;
  }

  async function scanFolder() {
    bus.emit('music:progress', { done: 0, total: 0, finding: true });
    const entries = await scanHandle(root, (n) => { if (n % 50 === 0) bus.emit('music:progress', { done: 0, total: n, finding: true }); });
    return scan(entries);
  }

  const api = {
    canRememberFolder,
    get status() { return status; },
    get tracks() { return tracks; },
    get videos() { return videos; },
    get folderName() { return store.state.music?.folder || ''; },
    get mode() { return store.state.music?.mode || ''; },
    get(path) { return byId.get(path) || null; },

    async init() {
      if (!canRememberFolder || store.state.music?.mode !== 'handle') return;
      root = await savedFolder();
      if (!root) return;
      const idx = await loadIndex();
      if (idx?.tracks?.length) setTracks(idx.tracks);
      const perm = await folderPermission(root).catch(() => 'prompt');
      if (perm === 'granted') { setStatus('ready'); api.rescanInBackground(); } else setStatus('needs-permission');
    },

    // Must be called from a click: asks the browser for access to the remembered folder.
    async reconnect() {
      if (!root) return api.chooseFolder();
      const perm = await folderPermission(root, true);
      if (perm !== 'granted') throw new Error('Access to the folder was not allowed.');
      setStatus('ready');
      api.rescanInBackground();
    },

    async chooseFolder() {
      if (!canRememberFolder) return api.chooseFiles({ directory: true });
      try { root = await pickFolder(); } catch (e) { if (e.name === 'AbortError') return; throw e; }
      files = new Map();
      store.update((s) => { s.music = { ...(s.music || {}), folder: root.name, mode: 'handle' }; }, 'music:settings');
      return scanFolder();
    },

    // Fallback for browsers without folder access: works for this session only.
    async chooseFiles({ directory = true } = {}) {
      const picked = await pickFiles({ directory });
      if (!picked?.length) return;
      const entries = scanFileList(picked);
      if (!entries.length) throw new Error('No audio files found in that selection.');
      root = null;
      files = new Map(entries.map((e) => [e.path, e.file]));
      const name = picked[0].webkitRelativePath?.split('/')[0] || `${entries.length} files`;
      store.update((s) => { s.music = { ...(s.music || {}), folder: name, mode: 'files' }; }, 'music:settings');
      return scan(entries);
    },

    rescan() { return root ? scanFolder() : Promise.resolve(0); },
    rescanInBackground() { if (!scannedThisSession && root) scanFolder().catch((e) => console.warn('rescan failed', e)); },

    async forget() {
      await forgetFolder();
      try { await idb.del('kv', INDEX_KEY); await idb.clear('covers'); } catch { /* ignore */ }
      root = null; files = new Map(); coverUrls.clear(); scannedThisSession = false;
      store.update((s) => { s.music = { ...(s.music || {}), folder: '', mode: '' }; }, 'music:settings');
      setTracks([]);
      setStatus('none');
    },

    // File for a track: a File (picker mode, synchronous) or a Promise<File> (folder mode).
    fileFor(track) {
      if (files.has(track.path)) return files.get(track.path);
      if (!root) return Promise.reject(new Error('Music folder is not connected.'));
      return fileHandleAt(root, track.path).then((h) => h.getFile());
    },

    // ----- groupings -----
    albums() {
      const map = new Map();
      for (const t of tracks) {
        let a = map.get(t.albumKey);
        if (!a) map.set(t.albumKey, (a = { key: t.albumKey, title: t.album, artist: t.albumArtist, year: t.year, tracks: [] }));
        a.tracks.push(t);
        a.year ||= t.year;
      }
      return [...map.values()].sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
    },
    album(key) { return api.albums().find((a) => a.key === key) || null; },

    artists() {
      const map = new Map();
      for (const t of tracks) {
        const name = t.albumArtist;
        let a = map.get(name);
        if (!a) map.set(name, (a = { name, tracks: [], albums: new Set() }));
        a.tracks.push(t);
        a.albums.add(t.albumKey);
      }
      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    },

    // Immediate sub-folders and tracks of a folder path ('' = root).
    folder(path = '') {
      const dirs = new Map();
      const here = [];
      const prefix = path ? path + '/' : '';
      for (const t of byId.values()) {
        if (path && !t.path.startsWith(prefix)) continue;
        const rest = t.path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) here.push(t);
        else {
          const name = rest.slice(0, slash);
          dirs.set(name, (dirs.get(name) || 0) + 1);
        }
      }
      return {
        dirs: [...dirs.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([name, count]) => ({ name, path: prefix + name, count })),
        tracks: here.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })),
      };
    },

    // Thumbnail for a video: grabs a frame at ~10% with a hidden <video>, cached in IndexedDB.
    thumbnail(video) {
      const id = 'thumb:' + video.key;
      if (coverUrls.has(id)) return coverUrls.get(id);
      const p = (thumbQueue = thumbQueue.then(async () => {
        try {
          const cached = await idb.get('covers', id);
          if (cached instanceof Blob) return URL.createObjectURL(cached);
          if (cached === 'none') return null;
        } catch { /* ignore */ }
        let blob = null;
        try { blob = await grabFrame(await api.fileFor(video)); } catch { /* unsupported codec or not connected */ }
        idb.set('covers', id, blob || 'none').catch(() => {});
        return blob ? URL.createObjectURL(blob) : null;
      }));
      coverUrls.set(id, p);
      return p;
    },

    // Cover art URL for an album (from the first track that has a picture), cached in IndexedDB.
    cover(albumKey) {
      if (coverUrls.has(albumKey)) return coverUrls.get(albumKey);
      const p = (async () => {
        try {
          const cached = await idb.get('covers', albumKey);
          if (cached instanceof Blob) return URL.createObjectURL(cached);
          if (cached === 'none') return null;
        } catch { /* ignore */ }
        const t = tracks.find((x) => x.albumKey === albumKey && x.hasPicture);
        let blob = null;
        if (t) {
          try {
            const tags = await readTags(await api.fileFor(t), { picture: true });
            if (tags.picture?.data?.length) blob = new Blob([tags.picture.data], { type: tags.picture.mime });
          } catch { /* not connected or unreadable */ }
        }
        if (t || blob) idb.set('covers', albumKey, blob || 'none').catch(() => {});
        return blob ? URL.createObjectURL(blob) : null;
      })();
      coverUrls.set(albumKey, p);
      return p;
    },
  };
  return api;
}
