(async () => {
  const R = [];
  const t = async (name, fn) => {
    try { const r = await fn(); R.push([r === false ? 'FAIL' : 'PASS', name, r === false || r === true || r == null ? '' : String(r)]); }
    catch (e) { R.push(['FAIL', name, e && (e.stack || e.message || String(e)).split('\n').slice(0, 2).join(' | ')]); }
  };
  const eq = (a, b, msg = '') => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg} expected ${B} got ${A}`); return true; };
  const m = (p) => import('/js/' + p);

  const { sanitizeHtml, plainText } = await m('feeds/sanitize.js');
  const san = (h) => { const d = document.createElement('div'); d.append(sanitizeHtml(h)); return d.innerHTML; };
  const XSS = [
    '<script>alert(1)</script>ok', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>',
    '<a href=" JaVaScRiPt:alert(1)">x</a>', '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<p onclick="alert(1)" style="x">p</p>', '<svg><script>alert(1)</script></svg>', '<iframe src="https://e.com"></iframe>',
    '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
    '<form action="https://e.com"><button>x</button></form>', '<a href="https://ok.com" onmouseover="alert(1)">ok</a>',
    '<details open ontoggle=alert(1)>', '<object data="x">', '<base href="https://evil/">', '<meta http-equiv="refresh" content="0;url=https://evil">',
    '<a href="&#106;avascript:alert(1)">x</a>', '<a href="java\tscript:alert(1)">x</a>',
  ];
  await t('sanitize: no script/handlers/js-urls survive', () => {
    // Inspect the real output DOM: no dangerous elements, no attributes except a/href/target/rel, only http(s)/mailto links.
    const OK_TAGS = new Set(['P', 'BR', 'A', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'CODE', 'PRE', 'H3', 'H4', 'H5', 'H6', 'HR', 'SPAN', 'DIV']);
    const unsafe = (html) => { const d = document.createElement('div'); d.append(sanitizeHtml(html));
      return [...d.querySelectorAll('*')].some((el) => !OK_TAGS.has(el.tagName)
        || [...el.attributes].some((a) => !(el.tagName === 'A' && ['href', 'target', 'rel'].includes(a.name)))
        || (el.tagName === 'A' && el.hasAttribute('href') && !/^(https?:|mailto:)/i.test(el.getAttribute('href')))); };
    const bad = XSS.filter(unsafe).map((x) => [x, san(x)]);
    return bad.length ? (() => { throw new Error(JSON.stringify(bad)); })() : `${XSS.length} payloads`;
  });
  await t('sanitize: keeps safe markup, links get rel/target', () => {
    const o = san('<p>Hi <b>there</b> <a href="https://x.com/a">link</a></p><h1>T</h1>');
    return /<p>Hi <b>there<\/b> <a href="https:\/\/x.com\/a" target="_blank" rel="noopener noreferrer nofollow">link<\/a><\/p><h4>T<\/h4>/.test(o) || (() => { throw new Error(o); })();
  });
  await t('sanitize: plain text keeps newlines, escapes', () => eq(san('a < b & c\nnext'), 'a &lt; b &amp; c<br>next'));
  await t('sanitize: plain text containing "<b ...>" keeps all its words', () => eq(san('if a<b and b>c\nok'), 'if a&lt;b and b&gt;c<br>ok'));
  await t('sanitize: html with only <br> or a closing tag is still html', () => eq([san('one<br>two'), san('<b>bold</b> x')], ['one<br>two', '<b>bold</b> x']));
  await t('plainText strips + truncates', () => eq(plainText('<p>Hello <script>x</script><b>world</b></p>', 8), 'Hello w…'));

  const P = await m('feeds/parser.js');
  await t('parseTime', () => eq([P.parseTime('1:02:03'), P.parseTime('62:03'), P.parseTime('3723'), P.parseTime('00:01:20.500'), P.parseTime(''), P.parseTime('12.5')], [3723, 3723, 3723, 80.5, 0, 12.5]));
  const FEED = `﻿  <?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:pod="https://podcastindex.org/namespace/1.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:psc="http://podlove.org/simple-chapters">
<channel><title>Test &amp; Show</title><itunes:author>Me</itunes:author><itunes:image href="/art.jpg"/>
<item><title>Old</title><guid>g1</guid><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate><enclosure url="ep1.mp3" type="audio/mpeg" length="123"/><itunes:duration>1:00</itunes:duration>
  <psc:chapters><psc:chapter start="00:10:00" title="B"/><psc:chapter start="0" title="A"/></psc:chapters></item>
<item><title>New</title><guid>g2</guid><pubDate>Tue, 02 Jan 2024 00:00:00 GMT</pubDate><enclosure url="https://cdn/ep2.mp3"/><content:encoded><![CDATA[<p>notes</p>]]></content:encoded>
  <pod:transcript url="t.vtt" type="text/vtt"/><pod:chapters url="c.json" type="application/json+chapters"/></item>
<item><title>No audio</title></item>
</channel></rss>`;
  await t('parseFeed: BOM, relative urls, odd ns prefix, sort, chapters, skip no-enclosure', () => {
    const { podcast, episodes } = P.parseFeed(FEED, 'https://h.com/feed/rss.xml');
    eq(podcast.title, 'Test & Show'); eq(podcast.image, 'https://h.com/art.jpg');
    eq(episodes.map((e) => e.title), ['New', 'Old'], 'order');
    eq(episodes[1].audio, 'https://h.com/feed/ep1.mp3'); eq(episodes[1].duration, 60);
    eq(episodes[1].chapters, [{ start: 0, title: 'A' }, { start: 600, title: 'B' }]);
    eq(episodes[0].transcripts, [{ url: 'https://h.com/feed/t.vtt', type: 'text/vtt' }]);
    eq(episodes[0].chaptersUrl, 'https://h.com/feed/c.json'); eq(episodes[0].description, '<p>notes</p>');
    return true;
  });
  await t('parseFeed: rejects html and atom', () => {
    let a, b; try { P.parseFeed('<html><body>hi', 'x'); } catch (e) { a = e.message; }
    try { P.parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry/></feed>', 'x'); } catch (e) { b = e.message; }
    return (a && b) ? `${a} / ${b}` : false;
  });
  await t('parseFeed: same guid in two feeds -> different keys; stable across parses', () => {
    const a = P.parseFeed(FEED, 'https://a/f').episodes[0].key, a2 = P.parseFeed(FEED, 'https://a/f').episodes[0].key, b = P.parseFeed(FEED, 'https://b/f').episodes[0].key;
    return a === a2 && a !== b;
  });

  const C = await m('storage/codec.js');
  await t('codec round-trip (unicode, big)', async () => {
    const obj = { s: 'héllo 🎧 中文', n: [1, 2.5, null], big: 'x'.repeat(200000) };
    const z = await C.encode(obj); eq(await C.decode(z), obj); eq(await C.decode(C.encodeSync(obj)), obj);
    return `${z[0]} ${z.length} chars; cookie-safe=${/^[A-Za-z0-9_-]+$/.test(z)}`;
  });

  const { createCookieStorage } = await m('storage/cookie-storage.js');
  await t('cookie storage: chunks, shrink cleanup, load, clear', async () => {
    const s = createCookieStorage({ prefix: 'ut', maxBytes: 20000, chunkSize: 1000 });
    const rnd = () => Array.from({ length: 900 }, () => Math.random().toString(36).slice(2)).join(''); // incompressible-ish
    const big = { a: rnd().slice(0, 9000) };
    const n1 = await s.save('k', big);
    const cnt = () => document.cookie.split('; ').filter((c) => c.startsWith('ut_k_') && !c.startsWith('ut_k_n')).length;
    const c1 = cnt();
    eq(await s.load('k'), big);
    await s.save('k', { a: 1 }); const c2 = cnt();
    eq(await s.load('k'), { a: 1 });
    await s.clear('k'); const c3 = document.cookie.split('; ').filter((c) => c.startsWith('ut_')).length;
    eq(await s.load('k'), null);
    return c1 > 1 && c2 === 1 && c3 === 0 ? `${n1} chars in ${c1} chunks -> 1 -> 0` : `chunks ${c1}/${c2}/${c3}`;
  });
  await t('cookie storage: QUOTA error over budget', async () => {
    const s = createCookieStorage({ prefix: 'uq', maxBytes: 100 });
    try { await s.save('k', { a: Array.from({ length: 50 }, () => Math.random()) }); return false; } catch (e) { return e.code === 'QUOTA'; }
  });
  await t('cookie storage: corrupt cookie -> null, no throw', async () => {
    document.cookie = 'uc_k_n=1; Path=/'; document.cookie = 'uc_k_0=z%%%garbage; Path=/';
    const s = createCookieStorage({ prefix: 'uc', path: '/' }); const r = await s.load('k'); await s.clear('k'); return r === null;
  });

  const O = await m('opml/opml.js');
  const { createStore, defaultState } = await m('core/store.js');
  const { Emitter } = await m('core/events.js');
  const memStorage = () => { let v = null; return { kind: 'mem', maxBytes: 6000, load: async () => v, save: async (_k, o) => { v = JSON.parse(JSON.stringify(o)); return 1; }, clear: async () => { v = null; } }; };
  const cfg = { proxyUrl: '', searchProvider: 'itunes', podcastIndexEndpoint: '', skipBack: 15, skipForward: 30, maxProgressEntries: 400 };
  await t('store.replace with backup missing some settings keeps defaults', async () => {
    const st = createStore({ storage: memStorage(), config: cfg, bus: new Emitter() }); await st.init();
    await st.replace({ subs: [{ u: 'https://x', t: 'X' }], set: { speed: 1.5 } });
    return eq({ skipB: st.state.set.skipB, skipF: st.state.set.skipF, speed: st.state.set.speed }, { skipB: 15, skipF: 30, speed: 1.5 }, 'set after replace:');
  });
  await t('store.replace rejects non-object junk gracefully', async () => {
    const st = createStore({ storage: memStorage(), config: cfg, bus: new Emitter() }); await st.init();
    await st.replace({ subs: 'nope', prog: null });
    return Array.isArray(st.state.subs) && st.state.prog && typeof st.state.prog === 'object' ? true : `subs=${JSON.stringify(st.state.subs)} prog=${JSON.stringify(st.state.prog)}`;
  });
  await t('store prunes progress over maxProgressEntries', async () => {
    const st = createStore({ storage: memStorage(), config: { ...cfg, maxProgressEntries: 10 }, bus: new Emitter() }); await st.init();
    st.update((s) => { for (let i = 0; i < 25; i++) s.prog['k' + i] = [1, 2, 0, i]; }); await st.flush();
    const keys = Object.keys(st.state.prog); return keys.length <= 10 && keys.includes('k24') && !keys.includes('k0') ? `${keys.length} kept, newest kept` : false;
  });

  await t('OPML round-trip with special chars + nested outlines', () => {
    const subs = [{ u: 'https://a.com/f?x=1&y=2', t: 'A & "B" <C>' }, { u: 'http://b.com/rss', t: 'Ünï' }];
    const back = O.importOpml(O.exportOpml(subs));
    eq(back, subs);
    const nested = O.importOpml('<opml><body><outline text="folder"><outline xmlUrl="https://n/f" text="N"/><outline xmlUrl="javascript:x"/></outline></body></opml>');
    return eq(nested, [{ u: 'https://n/f', t: 'N' }]);
  });
  await t('OPML: invalid -> error', () => { try { O.importOpml('not xml <'); return false; } catch (e) { return e.message; } });
  await t('backup: restores files made under the old name (podplayer)', () => eq(O.importBackup('{"app":"podplayer","state":{"subs":[]}}'), { subs: [] }));
  await t('backup: new backups are marked jsplayer', () => JSON.parse(O.exportBackup({})).app === 'jsplayer');
  await t('backup: rejects foreign JSON', () => { try { O.importBackup('{"a":1}'); return false; } catch (e) { return e.message; } });


  await t('store: when storage is full, positions are kept and the warning fires once', async () => {
    const bus = new Emitter(); let warnings = 0; bus.on('storage:full', () => warnings++);
    const sto = memStorage(); const save = sto.save;
    sto.save = async (k, o) => { if (o.subs.length > 2) throw Object.assign(new Error('full'), { code: 'QUOTA' }); return save(k, o); };
    const st = createStore({ storage: sto, config: cfg, bus }); await st.init();
    st.update((s) => { for (let i = 0; i < 5; i++) s.prog['k' + i] = [i, 9, 0, i]; s.subs.push({ u: 'https://1', t: '1' }); }); await st.flush();
    st.update((s) => { s.subs.push({ u: 'https://2', t: '2' }, { u: 'https://3', t: '3' }); }); await st.flush();
    st.update((s) => { s.prog.k9 = [1, 2, 0, 9]; }); await st.flush();
    const kept = Object.keys(st.state.prog).length;
    st.update((s) => { s.subs.pop(); }); await st.flush(); // fits again
    st.update((s) => { s.subs.push({ u: 'https://4', t: '4' }); }); await st.flush(); // full again -> warn again
    return eq([kept, warnings], [6, 2]);
  });
  await t('store.replace keeps a full real backup intact', async () => {
    const st = createStore({ storage: memStorage(), config: cfg, bus: new Emitter() }); await st.init();
    const full = { v: 1, subs: [{ u: 'https://x', t: 'X', a: 1, d: 'f1' }], dirs: [{ i: 'f1', n: 'F', p: null }],
      music: { folder: 'M', mode: 'handle', shuffle: 1, repeat: 'all' }, prog: { k: [1, 2, 0, 3] }, queue: [{ f: 'https://x', e: 'k' }],
      now: { f: 'https://x', e: 'k' }, set: { speed: 1.5, proxy: 'https://p/?url=', search: 'podcastindex', piEndpoint: 'https://p/search', skipB: 10, skipF: 45, barHidden: true, ddgTip: true } };
    const { importBackup, exportBackup } = O;
    await st.replace(importBackup(exportBackup(full)));
    return eq(st.state, full);
  });
  await t('store.init with junk cookie data -> defaults', async () => {
    const sto = memStorage(); await sto.save('state', { subs: [null, { u: 'https://ok' }, 5], set: { skipB: 'x', speed: 2 }, prog: [1], now: 'x' });
    const st = createStore({ storage: sto, config: cfg, bus: new Emitter() }); await st.init();
    return eq([st.state.subs, st.state.set.skipB, st.state.set.speed, st.state.prog, st.state.now], [[{ u: 'https://ok', t: 'https://ok' }], 15, 2, {}, null]);
  });

  const Rt = await m('ui/router.js');
  await t('router round-trips urls with slashes/#/%', () => {
    const url = 'https://x.com/a/b?c=1#frag%20'; const h = Rt.link('podcast', url);
    return eq(Rt.parseRoute(h), { name: 'podcast', params: [url] });
  });
  await t('router tolerates bad % escapes', () => eq(Rt.parseRoute('#/search/100%'), { name: 'search', params: ['100%'] }));

  const F = await m('ui/format.js');
  await t('format helpers on edge input', () => eq(
    [F.formatBytes(-5), F.formatBytes(Infinity), F.formatBytes(NaN), F.formatBytes(3725),
     F.formatDuration(Infinity), F.formatDuration(-1), F.formatDuration(3725), F.formatDuration(7199), F.formatDuration(3599), F.formatDuration(45),
     F.formatDate(NaN), F.formatDate('garbage'), F.formatTime(Infinity), F.formatTime(3725)],
    ['0 B', '0 B', '0 B', '3.6 KB', '', '', '1 h 2 min', '2 h 0 min', '1 h 0 min', '1 min', '', '', '0:00', '1:02:05']));

  const U = await m('core/util.js');
  await t('mapLimit keeps order, captures errors, respects limit', async () => {
    let active = 0, peak = 0;
    const r = await U.mapLimit([5, 1, 3, 'x', 2], 2, async (v) => { active++; peak = Math.max(peak, active); await new Promise((s) => setTimeout(s, typeof v === 'number' ? v * 5 : 1)); active--; if (v === 'x') throw new Error('boom'); return v * 2; });
    return eq([r[0], r[1], r[2], r[3] instanceof Error, r[4], peak], [10, 2, 6, true, 4, 2]);
  });
  await t('normalizeUrl', () => eq([U.normalizeUrl(' HTTPS://X.com/a '), U.normalizeUrl('not a url ')], ['https://x.com/a', 'not a url']));

  return R;
})()
