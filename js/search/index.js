// Search provider registry. To add a provider, write a module exporting
// { id, label, search(term, ctx) } and register it here.
import { itunesProvider } from './itunes.js';
import { podcastIndexProvider } from './podcastindex.js';

export const providers = [itunesProvider, podcastIndexProvider];

export function createSearch({ fetcher, store }) {
  return {
    providers,
    async search(term) {
      const settings = store.state.set;
      const p = providers.find((x) => x.id === settings.search) || providers[0];
      return p.search(term, { fetcher, settings });
    },
  };
}
