// Access to the user's music folder.
//
// Browsers never reveal real paths. Chrome/Edge (desktop) offer the File System
// Access API: the user picks a folder once and we keep the *handle* in IndexedDB
// (handles can't be stored in cookies). On later visits the browser may ask
// again with one click. Other browsers fall back to a one-off folder/file picker.
import { idb } from '../core/idb.js';

const KEY = 'music-folder';

export const canRememberFolder = typeof window.showDirectoryPicker === 'function';

export async function pickFolder() {
  const handle = await window.showDirectoryPicker({ id: 'podplayer-music', mode: 'read', startIn: 'music' });
  await idb.set('kv', KEY, handle);
  return handle;
}

export async function savedFolder() {
  if (!canRememberFolder) return null;
  try { return (await idb.get('kv', KEY)) || null; } catch { return null; }
}

// 'granted' | 'prompt' | 'denied'. request=true must run inside a click handler.
export async function folderPermission(handle, request = false) {
  const opts = { mode: 'read' };
  let state = await handle.queryPermission(opts);
  if (state === 'prompt' && request) state = await handle.requestPermission(opts);
  return state;
}

export async function forgetFolder() {
  try { await idb.del('kv', KEY); } catch { /* ignore */ }
}

// Fallback picker. directory=true selects a whole folder where supported.
export function pickFiles({ directory = true } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'audio/*,video/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.mkv,.mov';
    if (directory) input.webkitdirectory = true;
    input.addEventListener('change', () => resolve([...input.files]));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
