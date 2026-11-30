// Offline episodes: audio is stored in the Cache API under the episode's original
// URL; the service worker (sw.js) serves it back to the <audio> element, with
// byte-range support so seeking works offline.
import { proxify } from '../feeds/fetcher.js';
import { normalizeUrl } from '../core/util.js';
import { cacheAvailable, openCache } from '../core/cache.js';

export const AUDIO_CACHE = 'pp-audio-v1';

export function createDownloads({ bus, getProxy }) {
  const have = new Set();
  const active = new Map(); // url -> { ctrl, received, total }
  let ok = cacheAvailable; // turned off in init() if the cache can't actually be opened

  async function fetchAudio(url, signal) {
    try {
      const r = await fetch(url, { mode: 'cors', signal });
      if (r.ok) return r;
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (signal.aborted) throw e;
      const proxy = getProxy();
      if (!proxy) throw new Error('The audio host blocks downloads from the browser. Add a proxy in Settings.');
      const r = await fetch(proxify(proxy, url), { signal });
      if (!r.ok) throw new Error(`Proxy HTTP ${r.status}`);
      return r;
    }
  }

  return {
    get supported() { return ok; },
    async init() {
      const cache = await openCache(AUDIO_CACHE);
      if (!cache) { ok = false; return; }
      try { for (const req of await cache.keys()) have.add(req.url); } catch { ok = false; }
    },
    has: (url) => have.has(normalizeUrl(url)),
    progress: (url) => active.get(normalizeUrl(url)) || null,
    list: () => [...have],

    async download(ep) {
      const url = normalizeUrl(ep.audio);
      if (!ok || have.has(url) || active.has(url)) return;
      navigator.storage?.persist?.().catch(() => {});
      const ctrl = new AbortController();
      const job = { ctrl, received: 0, total: ep.size || 0 };
      active.set(url, job);
      bus.emit('downloads:changed', { url });
      try {
        const res = await fetchAudio(url, ctrl.signal);
        job.total = parseInt(res.headers.get('Content-Length') || '0', 10) || job.total;
        const reader = res.body.getReader();
        const chunks = [];
        let lastEmit = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          job.received += value.length;
          if (Date.now() - lastEmit > 400) { lastEmit = Date.now(); bus.emit('downloads:progress', { url, ...job }); }
        }
        const type = res.headers.get('Content-Type') || ep.type || 'audio/mpeg';
        const blob = new Blob(chunks, { type });
        const cache = await openCache(AUDIO_CACHE);
        if (!cache) throw new Error('offline storage is not available here');
        await cache.put(url,
          new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } }));
        have.add(url);
      } catch (e) {
        if (!ctrl.signal.aborted) bus.emit('toast', `Download failed: ${e.message}`);
      } finally {
        active.delete(url);
        bus.emit('downloads:changed', { url });
      }
    },

    cancel(url) { active.get(normalizeUrl(url))?.ctrl.abort(); },

    async remove(url) {
      url = normalizeUrl(url);
      try { await (await openCache(AUDIO_CACHE))?.delete(url); } catch { /* unavailable */ }
      have.delete(url);
      bus.emit('downloads:changed', { url });
    },

    async usage() {
      if (!navigator.storage?.estimate) return null;
      return navigator.storage.estimate();
    },
  };
}
