// Finds audio files in a folder handle (recursively) or in a picked FileList.
// Entries: { path: 'Artist/Album/01 Song.mp3', name, kind: 'audio'|'video', handle?, file? }

export const AUDIO_RE = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav)$/i;
export const VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|ogv)$/i;
const MEDIA_RE = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|mp4|m4v|mov|webm|mkv|ogv)$/i;
export const kindOf = (name) => (VIDEO_RE.test(name) ? 'video' : 'audio');

export async function scanHandle(dir, onFound, prefix = '') {
  const out = [];
  for await (const [name, handle] of dir.entries()) {
    if (name.startsWith('.')) continue; // skip hidden folders/files
    const path = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') out.push(...await scanHandle(handle, onFound, path));
    else if (MEDIA_RE.test(name)) { out.push({ path, name, kind: kindOf(name), handle }); onFound?.(out.length); }
  }
  return out;
}

export function scanFileList(files) {
  const hidden = (f) => (f.webkitRelativePath || f.name).split('/').some((part) => part.startsWith('.'));
  const audio = files.filter((f) => MEDIA_RE.test(f.name) && !hidden(f));
  const paths = audio.map((f) => f.webkitRelativePath || f.name);
  // Drop the picked folder's own name so paths start inside it (like handle mode).
  const first = paths[0]?.split('/')[0];
  const shared = first && paths.every((p) => p.includes('/') && p.split('/')[0] === first);
  return audio.map((file, i) => {
    const path = shared ? paths[i].slice(first.length + 1) : paths[i];
    return { path, name: file.name, kind: kindOf(file.name), file };
  });
}

// Resolve 'a/b/c.mp3' to a file handle under the root folder.
export async function fileHandleAt(root, path) {
  const parts = path.split('/');
  let dir = root;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  return dir.getFileHandle(parts[parts.length - 1]);
}
