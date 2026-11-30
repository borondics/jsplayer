// Alternative adapter: localStorage (~5 MB, not sent to the server).
// Same interface as cookie-storage.js, so switching is one line in config.js.

import { encode, encodeSync, decode } from './codec.js';

export function createLocalStorage({ prefix = 'pp', maxBytes = 4_000_000 } = {}) {
  const k = (key) => `${prefix}_${key}`;
  return {
    kind: 'local',
    maxBytes,
    // False when site data is blocked (Firefox then throws "The operation is insecure").
    available() {
      try { localStorage.setItem(k('probe'), '1'); localStorage.removeItem(k('probe')); return true; } catch { return false; }
    },
    async load(key) {
      try { return await decode(localStorage.getItem(k(key))); } catch { return null; }
    },
    async save(key, obj) {
      const s = await encode(obj);
      if (s.length > maxBytes) throw Object.assign(new Error('quota'), { code: 'QUOTA', size: s.length });
      localStorage.setItem(k(key), s);
      return s.length;
    },
    saveSync(key, obj) { try { localStorage.setItem(k(key), encodeSync(obj)); return true; } catch { return false; } },
    async clear(key) { try { localStorage.removeItem(k(key)); } catch { /* blocked */ } },
  };
}
