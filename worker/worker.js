// Podplayer proxy — Cloudflare Worker (free tier is plenty for personal use).
//
//   GET /?url=<encoded feed or audio URL>   CORS proxy (passes Range for audio)
//   GET /search?q=<term>                     Podcast Index search relay (optional)
//   GET /health                              {"ok":true,...} for setup checks
//
// Settings (wrangler.toml [vars] / secrets):
//   ALLOWED_ORIGINS  comma-separated origins allowed to use the proxy, e.g. "https://you.github.io"
//                    (strongly recommended, otherwise any website can use your proxy;
//                    non-browser clients can fake Origin, so this isn't authentication)
//   PI_KEY, PI_SECRET  Podcast Index API credentials (wrangler secret put PI_KEY …)

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length && !allowed.includes(origin)) return new Response('Origin not allowed', { status: 403 });

    const cors = {
      'Access-Control-Allow-Origin': origin || '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type, Accept-Ranges',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return json({ ok: true, podcastIndex: !!(env.PI_KEY && env.PI_SECRET), origins: allowed }, 200, cors);
    }
    try {
      if (url.pathname.replace(/\/$/, '') === '/search') return withCors(await search(url.searchParams.get('q'), env), cors);
      return withCors(await proxy(url.searchParams.get('url'), request), cors);
    } catch (e) {
      return new Response(`Proxy error: ${e.message}`, { status: 502, headers: cors });
    }
  },
};

async function proxy(target, request) {
  if (!target) return new Response('Missing ?url=', { status: 400 });
  let t;
  try { t = new URL(target); } catch { return new Response('Bad url', { status: 400 }); }
  if (!/^https?:$/.test(t.protocol)) return new Response('Only http(s) URLs', { status: 400 });

  const headers = { 'User-Agent': 'Podplayer/1.0 (+https://github.com/)', 'Accept': '*/*' };
  const range = request.headers.get('Range');
  if (range) headers['Range'] = range;
  return fetch(t.href, { method: request.method, headers, redirect: 'follow', cf: { cacheTtl: range ? 0 : 300 } });
}

async function search(q, env) {
  if (!q) return json({ feeds: [] });
  if (!env.PI_KEY || !env.PI_SECRET) return json({ error: 'Podcast Index keys not configured' }, 501);
  const date = Math.floor(Date.now() / 1000).toString();
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(env.PI_KEY + env.PI_SECRET + date));
  const auth = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const res = await fetch(`https://api.podcastindex.org/api/1.0/search/byterm?max=30&q=${encodeURIComponent(q)}`, {
    headers: { 'X-Auth-Key': env.PI_KEY, 'X-Auth-Date': date, 'Authorization': auth, 'User-Agent': 'Podplayer/1.0' },
  });
  return new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } });
}

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...extra } });
}

function withCors(res, cors) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  out.headers.delete('Set-Cookie');
  return out;
}
