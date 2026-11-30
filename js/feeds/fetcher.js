// Network access with automatic CORS-proxy fallback.
// getProxy() returns the current proxy setting ('' = none).

export function proxify(proxy, url) {
  return proxy.includes('{url}') ? proxy.replace('{url}', encodeURIComponent(url)) : proxy + encodeURIComponent(url);
}

export function createFetcher({ getProxy, timeoutMs = 20000 }) {
  async function attempt(url, init) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: init?.signal || ctrl.signal });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return res;
    } finally { clearTimeout(timer); }
  }

  // Try direct first; on network/CORS failure (or HTTP error) retry through the proxy.
  async function fetchResponse(url, init = {}) {
    try {
      return await attempt(url, { mode: 'cors', ...init });
    } catch (direct) {
      const proxy = getProxy();
      if (!proxy) {
        throw Object.assign(new Error('The browser could not load this URL (likely CORS). Add a proxy in Settings.'),
          { code: 'CORS', cause: direct });
      }
      return attempt(proxify(proxy, url), init);
    }
  }

  return {
    fetchResponse,
    async text(url, init) { return (await fetchResponse(url, init)).text(); },
    async json(url, init) { return (await fetchResponse(url, init)).json(); },
  };
}
