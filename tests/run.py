#!/usr/bin/env python3
"""jsplayer test runner: drives headless Chrome over the DevTools protocol.

    python3 tests/run.py            # everything (needs internet for search/feed tests)
    python3 tests/run.py --offline  # only tests that don't touch the network

Needs Google Chrome and `pip install websocket-client`. Set CHROME=/path/to/chrome
if it isn't in the default macOS location. Firefox checks run too when Firefox is
installed (FIREFOX=/path/to/firefox to point at it). Screenshots go to tests/out/.
Exits non-zero if any test fails.
"""
import argparse, functools, http.server, json, os, socket, sys, threading, time, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(HERE, 'out')
sys.path.insert(0, HERE)
from cdp import Browser  # noqa: E402
import bidi  # noqa: E402

FEED = 'https://www.thescienceofeverything.net/feed.xml'  # a feed that allows CORS (no proxy needed)
results = []
OVERRIDES = {}  # URL path -> replacement file content, to simulate editing a file mid-test


def serve():
    """Serve the repo root on a free localhost port; returns the base URL."""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            body = OVERRIDES.get(self.path.split('?')[0])
            if body is None:
                return super().do_GET()
            ctype = 'text/javascript'
            if isinstance(body, tuple):
                body, ctype = body
            # Like http.server: Last-Modified but no Cache-Control, so browsers may reuse old copies.
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Last-Modified', 'Sat, 01 Jan 2000 00:00:00 GMT')
            self.end_headers()
            self.wfile.write(body)
    handler = functools.partial(Quiet, directory=ROOT)
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f'http://localhost:{port}/'


class Session:
    def __init__(self, base, port):
        self.base = base
        self.b = Browser(port=port)
        self.b.send('Emulation.setDeviceMetricsOverride', width=1100, height=900, deviceScaleFactor=1, mobile=False)
        self.js = self.b.js

    def errors(self, ignore=()):
        out = [f'{t}: {m[:250]}' for t, m in self.b.logs
               if t in ('error', 'exception', 'log.error') and not any(i in m for i in ignore)]
        self.b.logs.clear()
        return out

    def step(self, name, ok, detail='', ignore=()):
        ok = bool(ok)
        results.append((ok, name))
        print(f"[{'PASS' if ok else 'FAIL'}] {name} {detail}".rstrip())
        for e in self.errors(ignore):
            print('       ', e)

    def goto(self, route, settle=0.5):
        self.b.goto(self.base + '#/' + route, settle)

    def shot(self, name):
        os.makedirs(OUT, exist_ok=True)
        self.b.screenshot(os.path.join(OUT, name + '.png'))

    def close(self):
        self.b.close()


def run(title, fn, base, port):
    print(f'\n== {title}')
    s = Session(base, port)
    try:
        fn(s)
    except Exception as e:  # a crash in a suite counts as a failure
        results.append((False, f'{title} crashed'))
        print(f'[FAIL] {title} crashed: {e}')
    finally:
        s.close()


# ---------------------------------------------------------------- suites

def smoke(s):
    for v in ['', 'search', 'queue', 'media', 'downloads', 'settings', 'nope']:
        s.b.logs.clear()
        s.goto(v, 0.3)
        ok = s.b.wait_for("!!document.querySelector('#view > :not(noscript)') && !document.querySelector('#view > .loading')", 10)
        text = s.js("document.getElementById('view').innerText.replace(/\\s+/g,' ').slice(0,80)")
        s.step(f'view #/{v} renders', ok and 'needs JavaScript' not in text, f'— {text}')
        s.shot('view-' + (v or 'home'))


def unit(s):
    s.goto('queue', 1.0)
    s.b.wait_for('!!window.jsplayer', 10)
    for status, name, detail in s.js(open(os.path.join(HERE, 'unit.js')).read()):
        detail = ' '.join(detail.split())
        # The sanitizer test feeds XSS payloads to DOMParser; the page's CSP reports (and blocks) them.
        s.step(name, status == 'PASS', f'— {detail[:300]}' if detail else '', ignore=('Content Security Policy',))


