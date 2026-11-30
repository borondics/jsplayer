// Glue between the player, the queue and saved progress.
export function createPlayback({ store, player, library, bus }) {
  let lastSaved = 0;

  const progressOf = (key) => {
    const p = store.state.prog[key];
    return p ? { pos: p[0], dur: p[1], done: !!p[2] } : { pos: 0, dur: 0, done: false };
  };

  function saveProgress(force = false) {
    const ep = player.episode;
    if (!ep || ep.kind) return; // local songs/videos (kind set) aren't podcast episodes
    const now = Date.now();
    if (!force && now - lastSaved < 5000) return;
    lastSaved = now;
    const pos = Math.floor(player.time);
    const dur = Math.floor(player.duration) || ep.duration || 0;
    const done = dur > 0 && dur - pos < 30 ? 1 : (store.state.prog[ep.key]?.[2] || 0);
    store.update((s) => { s.prog[ep.key] = [pos, dur, done, now]; }, 'progress:changed');
  }

  bus.on('player:time', () => saveProgress(false));
  bus.on('player:state', ({ playing }) => { if (!playing) saveProgress(true); });
  bus.on('player:ended', (ep) => {
    if (ep?.kind) return; // handled by the media player
    if (ep) store.update((s) => { s.prog[ep.key] = [0, ep.duration || 0, 1, Date.now()]; }, 'progress:changed');
    api.next();
  });
  addEventListener('pagehide', () => { saveProgress(true); store.flushSync(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { saveProgress(true); store.flush(); }
  });

  const api = {
    progressOf,

    play(ep, { startAt } = {}) {
      const p = progressOf(ep.key);
      if (startAt == null) startAt = p.done ? 0 : p.pos;
      store.update((s) => {
        s.now = { f: ep.feedUrl, e: ep.key };
        s.queue = s.queue.filter((q) => q.e !== ep.key);
      }, 'queue:changed');
      return player.load(ep, { startAt, autoplay: true, rate: store.state.set.speed });
    },

    async next() {
      const item = store.state.queue[0];
      if (!item) { store.update((s) => { s.now = null; }, 'queue:changed'); return; }
      const ep = await library.findEpisode(item.f, item.e);
      if (!ep) { store.update((s) => { s.queue.shift(); }, 'queue:changed'); return api.next(); }
      return api.play(ep);
    },

    enqueue(ep, { front = false } = {}) {
      store.update((s) => {
        s.queue = s.queue.filter((q) => q.e !== ep.key);
        const item = { f: ep.feedUrl, e: ep.key };
        front ? s.queue.unshift(item) : s.queue.push(item);
      }, 'queue:changed');
    },
    dequeue(key) { store.update((s) => { s.queue = s.queue.filter((q) => q.e !== key); }, 'queue:changed'); },
    move(key, delta) {
      store.update((s) => {
        const i = s.queue.findIndex((q) => q.e === key);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= s.queue.length) return;
        [s.queue[i], s.queue[j]] = [s.queue[j], s.queue[i]];
      }, 'queue:changed');
    },
    inQueue: (key) => store.state.queue.some((q) => q.e === key),

    setPlayed(ep, done) {
      store.update((s) => {
        const prev = s.prog[ep.key] || [0, ep.duration || 0, 0, 0];
        s.prog[ep.key] = [done ? 0 : prev[0], prev[1], done ? 1 : 0, Date.now()];
      }, 'played:changed');
    },

    setSpeed(rate) {
      player.setRate(rate);
      store.update((s) => { s.set.speed = rate; }, 'settings:changed');
    },

    // Reload the last episode (paused) after a page load.
    async restore() {
      const now = store.state.now;
      if (!now) return;
      const ep = await library.findEpisode(now.f, now.e);
      if (ep) player.load(ep, { startAt: progressOf(ep.key).pos, autoplay: false, rate: store.state.set.speed });
    },
  };
  return api;
}
