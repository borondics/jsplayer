// Turns a JS object into a compact, cookie-safe string and back.
// Uses deflate (CompressionStream) when available; base64url keeps it cookie-safe.

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes, StreamCtor, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new StreamCtor(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const canCompress = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

export async function encode(obj) {
  const raw = enc.encode(JSON.stringify(obj));
  if (canCompress) {
    try { return 'z' + toB64u(await pipe(raw, CompressionStream, 'deflate-raw')); } catch { /* fall through */ }
  }
  return 'j' + toB64u(raw);
}

// Synchronous, uncompressed variant for page unload (async compression can't finish then).
export function encodeSync(obj) {
  return 'j' + toB64u(enc.encode(JSON.stringify(obj)));
}

export async function decode(str) {
  if (!str) return null;
  const tag = str[0];
  const body = fromB64u(str.slice(1));
  const bytes = tag === 'z' ? await pipe(body, DecompressionStream, 'deflate-raw') : body;
  return JSON.parse(dec.decode(bytes));
}
