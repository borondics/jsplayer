// Chapters ("sections") of an episode, from Podcasting 2.0 JSON chapters
// (podcast:chapters) or Podlove Simple Chapters embedded in the feed.
// Loads them for whatever is playing and offers previous/next section.
// Emits 'chapters:changed' { key, chapters, index } when the list or the current section changes.

export function createChapters({ bus, player, fetcher }) {
  const cache = new Map(); // episode key -> Promise<chapters[]>
  let currentKey = null;
  let list = [];
  let index = -1;

  function load(ep) {
    if (!ep) return Promise.resolve([]);
    if (!cache.has(ep.key)) {
      const p = (async () => {
        if (ep.chaptersUrl) {
          try {
            const data = await fetcher.json(ep.chaptersUrl);
            const chs = (data.chapters || [])
              .filter((c) => c.toc !== false && isFinite(+c.startTime))
              .map((c) => ({ start: +c.startTime, title: c.title || '', url: c.url || '', img: c.img || '' }));
            if (chs.length) return chs.sort((a, b) => a.start - b.start);
          } catch { /* fall back to feed chapters */ }
        }
        return (ep.chapters || []).slice();
      })();
      cache.set(ep.key, p);
    }
    return cache.get(ep.key);
  }

  const indexAt = (chs, t) => {
    let i = -1;
    for (let k = 0; k < chs.length; k++) if (chs[k].start <= t + 0.5) i = k;
    return i;
  };

  const emit = () => bus.emit('chapters:changed', { key: currentKey, chapters: list, index });

  bus.on('player:state', ({ episode }) => {
    const key = episode?.key || null;
    if (key === currentKey) return;
    currentKey = key; list = []; index = -1;
    emit();
    if (!episode) return;
    load(episode).then((chs) => {
      if (currentKey !== key) return;
      list = chs; index = indexAt(list, player.time);
      emit();
    });
  });

  bus.on('player:time', ({ time }) => {
    if (!list.length) return;
    const i = indexAt(list, time);
    if (i !== index) { index = i; emit(); }
  });

  return {
    load,
    indexAt,
    get list() { return list; },
    get index() { return index; },
    get current() { return list[index] || null; },
    has: () => list.length > 0,

    next() {
      const n = list[index + 1];
      if (n) player.seek(n.start);
    },
    // Like a CD player: restart the section, or go to the previous one if we just started it.
    prev() {
      if (!list.length) return;
      const cur = list[index];
      if (cur && player.time - cur.start > 3) player.seek(cur.start);
      else player.seek(list[Math.max(0, index - 1)]?.start ?? 0);
    },
  };
}
