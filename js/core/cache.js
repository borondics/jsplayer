// Safe access to the Cache API.
//
// The Cache API only works in a secure context (https, or http://localhost).
// Over plain http from another address (e.g. http://192.168.1.5:8000) Chrome hides
// `caches`, while Firefox and Safari expose it but throw "The operation is insecure".
// openCache() returns null in those cases so callers can fall back instead of crashing.

export const cacheAvailable = typeof caches !== 'undefined' && globalThis.isSecureContext !== false;

export async function openCache(name) {
  if (!cacheAvailable) return null;
  try { return await caches.open(name); } catch (e) {
    console.warn(`[cache] ${name} unavailable:`, e.message);
    return null;
  }
}

export async function deleteCache(name) {
  if (!cacheAvailable) return;
  try { await caches.delete(name); } catch { /* unavailable */ }
}
