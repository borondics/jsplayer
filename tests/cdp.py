"""Tiny Chrome DevTools Protocol driver for smoke-testing podplayer.

Used by tests/run.py.
"""
import json, subprocess, time, urllib.request, shutil, os, sys, tempfile, itertools
import websocket

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


class Browser:
    def __init__(self, port=9333, profile=None):
        self.profile = profile or tempfile.mkdtemp(prefix="pp-chrome-")
        self.proc = subprocess.Popen(
            [CHROME, "--headless=new", "--no-first-run", "--no-default-browser-check",
             f"--remote-debugging-port={port}", f"--user-data-dir={self.profile}",
             "--autoplay-policy=no-user-gesture-required",
             # Extra flags from the environment, e.g. CHROME_ARGS=--no-sandbox on CI runners.
             *os.environ.get("CHROME_ARGS", "").split(), "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json"))
                page = next(t for t in tabs if t["type"] == "page")
                break
            except Exception:
                time.sleep(0.1)
        else:
            raise RuntimeError("chrome did not start")
        self.ws = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=30, suppress_origin=True)
        self.ids = itertools.count(1)
        self.logs = []
        for m in ("Runtime.enable", "Log.enable", "Page.enable"):
            self.send(m)

    def _record(self, msg):
        m, p = msg.get("method"), msg.get("params", {})
        if m == "Runtime.consoleAPICalled":
            text = " ".join(str(a.get("value", a.get("description", ""))) for a in p["args"])
            self.logs.append((p["type"], text))
        elif m == "Runtime.exceptionThrown":
            d = p["exceptionDetails"]
            self.logs.append(("exception", (d.get("exception", {}).get("description") or d.get("text", ""))[:600]))
        elif m == "Log.entryAdded":
            e = p["entry"]
            self.logs.append((f"log.{e['level']}", f"{e['text']} {e.get('url', '')}"[:600]))

    def send(self, method, **params):
        i = next(self.ids)
        self.ws.send(json.dumps({"id": i, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == i:
                if "error" in msg:
                    raise RuntimeError(msg["error"])
                return msg.get("result", {})
            self._record(msg)

    def pump(self, seconds):
        end = time.time() + seconds
        self.ws.settimeout(0.1)
        while time.time() < end:
            try:
                self._record(json.loads(self.ws.recv()))
            except websocket.WebSocketTimeoutException:
                pass
        self.ws.settimeout(30)

    def js(self, expr, await_promise=True):
        r = self.send("Runtime.evaluate", expression=expr, awaitPromise=await_promise, returnByValue=True)
        if "exceptionDetails" in r:
            d = r["exceptionDetails"]
            raise RuntimeError(d.get("exception", {}).get("description") or d.get("text"))
        return r["result"].get("value")

    def goto(self, url, settle=1.5):
        self.send("Page.navigate", url=url)
        self.pump(settle)

    def wait_for(self, expr, timeout=8):
        end = time.time() + timeout
        while time.time() < end:
            if self.js(expr):
                return True
            self.pump(0.2)
        return False

    def screenshot(self, path):
        import base64
        data = self.send("Page.captureScreenshot", format="png")["data"]
        open(path, "wb").write(base64.b64decode(data))

    def close(self):
        try:
            self.ws.close()
        finally:
            self.proc.terminate()
            self.proc.wait()
            shutil.rmtree(self.profile, ignore_errors=True)
