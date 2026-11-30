// Subscriptions + feed loading. Depends on store, fetcher, feed cache; emits bus events.
import { parseFeed } from '../feeds/parser.js';
import { mapLimit, normalizeUrl } from '../core/util.js';

export function createLibrary({ store, fetcher, feedCache, bus, config }) {
  const inflight = new Map();

  async function fetchAndParse(url) {
    const xml = await fetcher.text(url);
    const data = parseFeed(xml, url);
    await feedCache.put(url, data);
    bus.emit('feed:updated', { url, data });
    return data;
  }

  // Returns cached data immediately when present; refreshes in the background when stale.
  async function getFeed(url, { force = false } = {}) {
    url = normalizeUrl(url);
    if (!force) {
      const cached = await feedCache.get(url);
      if (cached) {
        const stale = Date.now() - (cached.podcast.fetchedAt || 0) > config.feedRefreshMinutes * 60000;
        if (stale) refresh(url).catch(() => {});
        return cached;
      }
    }
    return refresh(url);
  }

  function refresh(url) {
    if (inflight.has(url)) return inflight.get(url);
    const p = fetchAndParse(url).finally(() => inflight.delete(url));
    inflight.set(url, p);
    return p;
  }

  const isSubscribed = (url) => store.state.subs.some((s) => s.u === normalizeUrl(url));

  return {
    getFeed,
    refresh,
    isSubscribed,

    subscriptions: () => store.state.subs,

    async subscribe(url, title) {
      url = normalizeUrl(url);
      if (isSubscribed(url)) return;
      let t = title;
      if (!t) { try { t = (await getFeed(url)).podcast.title; } catch { t = url; } }
      store.update((s) => { s.subs.push({ u: url, t, a: Date.now() }); }, 'subs:changed');
    },

    unsubscribe(url) {
      url = normalizeUrl(url);
      store.update((s) => {
        s.subs = s.subs.filter((x) => x.u !== url);
        s.queue = s.queue.filter((q) => q.f !== url);
      }, 'subs:changed');
    },

    async refreshAll() {
      const urls = store.state.subs.map((s) => s.u);
      const results = await mapLimit(urls, 4, (u) => refresh(u));
      // Keep stored titles in sync with feeds.
      store.update((s) => {
        results.forEach((r, i) => {
          const sub = s.subs.find((x) => x.u === urls[i]);
          if (sub && r && r.podcast) sub.t = r.podcast.title;
        });
      }, 'subs:changed');
      return results.filter((r) => r instanceof Error).length;
    },

    // Newest episodes across all subscriptions (from cache; no network).
    async latest(limit = 50, urls = store.state.subs.map((s) => s.u)) {
      const all = [];
      for (const u of urls) {
        const data = await feedCache.get(u);
        if (data) all.push(...data.episodes.slice(0, 20).map((e) => ({ ...e, podcastImage: data.podcast.image })));
      }
      return all.sort((a, b) => b.date - a.date).slice(0, limit);
    },

    async findEpisode(feedUrl, key) {
      let data = await feedCache.get(feedUrl);
      let ep = data?.episodes.find((e) => e.key === key);
      if (!ep) {
        try { data = await getFeed(feedUrl, { force: true }); ep = data.episodes.find((e) => e.key === key); } catch { /* offline */ }
      }
      return ep || null;
    },
  };
}