def main_flow(s):
    s.goto('search/science')
    s.b.wait_for("document.querySelectorAll('.result').length > 0 || /Search failed|No results/.test(document.body.innerText)", 20)
    n = s.js("document.querySelectorAll('.result').length")
    s.step('Apple directory search returns results', n > 0, f'({n})')
    s.shot('search')

    s.goto('podcast/' + urllib.parse.quote(FEED, safe=''))
    s.b.wait_for("document.querySelectorAll('.episode-line').length > 0", 20)
    s.step('podcast page lists episodes', s.js("document.querySelectorAll('.episode-line').length") > 0)
    s.shot('podcast')

    s.js("[...document.querySelectorAll('.pod-head button')].find(x => /Subscribe/.test(x.textContent)).click()")
    s.b.wait_for('jsplayer.store.state.subs.length === 1', 5)
    s.b.pump(1.5)  # debounced save
    s.step('subscribing saves to cookies', s.js("document.cookie.includes('pp_state_n')"))

    s.js("document.querySelector('.episode-line .line-title').click()")
    s.step('episode page opens', s.b.wait_for("!!document.querySelector('.episode-page h1')", 10))
    s.js("document.querySelector('.episode-page .ep-play').click()")
    s.b.wait_for('jsplayer.player.playing && jsplayer.player.time > 0.5', 15)
    st = s.js('({playing: jsplayer.player.playing, t: jsplayer.player.time})')
    s.step('playback starts', st['playing'], json.dumps(st))
    s.shot('episode')

    s.js('jsplayer.player.seek(120)'); s.b.pump(2)
    s.js('jsplayer.player.toggle()'); s.b.pump(1)
    s.js("dispatchEvent(new Event('pagehide'))"); s.b.pump(1.5)
    key = s.js('jsplayer.player.episode?.key')
    s.goto('', 1.0)
    s.b.wait_for('!!window.jsplayer', 10)
    after = s.js(f'({{subs: jsplayer.store.state.subs.length, prog: jsplayer.store.state.prog[{json.dumps(key)}], now: !!jsplayer.store.state.now}})')
    s.step('subscription, position and current episode survive reload',
           after['subs'] == 1 and after['prog'] and after['prog'][0] >= 100 and after['now'], json.dumps(after))


def silent_wav(seconds=60, rate=8000):
    import struct
    data = b'\x80' * (seconds * rate)  # 8-bit mono silence
    return (b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, rate, rate, 1, 8)
            + b'data' + struct.pack('<I', len(data)) + data)


def serve_fixture_feed(base):
    """A tiny podcast feed + silent audio, served by the test server (no internet needed)."""
    items = ''.join(f"""<item><title>Fixture episode {i}</title><guid>fx-{i}</guid>
      <pubDate>Mon, 0{i} Jan 2024 00:00:00 GMT</pubDate><enclosure url="episode.wav" type="audio/wav" length="480044"/>
      <itunes:duration>60</itunes:duration><description>Notes for episode {i}.</description></item>""" for i in range(1, 4))
    feed = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
