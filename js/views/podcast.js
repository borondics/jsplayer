import { h, icon, img } from '../ui/dom.js';
import { episodeRow, empty } from '../ui/components.js';
import { sanitizeHtml } from '../feeds/sanitize.js';

const PAGE = 100;

export const podcastView = {
  events: ['subs:changed', 'feed:updated', 'queue:changed', 'downloads:changed', 'player:state', 'played:changed'],

  async render(ctx, [feedUrl]) {
    const { library } = ctx;
    let data;
    try { data = await library.getFeed(feedUrl); } catch (e) {
      return empty('Could not load this feed', e.message);
    }
    const { podcast, episodes } = data;
    const subscribed = library.isSubscribed(feedUrl);
    ctx.state.podcastShown = ctx.state.podcastShown || {};
    let shown = ctx.state.podcastShown[feedUrl] || PAGE;

    const list = h('div', { class: 'episode-list' });
    const more = h('button', { class: 'btn wide', type: 'button' }, 'Show more');
    const fill = () => {
      list.replaceChildren(...episodes.slice(0, shown).map((ep) => episodeRow(ctx, ep, { compact: true })));
      more.hidden = shown >= episodes.length;
    };
    more.onclick = () => { shown += PAGE; ctx.state.podcastShown[feedUrl] = shown; fill(); };
    fill();

    return h('section', null,
      h('header', { class: 'pod-head' },
        img(podcast.image, podcast.title, 'art art-lg'),
        h('div', null,
          h('h1', null, podcast.title),
          podcast.author ? h('p', { class: 'muted' }, podcast.author) : null,
          h('div', { class: 'btn-row' },
            h('button', {
              class: `btn ${subscribed ? '' : 'primary'}`, type: 'button',
              onclick: () => (subscribed ? library.unsubscribe(feedUrl) : library.subscribe(feedUrl, podcast.title)),
            }, icon(subscribed ? 'check' : 'plus', 18), subscribed ? 'Subscribed' : 'Subscribe'),
            h('button', {
              class: 'btn', type: 'button',
              onclick: () => library.refresh(feedUrl).catch((e) => ctx.toast(e.message)),
            }, icon('refresh', 18), 'Refresh')),
          h('details', { class: 'pod-desc' }, h('summary', null, 'About'), h('div', { class: 'notes' }, sanitizeHtml(podcast.description))))),
      h('h2', null, `${episodes.length} episodes`),
      list,
      more);
  },
};
