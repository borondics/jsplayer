// Reads song metadata from audio files, in the browser, without libraries.
// Supports ID3v2.2/2.3/2.4 + ID3v1 (MP3), FLAC (Vorbis comments, pictures,
// duration), Ogg Vorbis/Opus comments and MP4/M4A (iTunes atoms, duration).
//
// readTags(file, { picture }) -> { title, artist, albumArtist, album, track, disc,
//   year, duration, hasPicture, picture?: { mime, data: Uint8Array } }

const dec = (label) => { try { return new TextDecoder(label); } catch { return new TextDecoder(); } };
const utf8 = dec('utf-8'), latin1 = dec('latin1'), utf16le = dec('utf-16le'), utf16be = dec('utf-16be');
const read = async (file, start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer());
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
const num = (s) => { const n = parseInt(String(s || ''), 10); return Number.isFinite(n) && n > 0 ? n : undefined; };
const clean = (s) => (s || '').replace(/\0/g, '').trim() || undefined;

const MAX_SCAN = 1 << 20;       // bytes read when only text tags are needed
const MAX_PICTURE = 24 << 20;   // bytes read when cover art is wanted

export async function readTags(file, { picture = false } = {}) {
  const head = await read(file, 0, 12);
  const magic = String.fromCharCode(...head.subarray(0, 4));
  let tags = null;
  try {
    if (magic.startsWith('ID3')) tags = await readId3v2(file, head, picture);
    else if (magic === 'fLaC') tags = await readFlac(file, picture);
    else if (magic === 'OggS') tags = await readOgg(file, picture);
    else if (String.fromCharCode(...head.subarray(4, 8)) === 'ftyp') tags = await readMp4(file, picture);
  } catch (e) { console.warn('[tags] failed for', file.name, e); }
  tags ||= {};
  // MP3 without ID3v2 (or missing fields): try ID3v1 at the end.
  if (!tags.title && /\.mp3$/i.test(file.name) && file.size > 128) {
    try { Object.assign(tags, { ...(await readId3v1(file)), ...tags }); } catch { /* ignore */ }
  }
  return tags;
}

// ---------- ID3v2 ----------
function decodeText(bytes, enc) {
  let s;
  if (enc === 0) s = latin1.decode(bytes);
  else if (enc === 1) {
    if (bytes[0] === 0xfe && bytes[1] === 0xff) s = utf16be.decode(bytes.subarray(2));
    else if (bytes[0] === 0xff && bytes[1] === 0xfe) s = utf16le.decode(bytes.subarray(2));
    else s = utf16le.decode(bytes);
  } else if (enc === 2) s = utf16be.decode(bytes);
  else s = utf8.decode(bytes);
  return clean(s.split('\0')[0]);
}

const ID3_TEXT = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist',
  TALB: 'album', TAL: 'album', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc',
  TYER: 'year', TYE: 'year', TDRC: 'year', TLEN: 'length', TLE: 'length',
};

async function readId3v2(file, head, wantPicture) {
  const ver = head[3], flags = head[5], size = syncsafe(head, 6);
  const b = await read(file, 10, 10 + Math.min(size, wantPicture ? MAX_PICTURE : MAX_SCAN));
  const out = {};
  let off = 0;
  if (flags & 0x40) off += ver === 4 ? syncsafe(b, 0) : u32(b, 0) + 4; // extended header
  const idLen = ver === 2 ? 3 : 4, hdrLen = ver === 2 ? 6 : 10;

  while (off + hdrLen <= b.length) {
    const id = String.fromCharCode(...b.subarray(off, off + idLen));
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break; // padding reached
    const fsize = ver === 2 ? (b[off + 3] << 16) | (b[off + 4] << 8) | b[off + 5]
      : ver === 4 ? syncsafe(b, off + 4) : u32(b, off + 4);
    const start = off + hdrLen, end = start + fsize;
    if (fsize <= 0) break;
    if (end > b.length) { if (id === 'APIC' || id === 'PIC') out.hasPicture = true; break; }
    let data = b.subarray(start, end);
    if (ver === 4 && (b[off + 9] & 0x01)) data = data.subarray(4); // data length indicator

    if (ID3_TEXT[id]) out[ID3_TEXT[id]] ??= decodeText(data.subarray(1), data[0]);
    else if (id === 'APIC' || id === 'PIC') {
      out.hasPicture = true;
      if (wantPicture && !out.picture) out.picture = parseApic(id, data);
    }
    off = end;
  }
  return normalise(out);
}

