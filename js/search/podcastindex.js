// Podcast Index search via the Cloudflare Worker relay (keeps the API secret off the client).
export const podcastIndexProvider = {
  id: 'podcastindex',
  label: 'Podcast Index (needs worker)',
  async search(term, { settings }) {
    const base = settings.piEndpoint;
    if (!base) throw new Error('Set the Podcast Index endpoint in Settings first.');
    const res = await fetch(`${base}${base.includes('?') ? '&' : '?'}q=${encodeURIComponent(term)}`);
    if (!res.ok) throw new Error(`Search failed (HTTP ${res.status})`);
    const data = await res.json();
    return (data.feeds || []).map((f) => ({
      title: f.title,
      author: f.author || f.ownerName || '',
      image: f.artwork || f.image || '',
      feedUrl: f.url,
    }));
  },
};
