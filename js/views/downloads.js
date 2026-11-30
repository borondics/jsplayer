import { h } from '../ui/dom.js';
import { episodeRow, empty } from '../ui/components.js';
import { formatBytes } from '../ui/format.js';
import { normalizeUrl } from '../core/util.js';

export const downloadsView = {
  title: 'Downloads',
  events: ['downloads:changed', 'player:state'],

  async render(ctx) {
    const { downloads, store, feedCache } = ctx;
    if (!downloads.supported) return empty('Downloads unavailable', 'This browser does not support offline storage here (HTTPS is required).');

    const urls = new Set(downloads.list());
    const eps = [];
    for (const s of store.state.subs) {
      const data = await feedCache.get(s.u);
      for (const ep of data?.episodes || []) {
        if (urls.has(normalizeUrl(ep.audio))) { eps.push({ ...ep, podcastImage: data.podcast.image }); urls.delete(normalizeUrl(ep.audio)); }
      }
    }
    const usage = await downloads.usage();

    return h('section', null,
      h('h1', null, 'Downloads'),
      usage ? h('p', { class: 'muted' }, `Storage used: ${formatBytes(usage.usage)} of ~${formatBytes(usage.quota)} available`) : null,
      eps.length || urls.size
        ? h('div', { class: 'episode-list' },
            eps.map((ep) => episodeRow(ctx, ep, { showPodcast: true })),
            [...urls].map((u) => h('div', { class: 'episode' }, h('div', { class: 'episode-main' },
              h('span', { class: 'muted' }, 'From a podcast you unsubscribed from'),
              h('span', { class: 'mono' }, u),
              h('button', { class: 'btn small', type: 'button', onclick: () => downloads.remove(u) }, 'Delete')))))
        : empty('No downloads', 'Use the download button on an episode to keep it for offline listening.'));
  },
};
