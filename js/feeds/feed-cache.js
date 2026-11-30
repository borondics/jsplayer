// Caches parsed feeds in memory and in the Cache API, so the library and
// queue still work offline. (Not user data — it can always be re-fetched.)
// Without the Cache API (insecure context) it keeps feeds in memory only.
import { openCache, deleteCache } from '../core/cache.js';

const CACHE = 'pp-feeds-v1';
const keyFor = (url) => `https://pp-feed.cache/?u=${encodeURIComponent(url)}`;

export function createFeedCache() {
  const mem = new Map();

  return {
    async get(url) {
      if (mem.has(url)) return mem.get(url);
      const cache = await openCache(CACHE);
      if (!cache) return null;
      try {
        const res = await cache.match(keyFor(url));
        if (!res) return null;
        const data = await res.json();
        mem.set(url, data);
        return data;
      } catch { return null; }
    },
    async put(url, data) {
      mem.set(url, data);
      const cache = await openCache(CACHE);
      if (!cache) return;
      try {
        await cache.put(keyFor(url), new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } }));
      } catch (e) { console.warn('[feed-cache] put failed', e.message); }
    },
    async remove(url) {
      mem.delete(url);
      try { await (await openCache(CACHE))?.delete(keyFor(url)); } catch { /* unavailable */ }
    },
    async clear() {
      mem.clear();
      await deleteCache(CACHE);
    },
  };
}
