// Queue for local songs and videos: play a list, next/previous, shuffle, repeat.
// Uses the shared player engine; items carry kind 'music' or 'video' so the
// podcast logic ignores them. Shuffle/repeat are saved in the cookie (state.music).
// Emits 'media:changed' when the queue, position or modes change.

export function createMediaPlayer({ player, bus, store, lib }) {
  let queue = [];   // tracks/videos
  let order = [];   // play order (indexes into queue)
  let pos = -1;
  let objectUrl = null;

  const prefs = () => store.state.music || {};
  const setPref = (k, v) => store.update((s) => { s.music = { ...(s.music || {}), [k]: v }; }, 'media:changed');

  function toItem(t, src) {
    const video = t.kind === 'video';
    return {
      kind: video ? 'video' : 'music',
      key: t.key, path: t.path, title: t.title,
      podcastTitle: video ? (t.folder.split('/').pop() || 'Video') : `${t.artist} · ${t.album}`,
      audio: src, image: '', duration: t.duration || 0, albumKey: t.albumKey,
    };
  }

  function makeOrder(startIndex) {
    order = queue.map((_, i) => i);
    if (prefs().shuffle) {
      order.splice(startIndex, 1);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      order.unshift(startIndex);
    }
    pos = order.indexOf(startIndex);
  }

  // Synchronous when the File is already available (keeps iOS happy about user gestures).
  function start(t) {
    const go = (file) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      const item = toItem(t, objectUrl);
      const p = player.load(item, { startAt: 0, autoplay: true, rate: 1 });
      if (t.kind === 'video') lib.thumbnail(t).then((u) => { if (u && player.episode?.key === item.key) player.setArtwork(u); });
      else if (t.albumKey) lib.cover(t.albumKey).then((u) => { if (u && player.episode?.key === item.key) player.setArtwork(u); });
      bus.emit('media:changed', api.current);
      return p;
    };
    const f = lib.fileFor(t);
    return f instanceof Blob ? go(f) : f.then(go).catch((e) => bus.emit('toast', `Can't open ${t.title}: ${e.message}`));
  }

  bus.on('player:ended', (ep) => {
    if (ep?.kind === 'music' || ep?.kind === 'video') api.next({ auto: true });
  });

  const api = {
    get current() { return queue[order[pos]] || null; },
    get queue() { return order.map((i) => queue[i]); },
    get position() { return pos; },
    get shuffle() { return !!prefs().shuffle; },
    get repeat() { return prefs().repeat || 'off'; }, // 'off' | 'all' | 'one'
    isCurrent: (t) => player.episode?.key === t.key,

    playList(list, index = 0) {
      if (!list.length) return;
      queue = list.slice();
      makeOrder(Math.max(0, Math.min(index, list.length - 1)));
      return start(api.current);
    },

    // Toggle if this item is loaded, otherwise play it within its list.
    playOrToggle(list, index) {
      if (api.isCurrent(list[index])) return player.toggle();
      return api.playList(list, index);
    },

    next({ auto = false } = {}) {
      if (!queue.length) return;
      if (auto && api.repeat === 'one') { player.seek(0); return player.play(); }
      if (pos + 1 < order.length) pos++;
      else if (api.repeat === 'all') pos = 0;
      else { if (!auto) bus.emit('toast', 'End of the list'); return; }
      return start(api.current);
    },

    prev() {
      if (!queue.length) return;
      if (player.time > 3) { player.seek(0); return; }
      if (pos > 0) pos--;
      else if (api.repeat === 'all') pos = order.length - 1;
      else { player.seek(0); return; }
      return start(api.current);
    },

    toggleShuffle() {
      const cur = order[pos];
      setPref('shuffle', prefs().shuffle ? 0 : 1);
      if (queue.length) makeOrder(cur ?? 0);
    },
    cycleRepeat() {
      const next = { off: 'all', all: 'one', one: 'off' }[api.repeat];
      setPref('repeat', next);
    },
  };
  return api;
}
