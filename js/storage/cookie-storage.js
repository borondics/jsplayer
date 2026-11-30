// Storage adapter that keeps data in first-party cookies, split into chunks.
// Interface shared by all adapters: { kind, maxBytes, available(), load(key), save(key, obj), clear(key) }.
// save() resolves to the encoded size and throws { code: 'QUOTA' } when over budget.

import { encode, encodeSync, decode } from './codec.js';

export function createCookieStorage({
  prefix = 'pp',
  maxBytes = 6000,
  maxAgeDays = 400,
  chunkSize = 3800, // each cookie must stay under ~4096 bytes including its name
  path = location.pathname.replace(/[^/]*$/, '') || '/', // scope to the app folder
} = {}) {
  const readJar = () => {
    const jar = {};
    for (const part of document.cookie.split(/;\s*/)) {
      if (!part) continue;
      const i = part.indexOf('=');
      jar[part.slice(0, i)] = part.slice(i + 1);
    }
    return jar;
  };

  const write = (name, value, maxAgeSec) => {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${value}; Path=${path}; Max-Age=${maxAgeSec}; SameSite=Strict${secure}`;
  };

  const countName = (key) => `${prefix}_${key}_n`;
  const chunkName = (key, i) => `${prefix}_${key}_${i}`;

  function writeString(key, s) {
    if (s.length > maxBytes) {
      throw Object.assign(new Error(`State is ${s.length} chars, budget ${maxBytes}`), { code: 'QUOTA', size: s.length });
    }
    const oldN = parseInt(readJar()[countName(key)] || '0', 10);
    const parts = [];
    for (let i = 0; i < s.length; i += chunkSize) parts.push(s.slice(i, i + chunkSize));
    const age = maxAgeDays * 86400;
    parts.forEach((p, i) => write(chunkName(key, i), p, age));
    write(countName(key), String(parts.length), age);
    for (let i = parts.length; i < oldN; i++) write(chunkName(key, i), '', 0);
    return s.length;
  }

  return {
    kind: 'cookie',
    maxBytes,

    // False when the browser blocks cookies for this site (then nothing can be saved).
    available() {
      try {
        const name = `${prefix}_probe`;
        write(name, '1', 60);
        const ok = readJar()[name] === '1';
        write(name, '', 0);
        return ok;
      } catch { return false; }
    },

    async load(key) {
      const jar = readJar();
      const n = parseInt(jar[countName(key)] || '0', 10);
      if (!n) return null;
      let s = '';
      for (let i = 0; i < n; i++) {
        const part = jar[chunkName(key, i)];
        if (part == null) return null; // incomplete set; treat as empty
        s += part;
      }
      try { return await decode(s); } catch (e) { console.warn('[cookie-storage] decode failed', e); return null; }
    },

    async save(key, obj) { return writeString(key, await encode(obj)); },

    // Used on page unload; returns false if the uncompressed state doesn't fit.
    saveSync(key, obj) {
      try { writeString(key, encodeSync(obj)); return true; } catch { return false; }
    },

    async clear(key) {
      const n = parseInt(readJar()[countName(key)] || '0', 10);
      for (let i = 0; i < n; i++) write(chunkName(key, i), '', 0);
      write(countName(key), '', 0);
    },
  };
}
