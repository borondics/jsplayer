"""Tiny WebDriver BiDi driver for headless Firefox. Used by tests/run.py."""
import json, subprocess, sys, tempfile, time, shutil, itertools, os
import websocket

FF = os.environ.get('FIREFOX', '/Applications/Firefox.app/Contents/MacOS/firefox')


class Firefox:
    def __init__(self, port=9500, prefs='', args=()):
        self.profile = tempfile.mkdtemp(prefix='pp-ff-')
        open(os.path.join(self.profile, 'user.js'), 'w').write(
            'user_pref("browser.shell.checkDefaultBrowser", false);\n'
            'user_pref("datareporting.policy.dataSubmissionEnabled", false);\n'
            'user_pref("remote.active-protocols", 1);\n' + prefs)
        self.proc = subprocess.Popen([FF, '--headless', '--no-remote', '--profile', self.profile,
                                      f'--remote-debugging-port={port}', *args],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(150):
            try:
                self.ws = websocket.create_connection(f'ws://127.0.0.1:{port}/session', timeout=30, suppress_origin=True)
                break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError('firefox did not start')
        self.ids = itertools.count(1)
        self.logs = []
        self.send('session.new', capabilities={})
        self.send('session.subscribe', events=['log.entryAdded'])
        self.ctx = self.send('browsingContext.getTree')['contexts'][0]['context']

    def _record(self, msg):
        if msg.get('method') == 'log.entryAdded':
            p = msg['params']
            self.logs.append((p.get('level'), p.get('text') or '', (p.get('stackTrace') or {}).get('callFrames', [{}])[0].get('url', '')))

    def send(self, method, **params):
        i = next(self.ids)
        self.ws.send(json.dumps({'id': i, 'method': method, 'params': params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get('id') == i:
                if msg.get('type') == 'error':
                    raise RuntimeError(f"{msg.get('error')}: {msg.get('message')}")
                return msg.get('result', {})
            self._record(msg)

    def js(self, expr):
        r = self.send('script.evaluate', expression=expr, target={'context': self.ctx}, awaitPromise=True, resultOwnership='none')
        if r.get('type') == 'exception':
            return 'EXCEPTION ' + json.dumps(r['exceptionDetails'].get('text'))
        v = r['result']
        return v.get('value', v.get('type'))

    def goto(self, url):
        self.send('browsingContext.navigate', context=self.ctx, url=url, wait='complete')

    def close(self):
        try: self.ws.close()
        finally:
            self.proc.terminate(); self.proc.wait(); shutil.rmtree(self.profile, ignore_errors=True)
