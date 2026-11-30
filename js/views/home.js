// Library: subscribed podcasts as cards, organised in (nested) folders.
// Route: '#/' for the top level, '#/home/<folderId>' inside a folder.
import { h, icon } from '../ui/dom.js';
import { episodeRow, empty } from '../ui/components.js';
import { podcastCard, folderCard, upCard, folderLink } from '../ui/library-cards.js';
import { askText } from '../ui/dialog.js';
import { link } from '../ui/router.js';

export const homeView = {
  title: 'Library',
  events: ['subs:changed', 'folders:changed', 'feed:updated', 'queue:changed', 'downloads:changed', 'state:replaced'],

  async render(ctx, [folderId]) {
    const { library, folders, feedCache } = ctx;
    const current = folders.exists(folderId) ? folderId : null;
    const imageOf = async (url) => (await feedCache.get(url))?.podcast.image;

    const newFolderBtn = h('button', {
      class: 'btn', type: 'button',
      onclick: async () => {
        const name = await askText('New folder', { placeholder: 'Folder name', ok: 'Create' });
        if (name) folders.create(name, current);
      },
    }, icon('plus', 18), 'New folder');

    if (!current && !library.subscriptions().length && !folders.children(null).length) {
      return h('section', null,
        h('h1', null, 'Library'),
        empty('No podcasts yet', 'Search for a show or paste an RSS feed URL to get started.',
          h('a', { class: 'btn primary', href: link('search') }, icon('search', 18), 'Find podcasts')));
    }

    // Cards: up (inside a folder) → folders → podcasts.
    const cards = [];
    if (current) cards.push(upCard(ctx, folders.get(current).p || null));
    for (const dir of folders.children(current)) {
      const inside = folders.allSubsIn(dir.i);
      const images = await Promise.all(inside.slice(0, 4).map((s) => imageOf(s.u)));
      cards.push(folderCard(ctx, dir, images, inside.length));
    }
    for (const sub of folders.subsIn(current)) cards.push(podcastCard(ctx, sub, await imageOf(sub.u)));

    const scopeUrls = current ? folders.allSubsIn(current).map((s) => s.u) : undefined;
    const latest = await library.latest(40, scopeUrls);

    const refreshBtn = h('button', {
      class: 'btn', type: 'button',
      onclick: async () => {
        refreshBtn.disabled = true;
        refreshBtn.lastChild.textContent = 'Refreshing…';
        const failed = await library.refreshAll();
        if (failed) ctx.toast(`${failed} feed(s) could not be refreshed`);
      },
    }, icon('refresh', 18), h('span', null, 'Refresh'));

    // Breadcrumbs: Library / Folder / Sub-folder
    const crumbs = [h('a', { href: '#/' }, 'Library')];
    for (const d of folders.path(current)) {
      crumbs.push(h('span', { class: 'crumb-sep' }, '/'),
        d.i === current ? h('span', null, d.n) : h('a', { href: folderLink(d.i) }, d.n));
    }

    return h('section', null,
      h('div', { class: 'view-head' },
        h('h1', { class: 'crumbs' }, current ? crumbs : 'Library'),
        h('div', { class: 'btn-row' }, newFolderBtn, refreshBtn)),
      h('div', { class: 'pod-grid' }, cards),
      current && cards.length === 1 ? h('p', { class: 'muted' }, 'This folder is empty. Drag podcasts here, or use ⋯ → Move to folder.') : null,
      h('h2', null, current ? `Latest in ${folders.get(current).n}` : 'Latest episodes'),
      latest.length
        ? h('div', { class: 'episode-list' }, latest.map((ep) => episodeRow(ctx, ep, { showPodcast: true })))
        : h('p', { class: 'muted' }, 'Episodes appear here after feeds load. Tap Refresh.'));
  },
};
