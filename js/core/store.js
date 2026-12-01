// Holds all persistent user state and saves it through a storage adapter.
//
// State shape (short keys keep the cookie small):
//   subs:  [{ u: feedUrl, t: title, a: addedAt, d: folderId|undefined }]
//   dirs:  [{ i: folderId, n: name, p: parentFolderId|null }]
//   prog:  { [episodeKey]: [positionSec, durationSec, done0or1, updatedAt] }
//   queue: [{ f: feedUrl, e: episodeKey }]
//   now:   { f, e } | null            currently loaded episode
//   music: { folder: name shown to the user, mode: 'handle'|'files', shuffle, repeat }
//   set:   { speed, proxy, search, piEndpoint, skipB, skipF, barHidden, ddgTip }

import { debounce } from './util.js';

const STATE_KEY = 'state';

export function defaultState(config) {
  return {
    v: 1,
    subs: [],
    dirs: [],
    music: { folder: '', mode: '', shuffle: 0, repeat: 'off' },
    prog: {},
    queue: [],
    now: null,
    set: {
      speed: 1,
      proxy: config.proxyUrl,
      search: config.searchProvider,
      piEndpoint: config.podcastIndexEndpoint,
      skipB: config.skipBack,
      skipF: config.skipForward,
      barHidden: false,
      ddgTip: false,
    },
  };
}

// Merge saved/restored data over the defaults, dropping fields with the wrong shape,
// so a partial, older or hand-edited state can never leave the app half-broken.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function normalizeState(saved, config) {
  const d = defaultState(config);
  if (!isObj(saved)) return d;
  const out = { ...d };
  out.subs = Array.isArray(saved.subs)
    ? saved.subs.filter((s) => isObj(s) && typeof s.u === 'string' && s.u)
      .map((s) => ({ ...s, t: typeof s.t === 'string' ? s.t : s.u }))
    : d.subs;
  out.dirs = Array.isArray(saved.dirs) ? saved.dirs.filter((x) => isObj(x) && x.i) : d.dirs;
  out.queue = Array.isArray(saved.queue) ? saved.queue.filter((q) => isObj(q) && q.f && q.e) : d.queue;
  out.prog = isObj(saved.prog)
    ? Object.fromEntries(Object.entries(saved.prog).filter(([, p]) => Array.isArray(p)))
    : d.prog;
  out.now = isObj(saved.now) && saved.now.f && saved.now.e ? saved.now : null;
  out.music = { ...d.music, ...(isObj(saved.music) ? saved.music : {}) };
  out.set = { ...d.set };
  if (isObj(saved.set)) {
    for (const [k, v] of Object.entries(saved.set)) {
      if (v !== undefined && v !== null && (!(k in d.set) || typeof v === typeof d.set[k])) out.set[k] = v;
    }
  }
  return out;
}

export function createStore({ storage, config, bus }) {
  let state = defaultState(config);
  let lastSize = 0;

  function pruneProgress(fraction) {
    const entries = Object.entries(state.prog).sort((a, b) => (a[1][3] || 0) - (b[1][3] || 0));
    const drop = Math.max(1, Math.ceil(entries.length * fraction));
    for (const [k] of entries.slice(0, drop)) delete state.prog[k];
  }

  async function save() {
    // Cap history first, then shrink further if the adapter says we're over budget.
    const keys = Object.keys(state.prog);
    if (keys.length > config.maxProgressEntries) pruneProgress(1 - config.maxProgressEntries / keys.length);
    // If pruning playback positions isn't enough (e.g. too many subscriptions), put them
    // back: pruning everything and still failing would only lose data.
    const progBefore = { ...state.prog };
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        lastSize = await storage.save(STATE_KEY, state);
        dirty = false;
        full = false;
        bus.emit('storage:saved', { size: lastSize, max: storage.maxBytes });
        return;
      } catch (e) {
        if (e.code !== 'QUOTA') { console.error('[store] save failed', e); bus.emit('storage:error', e); return; }
        if (!Object.keys(state.prog).length) {
          state.prog = progBefore;
          if (!full) { full = true; bus.emit('storage:full', e); } // tell the user once, not on every save
          return;
        }
        pruneProgress(0.2);
      }
    }
  }
  let full = false;

  const scheduleSave = debounce(save, 700);
  let dirty = false;

  return {
    async init() {
      const saved = await storage.load(STATE_KEY);
      state = normalizeState(saved, config);
      return state;
    },
    get state() { return state; },
    get size() { return { used: lastSize, max: storage.maxBytes, kind: storage.kind }; },

    // update(mutator, eventName): mutate state, notify listeners, persist.
    update(mutator, event = 'state:changed') {
      mutator(state);
      dirty = true;
      bus.emit(event, state);
      scheduleSave();
    },
    flush: () => { dirty = false; return scheduleSave.flush(); },
    // Page is going away: async compression may not finish, so write synchronously.
    // (The uncompressed form is larger; if it doesn't fit, the last async save stands.)
    flushSync() {
      if (!dirty || !storage.saveSync) return;
      if (storage.saveSync(STATE_KEY, state)) dirty = false;
    },

    async replace(newState) {
      state = normalizeState(newState, config);
      bus.emit('state:replaced', state);
      await save();
    },
    async reset() {
      state = defaultState(config);
      await storage.clear(STATE_KEY);
      bus.emit('state:replaced', state);
    },
  };
}
