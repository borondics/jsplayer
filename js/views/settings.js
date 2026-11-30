import { h } from '../ui/dom.js';
import { providers } from '../search/index.js';
import { exportOpml, importOpml, exportBackup, importBackup } from '../opml/opml.js';
import { downloadText, mapLimit } from '../core/util.js';

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', null, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, onchange: () => resolve(input.files[0] || null) });
    input.click();
  });
}

export const settingsView = {
  title: 'Settings',
  events: ['state:replaced'],

  async render(ctx) {
    const { store, library, config } = ctx;
    const s = store.state.set;
    const set = (k, v) => store.update((st) => { st.set[k] = v; }, 'settings:changed');

    const proxy = h('input', { type: 'url', value: s.proxy || '', placeholder: 'https://podplayer-proxy.you.workers.dev/?url=',
      onchange: (e) => set('proxy', e.target.value.trim()) });
    const provider = h('select', { onchange: (e) => set('search', e.target.value) },
      providers.map((p) => h('option', { value: p.id, selected: p.id === s.search }, p.label)));
    const pi = h('input', { type: 'url', value: s.piEndpoint || '', placeholder: 'https://podplayer-proxy.you.workers.dev/search',
      onchange: (e) => set('piEndpoint', e.target.value.trim()) });
    const num = (k, min, max) => h('input', { type: 'number', min, max, value: s[k], onchange: (e) => set(k, Math.max(min, Math.min(max, +e.target.value || min))) });

    const size = store.size;
    const usageText = h('p', { class: 'muted' },
      `Your data is stored in ${size.kind === 'cookie' ? 'browser cookies' : 'localStorage'} on this device: ` +
      `${size.used} of ${size.max} characters used (compressed). ` +
      `${store.state.subs.length} subscriptions, ${Object.keys(store.state.prog).length} episode positions.`);

    return h('section', { class: 'settings' },
      h('h1', null, 'Settings'),

      h('h2', null, 'Network'),
      field('CORS proxy', proxy, 'Used only when a feed or audio host blocks the browser. Deploy the included Cloudflare Worker and paste its URL ending in ?url='),
      field('Search with', provider),
      field('Podcast Index endpoint', pi, 'Only for Podcast Index search: your worker URL ending in /search'),

      h('h2', null, 'Playback'),
      h('div', { class: 'field-row' }, field('Skip back (s)', num('skipB', 5, 120)), field('Skip forward (s)', num('skipF', 5, 300))),

      h('h2', null, 'Your data'),
      usageText,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', type: 'button', onclick: () => downloadText('podplayer-subscriptions.opml', exportOpml(store.state.subs), 'text/x-opml') }, 'Export OPML'),
        h('button', {
          class: 'btn', type: 'button',
          onclick: async () => {
            const file = await pickFile('.opml,.xml,text/xml');
            if (!file) return;
            try {
              const subs = importOpml(await file.text());
              const fresh = subs.filter((x) => !library.isSubscribed(x.u));
              await mapLimit(fresh, 4, (x) => library.subscribe(x.u, x.t));
              ctx.toast(`Imported ${fresh.length} podcast(s)`);
              library.refreshAll();
            } catch (e) { ctx.toast(e.message); }
          },
        }, 'Import OPML'),
        h('button', { class: 'btn', type: 'button', onclick: () => downloadText('podplayer-backup.json', exportBackup(store.state), 'application/json') }, 'Back up everything'),
        h('button', {
          class: 'btn', type: 'button',
          onclick: async () => {
            const file = await pickFile('.json,application/json');
            if (!file) return;
            try { await store.replace(importBackup(await file.text())); ctx.toast('Backup restored'); } catch (e) { ctx.toast(e.message); }
          },
        }, 'Restore backup'),
        h('button', {
          class: 'btn danger', type: 'button',
          onclick: async () => {
            if (!confirm('Delete all subscriptions, progress and settings stored on this device?')) return;
            await store.reset(); await ctx.feedCache.clear(); ctx.toast('All data cleared');
          },
        }, 'Clear all data')),
      h('p', { class: 'muted small' }, `${config.appName} · data never leaves this browser except feed requests (and the proxy, if you set one).`));
  },
};
