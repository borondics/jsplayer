// DOM helpers. h() builds elements safely (text is always text, never HTML).

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const ICONS = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  back: 'M11 18V6l-8.5 6zm.5-6l8.5 6V6z',
  fwd: 'M4 18l8.5-6L4 6zm9-12v12l8.5-6z',
  home: 'M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z',
  search: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  queue: 'M3 6h13v2H3zm0 5h13v2H3zm0 5h9v2H3zm14-2l5 3-5 3z',
  download: 'M11 3h2v9l3.5-3.5 1.4 1.4L12 15.8 6.1 9.9l1.4-1.4L11 12zM5 18h14v2H5z',
  settings: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm8.9 5.5l-2-.4a7 7 0 0 1-.7 1.6l1.2 1.7-1.6 1.6-1.7-1.2a7 7 0 0 1-1.6.7l-.4 2h-2.2l-.4-2a7 7 0 0 1-1.6-.7l-1.7 1.2-1.6-1.6 1.2-1.7a7 7 0 0 1-.7-1.6l-2-.4v-2.2l2-.4a7 7 0 0 1 .7-1.6L4.4 6.6 6 5l1.7 1.2a7 7 0 0 1 1.6-.7l.4-2h2.2l.4 2a7 7 0 0 1 1.6.7L15.6 5l1.6 1.6-1.2 1.7a7 7 0 0 1 .7 1.6l2 .4z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  check: 'M9 16.2l-4.2-4.2-1.4 1.4L9 19 21 7l-1.4-1.4z',
  close: 'M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z',
  up: 'M12 6l6 6-1.4 1.4L12 8.8l-4.6 4.6L6 12z',
  down: 'M12 18l-6-6 1.4-1.4 4.6 4.6 4.6-4.6L18 12z',
  refresh: 'M17.7 6.3A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.2L13 11h7V4z',
  moon: 'M14 3a9 9 0 1 0 7 14.5A8 8 0 0 1 14 3z',
  trash: 'M7 6h10l-1 14H8zM9 3h6l1 2h4v2H4V5h4z',
  expand: 'M7 14l5-5 5 5z',
  folder: 'M3 5h7l2 2h9v12H3z',
  prevSection: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
  nextSection: 'M6 18l8.5-6L6 6zM16 6h2v12h-2z',
  music: 'M12 3v10.6A4 4 0 1 0 14 17V7h5V3z',
  more: 'M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  arrowUp: 'M11 20V7.8l-5.6 5.6L4 12l8-8 8 8-1.4 1.4L13 7.8V20z',
};

export function icon(name, size = 22) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

export function iconButton(name, label, onClick, extra = {}) {
  return h('button', { class: `icon-btn ${extra.class || ''}`, title: label, 'aria-label': label, onclick: onClick, type: 'button' }, icon(name, extra.size));
}

// 1×1 transparent GIF: shown when artwork is missing so the placeholder background
// shows, instead of the browser's broken-image icon and alt text.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function img(src, alt = '', cls = 'art') {
  const el = h('img', { class: cls, alt, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  el.addEventListener('error', () => { el.src = BLANK; el.classList.add('art-missing'); }, { once: true });
  if (src) el.src = src;
  else { el.src = BLANK; el.classList.add('art-missing'); }
  return el;
}
