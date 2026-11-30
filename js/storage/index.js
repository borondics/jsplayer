// Picks the storage adapter. Add new adapters here (e.g. IndexedDB, remote sync).
import { createCookieStorage } from './cookie-storage.js';
import { createLocalStorage } from './local-storage.js';

export function createStorage(config) {
  switch (config.storage) {
    case 'local': return createLocalStorage({ prefix: config.cookie.prefix });
    case 'cookie':
    default: return createCookieStorage(config.cookie);
  }
}
