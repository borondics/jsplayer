import { h } from '../ui/dom.js';
import { episodeRow, empty } from '../ui/components.js';

export const queueView = {
  title: 'Queue',
  events: ['queue:changed', 'downloads:changed', 'player:state', 'state:replaced'],

  async render(ctx) {
    const { store, library, player } = ctx;
    const items = await Promise.all(store.state.queue.map((q) => library.findEpisode(q.f, q.e)));
    const eps = items.filter(Boolean);

    return h('section', null,
      h('h1', null, 'Queue'),
      player.episode ? [h('h2', null, 'Now playing'), h('div', { class: 'episode-list' }, episodeRow(ctx, player.episode, { showPodcast: true }))] : null,
      h('h2', null, 'Up next'),
      eps.length
        ? h('div', { class: 'episode-list' }, eps.map((ep) => episodeRow(ctx, ep, { showPodcast: true, queueControls: true })))
        : empty('Queue is empty', 'Add episodes with the queue button. Nothing plays next unless you queue it.'));
  },
};
