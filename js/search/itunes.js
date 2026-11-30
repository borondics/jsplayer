// Apple's public podcast directory search. No API key; usually CORS-enabled.
export const itunesProvider = {
  id: 'itunes',
  label: 'Apple Podcasts directory',
  async search(term, { fetcher }) {
    const url = `https://itunes.apple.com/search?media=podcast&entity=podcast&limit=30&term=${encodeURIComponent(term)}`;
    const data = await fetcher.json(url);
    return (data.results || [])
      .filter((r) => r.feedUrl)
      .map((r) => ({
        title: r.collectionName,
        author: r.artistName,
        image: r.artworkUrl600 || r.artworkUrl100 || '',
        feedUrl: r.feedUrl,
      }));
  },
};