function parseApic(id, data) {
  const enc = data[0];
  let p = 1, mime;
  if (id === 'PIC') { mime = latin1.decode(data.subarray(1, 4)).toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'; p = 4; }
  else {
    const z = data.indexOf(0, p);
    mime = latin1.decode(data.subarray(p, z)).toLowerCase() || 'image/jpeg';
    if (!mime.includes('/')) mime = `image/${mime === 'jpg' ? 'jpeg' : mime}`;
    p = z + 1;
  }
  p += 1; // picture type
  if (enc === 1 || enc === 2) { while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2; p += 2; }
  else { while (p < data.length && data[p] !== 0) p++; p++; }
  return { mime, data: data.slice(p) };
}

async function readId3v1(file) {
  const b = await read(file, file.size - 128, file.size);
  if (b[0] !== 0x54 || b[1] !== 0x41 || b[2] !== 0x47) return {}; // 'TAG'
  const t = (s, e) => clean(latin1.decode(b.subarray(s, e)));
  return { title: t(3, 33), artist: t(33, 63), album: t(63, 93), year: t(93, 97), track: b[125] === 0 && b[126] ? b[126] : undefined };
}

// ---------- Vorbis comments (FLAC / Ogg) ----------
const VORBIS = { TITLE: 'title', ARTIST: 'artist', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist',
  ALBUM: 'album', TRACKNUMBER: 'track', DISCNUMBER: 'disc', DATE: 'year', YEAR: 'year' };

function parseVorbisComments(b, out, wantPicture) {
  let off = 4 + u32le(b, 0);
  if (off + 4 > b.length) return;
  const count = u32le(b, off); off += 4;
  for (let i = 0; i < count && off + 4 <= b.length; i++) {
    const len = u32le(b, off); off += 4;
    if (off + len > b.length) break;
    const entry = b.subarray(off, off + len); off += len;
    const eq = entry.indexOf(0x3d); // '='
    if (eq < 0) continue;
    const key = latin1.decode(entry.subarray(0, eq)).toUpperCase();
    if (key === 'METADATA_BLOCK_PICTURE') {
      out.hasPicture = true;
      if (wantPicture && !out.picture) {
        try {
          const bin = atob(latin1.decode(entry.subarray(eq + 1)));
          out.picture = parseFlacPicture(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
        } catch { /* ignore */ }
      }
    } else if (VORBIS[key]) out[VORBIS[key]] ??= clean(utf8.decode(entry.subarray(eq + 1)));
  }
}

function parseFlacPicture(b) {
  let o = 4;
  const mimeLen = u32(b, o); o += 4;
  const mime = latin1.decode(b.subarray(o, o + mimeLen)) || 'image/jpeg'; o += mimeLen;
  const descLen = u32(b, o); o += 4 + descLen + 16;
  const len = u32(b, o); o += 4;
  return { mime, data: b.slice(o, o + len) };
}

async function readFlac(file, wantPicture) {
  const b = await read(file, 0, Math.min(file.size, wantPicture ? MAX_PICTURE : MAX_SCAN));
  const out = {};
  let off = 4;
  while (off + 4 <= b.length) {
    const hdr = b[off];
    const type = hdr & 0x7f, len = (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3];
    const s = off + 4, e = s + len;
    if (type === 0 && e <= b.length) {
      const rate = (b[s + 10] << 12) | (b[s + 11] << 4) | (b[s + 12] >> 4);
      const samples = (b[s + 13] & 0x0f) * 2 ** 32 + u32(b, s + 14);
      if (rate) out.duration = samples / rate;
    } else if (type === 4 && e <= b.length) parseVorbisComments(b.subarray(s, e), out, false);
    else if (type === 6) {
      out.hasPicture = true;
      if (wantPicture && e <= b.length && !out.picture) out.picture = parseFlacPicture(b.subarray(s, e));
    }
    off = e;
    if (hdr & 0x80) break; // last metadata block
  }
  return normalise(out);
}

async function readOgg(file, wantPicture) {
  const b = await read(file, 0, Math.min(file.size, wantPicture ? MAX_PICTURE : 256 << 10));
  const out = {};
  const find = (sig) => {
    outer: for (let i = 0; i <= b.length - sig.length; i++) {
      for (let j = 0; j < sig.length; j++) if (b[i + j] !== sig[j]) continue outer;
      return i + sig.length;
    }
    return -1;
  };
  let at = find([0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]); // \x03vorbis
  if (at < 0) at = find([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73]); // OpusTags
  if (at >= 0) parseVorbisComments(b.subarray(at), out, wantPicture);
  return normalise(out);
}

// ---------- MP4 / M4A ----------
async function readMp4(file, wantPicture) {
  let off = 0, moov = null;
  while (off + 8 <= file.size) {
    const h = await read(file, off, off + 16);
    let size = u32(h, 0), hdr = 8;
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (size === 1) { size = u32(h, 8) * 2 ** 32 + u32(h, 12); hdr = 16; } else if (size === 0) size = file.size - off;
    if (size < hdr) break;
    if (type === 'moov') { if (size <= 64 << 20) moov = await read(file, off + hdr, off + size); break; }
    off += size;
  }
  if (!moov) return null;
  const out = {};
  const each = (start, end, fn) => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(moov, o), hdr = 8;
      const type = String.fromCharCode(moov[o + 4], moov[o + 5], moov[o + 6], moov[o + 7]);
      if (size === 1) { size = u32(moov, o + 8) * 2 ** 32 + u32(moov, o + 12); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      fn(type, o + hdr, o + size);
      o += size;
    }
  };
  const ITEMS = { '©nam': 'title', '©ART': 'artist', aART: 'albumArtist', '©alb': 'album', '©day': 'year' };
  each(0, moov.length, (type, s, e) => {
    if (type === 'mvhd') {
      const v = moov[s];
      const scale = v === 1 ? u32(moov, s + 20) : u32(moov, s + 12);
      const dur = v === 1 ? u32(moov, s + 24) * 2 ** 32 + u32(moov, s + 28) : u32(moov, s + 16);
      if (scale) out.duration = dur / scale;
    }
    if (type !== 'udta') return;
    each(s, e, (t2, s2, e2) => {
      if (t2 !== 'meta') return;
      each(s2 + 4, e2, (t3, s3, e3) => { // meta is a "full box": skip version/flags
        if (t3 !== 'ilst') return;
        each(s3, e3, (key, s4, e4) => each(s4, e4, (dt, ds, de) => {
          if (dt !== 'data') return;
          const kind = u32(moov, ds) & 0xffffff;
          const val = moov.subarray(ds + 8, de);
          if (ITEMS[key]) out[ITEMS[key]] ??= clean(utf8.decode(val));
          else if (key === 'trkn' && val.length >= 4) out.track ??= (val[2] << 8) | val[3];
          else if (key === 'disk' && val.length >= 4) out.disc ??= (val[2] << 8) | val[3];
          else if (key === 'covr') {
            out.hasPicture = true;
            if (wantPicture && !out.picture) out.picture = { mime: kind === 14 ? 'image/png' : 'image/jpeg', data: val.slice() };
          }
        }));
      });
    });
  });
  return normalise(out);
}

function normalise(t) {
  const out = { ...t };
  out.track = num(t.track);
  out.disc = num(t.disc);
  out.year = t.year ? String(t.year).slice(0, 4) : undefined;
  if (!out.duration && t.length) out.duration = num(t.length) / 1000;
  delete out.length;
  return out;
}