<title>Fixture Podcast</title><itunes:author>Tests</itunes:author>
<description>&lt;p&gt;An offline test podcast with a long enough About text to animate.&lt;/p&gt;&lt;p&gt;Second paragraph.&lt;/p&gt;</description>
{items}</channel></rss>"""
    OVERRIDES['/tests-fixture/feed.xml'] = (feed.encode(), 'application/rss+xml')
    OVERRIDES['/tests-fixture/episode.wav'] = (silent_wav(), 'audio/wav')
    return base + 'tests-fixture/feed.xml'


def shortcuts_and_animation(s):
    """Keyboard shortcuts, the ? overlay and animations, with a local fixture episode loaded."""
    fixture = serve_fixture_feed(s.base)
    try:
        s.goto('', 1.0); s.b.wait_for('!!window.jsplayer', 10)
        title = s.js(f"jsplayer.library.getFeed({json.dumps(fixture)}).then(d => (jsplayer.playback.play(d.episodes[0]), d.episodes[0].title))")
        s.step('fixture episode loads and plays', s.b.wait_for('jsplayer.player.playing', 10), f'({title})')
        s.js('jsplayer.player.toggle()')

        # P hides/shows the player bar (real key presses); typing "p" in a text field doesn't.
        def press(key):
            for t in ('keyDown', 'keyUp'):
                s.b.send('Input.dispatchKeyEvent', type=t, key=key, code='Key' + key.upper(), text=key if t == 'keyDown' else '',
                         windowsVirtualKeyCode=ord(key.upper()))
            s.b.pump(0.7)  # the bar slides out/in
        bar = "(() => ({shown: !document.querySelector('.player-bar').hidden, pad: document.body.classList.contains('has-player'), saved: jsplayer.store.state.set.barHidden}))()"
        s.b.wait_for("!document.querySelector('.player-bar').hidden", 10)
        s.js("document.activeElement?.blur()")
        press('p')
        st = s.js(bar)
        toast = s.js("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
        s.step('P hides the player bar (and its page padding)', st == {'shown': False, 'pad': False, 'saved': True} and 'Press P' in toast, json.dumps(st))
        s.b.pump(1.0); s.js("dispatchEvent(new Event('pagehide'))")
        s.goto('', 1.0); s.b.wait_for('!!window.jsplayer && !!jsplayer.player.episode', 10); s.b.pump(0.5)
        s.step('hidden player stays hidden after reload', s.js(bar)['shown'] is False)
        s.b.send('Emulation.setFocusEmulationEnabled', enabled=True)  # headless pages don't get focus otherwise
        s.goto('search', 0.5); s.b.wait_for("!!document.querySelector('input[name=q]')", 5)
        s.js("document.querySelector('input[name=q]').focus()")
        press('p')
        typed = s.js("({focus: document.activeElement?.name, value: document.activeElement?.value})")
        s.step('typing p in the search box does not toggle the player',
               s.js(bar)['shown'] is False and typed['value'] == 'p', json.dumps([s.js(bar), typed]))
        s.js("document.activeElement.blur()")
        press('p')
        s.step('P shows the player bar again', s.js(bar) == {'shown': True, 'pad': True, 'saved': False}, json.dumps(s.js(bar)))
        s.shot('player-shown-again')

        # P is animated: right after the key press the bar is still visible but sliding out.
        s.js("document.activeElement?.blur()")
        press_now = lambda: [s.b.send('Input.dispatchKeyEvent', type=t, key='p', code='KeyP', text='p' if t == 'keyDown' else '', windowsVirtualKeyCode=80) for t in ('keyDown', 'keyUp')]
        press_now()
        mid = s.js("(() => { const b = document.querySelector('.player-bar'); return {hidden: b.hidden, off: b.classList.contains('is-off'), transform: getComputedStyle(b).transform} })()")
        s.b.pump(0.7)
        end = s.js("document.querySelector('.player-bar').hidden")
        s.step('hiding the bar animates (slides, then hidden)', mid['hidden'] is False and mid['off'] and end is True, json.dumps(mid))
        press('p')

        # "?" overlay
        def key(k, code, vk, shift=False):
            for t in ('keyDown', 'keyUp'):
                s.b.send('Input.dispatchKeyEvent', type=t, key=k, code=code, text=k if t == 'keyDown' and len(k) == 1 else '',
                         windowsVirtualKeyCode=vk, modifiers=8 if shift else 0)
            s.b.pump(0.5)
        ov = "(() => { const o = document.querySelector('.shortcuts-overlay'); if (!o) return null; const cs = getComputedStyle(o); const r = o.getBoundingClientRect(); return {text: o.innerText.replace(/\\s+/g, ' '), bg: cs.backgroundColor, fg: cs.color, fixed: cs.position, radius: parseFloat(cs.borderTopLeftRadius), w: Math.round(r.width / document.documentElement.clientWidth * 100), h: Math.round(r.height / document.documentElement.clientHeight * 100), cx: Math.round(r.left + r.width / 2 - document.documentElement.clientWidth / 2), cy: Math.round(r.top + r.height / 2 - document.documentElement.clientHeight / 2)} })()"
        s.goto('', 0.8); s.b.wait_for('!!jsplayer.player.episode', 8)
        s.js("document.activeElement?.blur()")
        key('?', 'Slash', 191, shift=True)
        o = s.js(ov)
        want = ['Keyboard shortcuts', 'Space', 'Play / pause', 'Skip back 15 seconds', 'Skip forward 30 seconds', 'Hide / show the player bar', 'Esc']
        s.step('? opens the shortcuts overlay listing every shortcut', o and all(w in o['text'] for w in want), (o or {}).get('text', 'no overlay')[:160])
        s.step('overlay: centered rounded panel, 75% of the window, semi-transparent black, white text',
               o and o['bg'] == 'rgba(0, 0, 0, 0.82)' and o['fg'] == 'rgb(255, 255, 255)' and o['fixed'] == 'fixed'
               and o['w'] == 75 and o['h'] == 75 and abs(o['cx']) <= 1 and abs(o['cy']) <= 1 and o['radius'] >= 12,
               json.dumps({k: o[k] for k in ('bg', 'fg', 'w', 'h', 'cx', 'cy', 'radius')}) if o else '')
        s.shot('shortcuts-overlay')
        key('p', 'KeyP', 80)
        s.step('keys other than ?/Esc do nothing while the overlay is open', s.js(ov) is not None and s.js("!document.querySelector('.player-bar').hidden"))
        key('Escape', 'Escape', 27)
        s.step('Esc closes the overlay (after fading out)', s.js(ov) is None)
        key('?', 'Slash', 191, shift=True); key('?', 'Slash', 191, shift=True)
        s.step('? toggles the overlay closed again', s.js(ov) is None)
        key('?', 'Slash', 191, shift=True)
        s.js("document.querySelector('.shortcuts-overlay').click()"); s.b.pump(0.5)
        s.step('clicking the panel closes it', s.js(ov) is None)
        key('?', 'Slash', 191, shift=True)
        for t in ('mousePressed', 'mouseReleased'):  # a real click near the window corner, outside the panel
            s.b.send('Input.dispatchMouseEvent', type=t, x=20, y=300, button='left', clickCount=1)
        s.b.pump(0.5)
        s.step('clicking the page around the panel closes it', s.js(ov) is None)
        s.goto('search', 0.5); s.b.wait_for("!!document.querySelector('input[name=q]')", 5)
        s.js("document.querySelector('input[name=q]').focus()")
        key('?', 'Slash', 191, shift=True)
        s.step('typing ? in the search box does not open the overlay', s.js(ov) is None and s.js("document.activeElement.value") == '?')

        # About text (<details>) animates open and closed
        s.goto('podcast/' + urllib.parse.quote(fixture, safe=''), 0.5)
        s.b.wait_for("!!document.querySelector('.pod-desc summary')", 10)
        s.js("document.querySelector('.pod-desc summary').click()")
        s.b.pump(0.08)
        mid = s.js("(() => { const d = document.querySelector('.pod-desc'); return {open: d.open, animating: d.getAnimations().length > 0} })()")
        s.b.pump(0.5)
        opened = s.js("document.querySelector('.pod-desc').open")
        s.js("document.querySelector('.pod-desc summary').click()"); s.b.pump(0.08)
        closing = s.js("(() => { const d = document.querySelector('.pod-desc'); return {open: d.open, animating: d.getAnimations().length > 0} })()")
        s.b.pump(0.5)
        closed = s.js("document.querySelector('.pod-desc').open") is False
        s.step('About section animates open and closed', mid == {'open': True, 'animating': True} and opened and closing == {'open': True, 'animating': True} and closed,
               json.dumps([mid, opened, closing, closed]))

        # Reduced motion: no animations, instant hide
        s.b.send('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        s.js("document.querySelector('.pod-desc summary').click()"); s.b.pump(0.05)
        instant = s.js("(() => { const d = document.querySelector('.pod-desc'); return d.open && d.getAnimations().length === 0 })()")
        s.js("document.activeElement?.blur()"); press_now(); s.b.pump(0.1)
        s.step('with reduced motion, sections and the bar change instantly', instant and s.js("document.querySelector('.player-bar').hidden") is True)
        press('p')
        s.b.send('Emulation.setEmulatedMedia', features=[])

    finally:
        OVERRIDES.clear()


ANDROID_DDG_UA = ('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) '
                  'Version/4.0 Chrome/141.0.0.0 Mobile DuckDuckGo/5 Safari/537.36')


def phone(s):
    """An Android phone (390x844, touch) running DuckDuckGo, whose browser is Android's Chromium WebView."""
    b = s.b
    b.send('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True)
    b.send('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
    b.send('Emulation.setUserAgentOverride', userAgent=ANDROID_DDG_UA)
    b.send('Emulation.setEmulatedMedia', features=[{'name': 'pointer', 'value': 'coarse'}, {'name': 'hover', 'value': 'none'}])
    # Desktop Chrome has the folder-picker API even while emulating a phone; Android doesn't.
    b.send('Page.addScriptToEvaluateOnNewDocument', source='delete window.showDirectoryPicker;')

    def tap(selector):
        r = s.js(f"(() => {{ const e = document.querySelector({json.dumps(selector)}); e.scrollIntoView({{block: 'center'}}); "
                 f"const r = e.getBoundingClientRect(); return {{x: r.left + r.width / 2, y: r.top + r.height / 2}} }})()")
        b.send('Input.dispatchTouchEvent', type='touchStart', touchPoints=[{'x': r['x'], 'y': r['y']}])
        b.send('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
        b.pump(0.6)

    fixture = serve_fixture_feed(s.base)
    try:
        s.goto('', 1.0); b.wait_for('!!window.jsplayer', 10)
        tip = s.js("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
        s.step('DuckDuckGo: one-time tip to fireproof the site', 'Fireproof Site' in tip, f'— {tip[:80]}')
        s.js(f"""(async () => {{ const p = jsplayer;
          await p.library.subscribe({json.dumps(fixture)});
          const f = p.folders.create('Science'); p.folders.moveSub({json.dumps(fixture)}, f);
          const d = await p.library.getFeed({json.dumps(fixture)}); await p.playback.play(d.episodes[0]); p.player.toggle(); }})()""")
        b.pump(1.5)
        s.js("dispatchEvent(new Event('pagehide'))"); b.pump(0.3)
        b.send('Page.reload'); b.pump(1.0); b.wait_for('!!window.jsplayer', 10)  # a real reload (same-URL navigation keeps the page)
        again = s.js("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Fireproof'))")
        s.step('DuckDuckGo tip is not repeated', again is False)

        overflow = {}
        for route in ['', 'podcast/' + urllib.parse.quote(fixture, safe=''), 'queue', 'search', 'media', 'downloads', 'settings']:
            s.goto(route, 0.8); b.pump(0.3)
            overflow[route.split('/')[0] or 'home'] = s.js('document.documentElement.scrollWidth - innerWidth')
            if route.startswith('podcast'):
                s.shot('phone-podcast')
        s.step('no page scrolls sideways on a phone', not any(overflow.values()), json.dumps(overflow))

        s.goto('', 0.8)
        s.step('bottom navigation shows icons', s.js("[...document.querySelectorAll('.nav a svg')].filter(i => i.getBoundingClientRect().width > 0).length") == 6)
        small = s.js("""[...document.querySelectorAll('.icon-btn, .play-chip, .card-more, .pb-play, .nav a, .btn, select')]
          .filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && !e.closest('[hidden]') && (r.width < 40 || r.height < 40) })
          .map(e => (e.getAttribute('aria-label') || e.textContent.trim().slice(0, 16)) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))""")
        s.step('buttons are finger-sized (at least 40x40)', not small, json.dumps(small[:6]))
        s.shot('phone-home')

        cols = {}
        for w in (390, 360, 320):  # typical, common Android, and small phones
            b.send('Emulation.setDeviceMetricsOverride', width=w, height=844, deviceScaleFactor=2, mobile=True); b.pump(0.3)
            cols[w] = s.js("getComputedStyle(document.querySelector('.pod-grid')).gridTemplateColumns.split(' ').length")
        b.send('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=2, mobile=True); b.pump(0.3)
        s.step('Library grid has three columns on phones (390, 360, 320 px wide)', set(cols.values()) == {3}, json.dumps(cols))
        tap('.pod-card .folder-art')
        s.step('a single tap opens a folder', s.js('location.hash').startswith('#/home/'), s.js('location.hash'))

        s.goto('podcast/' + urllib.parse.quote(fixture, safe=''), 0.8)
        art = s.js("(() => { const i = document.querySelector('.pod-head img'); return {blank: i.currentSrc.startsWith('data:'), missing: i.classList.contains('art-missing')} })()")
        s.step('missing artwork shows a placeholder, not a broken image', art == {'blank': True, 'missing': True}, json.dumps(art))
        layout = s.js("(() => { const a = document.querySelector('.pod-head img').getBoundingClientRect(), t = document.querySelector('.pod-head h1').getBoundingClientRect(); return {beside: t.left > a.right, art: Math.round(a.width)} })()")
        s.step('podcast header puts the artwork beside the title', layout['beside'] and layout['art'] == 96, json.dumps(layout))

        s.js("jsplayer.store.update(s => { s.set.barHidden = true }, 'settings:changed'); jsplayer.bus.emit('state:replaced', jsplayer.store.state)")
        b.pump(0.7)
        hidden = s.js("({bar: document.querySelector('.player-bar').hidden, btn: !document.querySelector('.show-player').hidden})")
        s.step('a hidden player bar leaves a "Player" button (no keyboard on phones)', hidden == {'bar': True, 'btn': True}, json.dumps(hidden))
        tap('.show-player')
        shown = s.js("({bar: !document.querySelector('.player-bar').hidden, btn: document.querySelector('.show-player').hidden, saved: jsplayer.store.state.set.barHidden})")
        s.step('tapping "Player" brings the bar back', shown == {'bar': True, 'btn': True, 'saved': False}, json.dumps(shown))

        s.goto('media', 0.8)
        primary = s.js("document.querySelector('.empty .btn.primary')?.textContent")
        s.step('Media tab offers picking files first on a phone', primary == 'Choose songs or videos', repr(primary))
    finally:
        OVERRIDES.clear()


def library_flows(s):
    J = s.js
    s.goto('', 1.0); s.b.wait_for('!!window.jsplayer', 10)
    J(f'jsplayer.library.subscribe({json.dumps(FEED)}).then(() => jsplayer.library.getFeed({json.dumps(FEED)}))'); s.b.pump(1)

    r = J(f"""(() => {{ const F = jsplayer.folders; const a = F.create('News'); const c = F.create('Sub', a);
      F.moveSub({json.dumps(FEED)}, c); let err = null; try {{ F.moveFolder(a, c) }} catch (e) {{ err = e.message }}
      return {{a, c, path: F.path(c).map(d => d.n), inA: F.allSubsIn(a).length, top: F.subsIn(null).length, err}} }})()""")
    s.step('folders: nest, move podcast, refuse folder-in-itself',
           r['path'] == ['News', 'Sub'] and r['inA'] == 1 and r['top'] == 0 and r['err'], json.dumps(r))
    J(f"jsplayer.folders.remove({json.dumps(r['a'])})"); s.b.pump(0.3)
    r2 = J(f"({{dirs: jsplayer.store.state.dirs.map(d => [d.n, d.p]), sub: jsplayer.store.state.subs[0].d === {json.dumps(r['c'])}}})")
    s.step('folders: deleting a folder lifts its contents up', r2['dirs'] == [['Sub', None]] and r2['sub'], json.dumps(r2))

    eps = J(f'jsplayer.library.getFeed({json.dumps(FEED)}).then(d => d.episodes.slice(0, 3))')
    for e in eps:
        J(f'jsplayer.playback.enqueue({json.dumps(e)})')
    J(f"jsplayer.playback.move({json.dumps(eps[2]['key'])}, -1)")
    J(f"jsplayer.playback.enqueue({json.dumps(eps[2])}, {{front: true}})")
    q = J('jsplayer.store.state.queue.map(q => q.e)')
    s.step('queue: add, reorder, play-next without duplicates', q == [eps[2]['key'], eps[0]['key'], eps[1]['key']], str(q))
    s.goto('queue'); s.b.wait_for("document.querySelectorAll('#view .episode').length > 0", 8)
    s.step('queue view lists items', J("document.querySelectorAll('#view .episode').length") == 3)
    J('jsplayer.playback.next()'); s.b.pump(3)
    s.step('queue: next() plays the first item and removes it',
           J('jsplayer.player.episode?.key') == eps[2]['key'] and len(J('jsplayer.store.state.queue')) == 2)
    J('jsplayer.player.playing && jsplayer.player.toggle()')

    s.goto('settings'); s.b.wait_for("!!document.querySelector('.settings')", 5)
    J("""(() => { const i = [...document.querySelectorAll('.settings input[type=number]')];
      i[0].value = '45'; i[0].dispatchEvent(new Event('change')); i[1].value = '9999'; i[1].dispatchEvent(new Event('change')); })()""")
    s.b.pump(1.5); J("dispatchEvent(new Event('pagehide'))")
    s.goto('settings', 1.0); s.b.wait_for("!!document.querySelector('.settings')", 5)
    st = J('({b: jsplayer.store.state.set.skipB, f: jsplayer.store.state.set.skipF, queue: jsplayer.store.state.queue.length, dirs: jsplayer.store.state.dirs.length})')
    s.step('settings persist and are clamped; queue and folders persist', st == {'b': 45, 'f': 300, 'queue': 2, 'dirs': 1}, json.dumps(st))

    s.step('service worker installed and controlling', s.b.wait_for('navigator.serviceWorker.controller !== null', 10))
    s.b.send('Network.enable')
    s.b.send('Network.emulateNetworkConditions', offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    s.goto('', 1.5)
    s.step('app opens offline', s.b.wait_for("document.querySelector('#view').innerText.includes('Library')", 8))
    s.goto('podcast/' + urllib.parse.quote(FEED, safe=''), 1.0)
    s.step('podcast page works offline from the feed cache', s.b.wait_for("document.querySelectorAll('.episode-line').length > 0", 5))
    s.b.send('Network.emulateNetworkConditions', offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)


def offline_sw(s):
    s.goto('', 1.0)
    s.step('service worker installed and controlling', s.b.wait_for('navigator.serviceWorker.controller !== null', 10))
    r = s.js("""(async () => { const u = 'https://example.invalid/fake.mp3'; const c = await caches.open('pp-audio-v1');
      await c.put(u, new Response(new Uint8Array(1000).map((_, i) => i % 256), {headers: {'Content-Type': 'audio/mpeg'}}));
      const g = async (h) => { const r = await fetch(u, {headers: h ? {Range: h} : {}}); const b = new Uint8Array(await r.arrayBuffer());
        return [r.status, r.headers.get('Content-Range'), b.length, b[0] ?? null] };
      const out = {full: await g(), mid: await g('bytes=100-199'), open: await g('bytes=990-'), suffix: await g('bytes=-10'),
        past: await g('bytes=5000-'), clamp: await g('bytes=900-5000')};
      await c.delete(u); return out })()""")
    exp = {'full': [200, None, 1000, 0], 'mid': [206, 'bytes 100-199/1000', 100, 100], 'open': [206, 'bytes 990-999/1000', 10, 222],
           'suffix': [206, 'bytes 990-999/1000', 10, 222], 'past': [416, 'bytes */1000', 0, None], 'clamp': [206, 'bytes 900-999/1000', 100, 132]}
    bad = {k: (r[k], exp[k]) for k in exp if r[k] != exp[k]}
    s.step('service worker serves downloaded audio with Range', not bad, json.dumps(bad) if bad else '', ignore=('416',))

    r = s.js("""(async () => { const st = jsplayer.store; const add = (a, b) => st.update(s => { for (let i = a; i < b; i++)
        s.subs.push({u: `https://feeds.example-host-${i}.com/podcasts/show-${i}/rss.xml`, t: `Show number ${i} with a longish title`, a: i}) }, 'subs:changed');
      add(0, 150); await st.flush(); const n150 = st.size.used;
      add(150, 400); let full = false; jsplayer.bus.on('storage:full', () => full = true); await st.flush();
      return {n150, full} })()""")
    s.step('cookie budget: 150 podcasts fit, 400 raise storage:full', r['n150'] < 6000 and r['full'], json.dumps(r))


UPDATE_PROBE = "fetch('js/config.js').then(r => r.text()).then(t => t.includes('__updated'))"


def edit_config():
    OVERRIDES['/js/config.js'] = open(os.path.join(ROOT, 'js', 'config.js'), 'rb').read() + b'\nexport const __updated = 1;\n'


def code_updates(s):
    """After a file changes on the server, one normal reload must run the new code
    (the service worker must not keep serving its old copy)."""
    s.goto('', 1.0)
    s.b.wait_for('navigator.serviceWorker.controller !== null', 10)
    s.goto('', 1.0)  # second visit: now fully served through the service worker
    s.b.wait_for('!!window.jsplayer', 10)
    try:
        edit_config()
        s.goto('', 1.0)
        s.b.wait_for('!!window.jsplayer', 10)
        s.step('edited file is served after one normal reload', s.js(UPDATE_PROBE) is True)
    finally:
        OVERRIDES.clear()


def insecure_browsers(s, online=True):
    """Firefox/Safari over plain http from a LAN address (and Firefox private windows)
    expose the Cache API but throw "The operation is insecure". Chrome hides it instead,
    so simulate the Firefox/Safari behaviour."""
    for label, secure in (('http from another address', 'false'), ('private window', 'true')):
        script = f"""
          const fail = () => Promise.reject(new DOMException('The operation is insecure.', 'SecurityError'));
          for (const m of ['open', 'delete', 'keys', 'match', 'has']) CacheStorage.prototype[m] = fail;
          Object.defineProperty(window, 'isSecureContext', {{ get: () => {secure} }});"""
        ident = s.b.send('Page.addScriptToEvaluateOnNewDocument', source=script)['identifier']
        s.b.logs.clear()
        s.goto('', 1.0)
        ok = s.b.wait_for("!!window.jsplayer && document.getElementById('view').innerText.includes('Library')", 10)
        text = s.js("document.getElementById('view').innerText.replace(/\\s+/g, ' ').slice(0, 80)")
        s.step(f'{label}: app starts', ok and 'Failed to start' not in text, f'— {text}', ignore=('unavailable',))
        s.goto('downloads', 0.5); s.b.wait_for("!document.querySelector('#view > .loading')", 5)
        s.step(f'{label}: Downloads page explains it is unavailable',
               'Downloads unavailable' in s.js("document.getElementById('view').innerText"), ignore=('unavailable',))
        if online:
            s.goto('podcast/' + urllib.parse.quote(FEED, safe=''), 0.5)
            ok = s.b.wait_for("document.querySelectorAll('.episode-line').length > 0", 20)
            s.step(f'{label}: podcast page loads (feeds kept in memory)', ok, ignore=('unavailable',))
        s.b.send('Page.removeScriptToEvaluateOnNewDocument', identifier=ident)


def firefox(base):
    """Real Firefox: normal, with cookies/site data blocked, and over plain http on a non-localhost name."""
    print('\n== Firefox')
    if not os.path.exists(bidi.FF):
        print('[SKIP] Firefox not found (set FIREFOX=/path/to/firefox)')
        return
    port = urllib.parse.urlsplit(base).port
    cases = [
        ('normal', base, '', None),
        ('cookies blocked', base, 'user_pref("network.cookie.cookieBehavior", 2);', 'blocking cookies'),
        # A made-up name that Firefox resolves to 127.0.0.1 itself: plain http, not localhost -> insecure context.
        ('plain http, not localhost', f'http://podtest.lan:{port}/', 'user_pref("network.dns.localDomains", "podtest.lan");', 'plain http'),
    ]
    for i, (label, url, prefs, toast) in enumerate(cases):
        try:
            f = bidi.Firefox(port=9600 + i, prefs=prefs)
        except Exception as e:
            results.append((False, f'Firefox {label}: browser started')); print(f'[FAIL] Firefox {label}: could not start ({e})'); continue
        try:
            f.goto(url)
            st = {}
            for _ in range(50):
                st = json.loads(f.js("JSON.stringify({view: document.getElementById('view')?.innerText.replace(/\\s+/g, ' ').slice(0, 80) || '', "
                                     "toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')})"))
                if 'Library' in st['view'] and (not toast or toast in st['toasts']):
                    break
                time.sleep(0.2)
            ok = 'Library' in st['view'] and 'Failed to start' not in st['view'] and (not toast or toast in st['toasts'])
            errors = [t for lv, t, _ in f.logs if lv == 'error' and 'ServiceWorker' not in t]
            ok = ok and not errors
            results.append((ok, f'Firefox {label}: app starts'))
            print(f"[{'PASS' if ok else 'FAIL'}] Firefox {label}: app starts — {st['view'][:60]}" + (f" | notice: {st['toasts'][:90]}" if st['toasts'] else ''))
            for e in errors:
                print('        error:', e[:250])
        finally:
            f.close()

    # Code updates: after a file changes on the server, one normal reload runs the new code.
    try:
        f = bidi.Firefox(port=9620)
    except Exception as e:
        results.append((False, 'Firefox: browser started')); print(f'[FAIL] Firefox could not start ({e})'); return
    try:
        f.goto(base); time.sleep(2)
        f.goto(base); time.sleep(1.5)
        edit_config()
        f.goto(base); time.sleep(1.5)
        ok = f.js(UPDATE_PROBE) is True
        results.append((ok, 'Firefox: edited file is served after one normal reload'))
        print(f"[{'PASS' if ok else 'FAIL'}] Firefox: edited file is served after one normal reload")
    finally:
        OVERRIDES.clear()
        f.close()


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--offline', action='store_true', help='skip tests that need the internet')
    args = ap.parse_args()

    base = serve()
    print(f'Serving {ROOT} at {base}')
    suites = [('Smoke: every view renders', smoke), ('Unit tests (in browser)', unit), ('Service worker and storage', offline_sw),
              ('Without the Cache API (Firefox/Safari over http, private windows)',
               functools.partial(insecure_browsers, online=not args.offline)),
              ('Code updates reach the browser', code_updates),
              ('Keyboard shortcuts and animations', shortcuts_and_animation),
              ('Phone: Android + DuckDuckGo (touch, 390x844)', phone)]
    if not args.offline:
        suites += [('Main flow: search, subscribe, play, reload', main_flow), ('Folders, queue, settings, offline', library_flows)]
    # Each suite gets a fresh browser profile (clean cookies, caches, service worker).
    for i, (title, fn) in enumerate(suites):
        run(title, fn, base, 9400 + i)
    firefox(base)

    failed = [n for ok, n in results if not ok]
    print(f'\n{len(results) - len(failed)}/{len(results)} passed')
    for n in failed:
        print('  FAILED:', n)
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
