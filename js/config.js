// Central configuration. Everything here is a default; most values can be
// overridden per user in Settings (stored in state.settings).

export const config = {
  appName: 'Podplayer',

  // CORS proxy used when a feed/audio host blocks the browser.
  // Either a prefix the URL-encoded target is appended to, or a template with {url}.
  // Example after deploying worker/: 'https://podplayer-proxy.YOU.workers.dev/?url='
  proxyUrl: '',

  // Search provider: 'itunes' (no key needed) or 'podcastindex' (needs the worker).
  searchProvider: 'itunes',
  // Base URL of the worker's Podcast Index relay, e.g. 'https://podplayer-proxy.YOU.workers.dev/search'
  podcastIndexEndpoint: '',

  // Where user data lives: 'cookie' (default) or 'local' (localStorage).
  storage: 'cookie',
  cookie: {
    prefix: 'pp',
    // Budget for the compressed state, in characters. Cookies ride along with
    // every request to the site, so keep this well under server header limits.
    maxBytes: 6000,
    maxAgeDays: 400, // browsers cap cookie lifetime at ~400 days; refreshed on every save
  },

  maxProgressEntries: 400, // oldest playback positions are pruned beyond this
  feedRefreshMinutes: 60,
  skipBack: 15,
  skipForward: 30,

  // Keyboard shortcuts (single keys, ignored while typing in a text field).
  shortcuts: {
    togglePlayer: 'p', // hide/show the player bar at the bottom
    help: '?',         // show all keyboard shortcuts
  },
};
