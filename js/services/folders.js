// Folders for organising subscriptions. Folders can be nested.
// Stored in state.dirs as { i: id, n: name, p: parentId|null }; a subscription's
// folder is state.subs[].d (missing/null = top level). Emits 'folders:changed'.

const EVENT = 'folders:changed';
const byName = (a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: 'base', numeric: true });
const norm = (id) => id || null;

export function createFolders({ store }) {
  const dirs = () => store.state.dirs || (store.state.dirs = []);
  const get = (id) => (id ? dirs().find((d) => d.i === id) || null : null);
  const uid = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);

  // Folder ids of `id` and everything inside it.
  function descendants(id) {
    const out = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const d of dirs()) if (!out.has(d.i) && out.has(d.p)) { out.add(d.i); grew = true; }
    }
    return out;
  }

  const api = {
    get,
    exists: (id) => !!get(id),
    children: (parent) => dirs().filter((d) => norm(d.p) === norm(parent)).sort(byName),
    subsIn: (parent) => store.state.subs.filter((s) => norm(s.d) === norm(parent))
      .sort((a, b) => a.t.localeCompare(b.t, undefined, { sensitivity: 'base', numeric: true })),

    // All subscriptions in a folder and its sub-folders.
    allSubsIn(id) {
      const ids = descendants(id);
      return store.state.subs.filter((s) => s.d && ids.has(s.d));
    },

    // [root…id] for breadcrumbs.
    path(id) {
      const out = [];
      const seen = new Set();
      for (let d = get(id); d && !seen.has(d.i); d = get(d.p)) { seen.add(d.i); out.unshift(d); }
      return out;
    },

    // Flat tree for pickers: [{ dir, depth }].
    tree(exclude) {
      const skip = exclude ? descendants(exclude) : new Set();
      const out = [];
      const walk = (parent, depth) => {
        for (const d of api.children(parent)) {
          if (skip.has(d.i)) continue;
          out.push({ dir: d, depth });
          walk(d.i, depth + 1);
        }
      };
      walk(null, 0);
      return out;
    },

    create(name, parent = null) {
      const i = uid();
      store.update((s) => { (s.dirs ||= []).push({ i, n: name.trim() || 'New folder', p: norm(parent) }); }, EVENT);
      return i;
    },

    rename(id, name) {
      store.update(() => { const d = get(id); if (d && name.trim()) d.n = name.trim(); }, EVENT);
    },

    // Deleting a folder keeps its contents: they move up to the parent.
    remove(id) {
      const d = get(id);
      if (!d) return;
      store.update((s) => {
        for (const c of s.dirs) if (c.p === id) c.p = norm(d.p);
        for (const sub of s.subs) if (sub.d === id) sub.d = norm(d.p) || undefined;
        s.dirs = s.dirs.filter((x) => x.i !== id);
      }, EVENT);
    },

    moveSub(url, folderId) {
      store.update((s) => {
        const sub = s.subs.find((x) => x.u === url);
        if (sub) { if (folderId) sub.d = folderId; else delete sub.d; }
      }, EVENT);
    },

    moveFolder(id, parent) {
      parent = norm(parent);
      if (parent && descendants(id).has(parent)) throw new Error("A folder can't go inside itself.");
      store.update(() => { const d = get(id); if (d) d.p = parent; }, EVENT);
    },

    // Clean up references to folders that no longer exist (e.g. after restoring a backup).
    repair() {
      const ids = new Set(dirs().map((d) => d.i));
      let changed = false;
      for (const d of dirs()) if (d.p && !ids.has(d.p)) { d.p = null; changed = true; }
      for (const s of store.state.subs) if (s.d && !ids.has(s.d)) { delete s.d; changed = true; }
      if (changed) store.update(() => {}, EVENT);
    },
  };
  return api;
}
