import { h, icon, img } from '../ui/dom.js';
import { spinner, empty } from '../ui/components.js';
import { link, go } from '../ui/router.js';

export const searchView = {
  title: 'Search',
  events: ['subs:changed'],

  async render(ctx, [term = '']) {
    const { search, library } = ctx;
    const results = h('div', { class: 'results' });

    const input = h('input', { type: 'search', name: 'q', placeholder: 'Search podcasts', value: term, autocomplete: 'off', enterkeyhint: 'search' });
    const form = h('form', { class: 'search-form', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) go('search', input.value.trim()); } },
      input, h('button', { class: 'btn primary', type: 'submit' }, icon('search', 18), 'Search'));

    const urlInput = h('input', { type: 'url', placeholder: 'https://example.com/feed.xml', required: true });
    const urlForm = h('form', {
      class: 'search-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const url = urlInput.value.trim();
        try { await library.getFeed(url, { force: true }); go('podcast', url); } catch (err) { ctx.toast(err.message); }
      },
    }, urlInput, h('button', { class: 'btn', type: 'submit' }, 'Open feed'));

    if (term) {
      results.append(spinner('Searching…'));
      const cache = (ctx.state.searchCache ||= new Map());
      if (!cache.has(term)) cache.set(term, search.search(term));
      cache.get(term).then((items) => {
        results.replaceChildren(items.length
          ? h('div', { class: 'result-list' }, items.map((r) => h('div', { class: 'result' },
              img(r.image, '', 'art art-sm'),
              h('a', { class: 'result-main', href: link('podcast', r.feedUrl) },
                h('strong', null, r.title), h('span', { class: 'muted' }, r.author)),
              library.isSubscribed(r.feedUrl)
                ? h('span', { class: 'badge' }, 'Subscribed')
                : h('button', { class: 'btn small', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; library.subscribe(r.feedUrl, r.title); } },
                    icon('plus', 16), 'Subscribe'))))
          : empty('No results', 'Try a different search term.'));
      }).catch((e) => { cache.delete(term); results.replaceChildren(empty('Search failed', e.message)); });
    }

    queueMicrotask(() => { if (!term) input.focus(); });
    return h('section', null,
      h('h1', null, 'Search'),
      form,
      results,
      h('h2', null, 'Add by RSS URL'),
      urlForm);
  },
};
