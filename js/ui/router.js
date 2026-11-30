// Minimal hash router: '#/podcast/<encodedFeedUrl>' -> { name: 'podcast', params: [feedUrl] }.
export function parseRoute(hash = location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { name: parts[0] || 'home', params: parts.slice(1) };
}

export function link(name, ...params) {
  return '#/' + [name, ...params.map((p) => encodeURIComponent(p))].join('/');
}

export function go(name, ...params) { location.hash = link(name, ...params); }
