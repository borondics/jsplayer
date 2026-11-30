// RSS podcast feed -> { podcast, episodes }.
// Handles plain RSS 2.0, iTunes tags and the Podcasting 2.0 namespace (chapters, transcripts).

import { hashId } from '../core/util.js';

// Direct child lookup by qualified name ("itunes:image") with namespace-prefix tolerance.
function kids(el, name) {
  if (!el) return [];
  const lower = name.toLowerCase();
  const local = lower.includes(':') ? lower.split(':')[1] : lower;
  const prefix = lower.includes(':') ? lower.split(':')[0] : null;
  return Array.from(el.children).filter((c) => {
    const n = c.nodeName.toLowerCase();
    if (n === lower) return true;
    if (!prefix) return false;
    // Match by namespace URI when a feed uses an unusual prefix.
    const ns = (c.namespaceURI || '').toLowerCase();
    return c.localName.toLowerCase() === local &&
      ((prefix === 'itunes' && ns.includes('itunes')) ||
       (prefix === 'podcast' && ns.includes('podcastindex')) ||
       (prefix === 'content' && ns.includes('rss/1.0/modules/content')) ||
       (prefix === 'psc' && ns.includes('podlove')));
  });
}
const kid = (el, name) => kids(el, name)[0] || null;
const text = (el, name) => (kid(el, name)?.textContent || '').trim();
const attr = (el, name, a) => kid(el, name)?.getAttribute(a)?.trim() || '';

// "1:02:03", "62:03", "3723" or "00:01:20.500" -> seconds.
export function parseTime(v) {
  if (!v) return 0;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return s.split(':').map((p) => parseFloat(p) || 0).reduce((acc, p) => acc * 60 + p, 0);
}
export const parseDuration = (v) => Math.round(parseTime(v));

function absolute(url, base) {
  if (!url) return '';
  try { return new URL(url, base).href; } catch { return url; }
}

export function episodeKey(feedUrl, id) { return hashId(`${feedUrl}|${id}`); }

export function parseFeed(xml, feedUrl) {
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, '').trimStart(), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This does not look like a valid RSS feed.');
  const channel = doc.querySelector('rss > channel') || doc.getElementsByTagName('channel')[0];
  if (!channel) throw new Error('Unsupported feed format (expected RSS with a <channel>).');

  const podImage = absolute(attr(channel, 'itunes:image', 'href') || text(kid(channel, 'image'), 'url'), feedUrl);
  const podcast = {
    feedUrl,
    title: text(channel, 'title') || feedUrl,
    author: text(channel, 'itunes:author') || text(channel, 'managingEditor'),
    description: text(channel, 'itunes:summary') || text(channel, 'description'),
    link: text(channel, 'link'),
    image: podImage,
    newFeedUrl: text(channel, 'itunes:new-feed-url'),
    fetchedAt: Date.now(),
  };

  const episodes = [];
  for (const item of kids(channel, 'item')) {
    const enc = kid(item, 'enclosure');
    const audio = absolute(enc?.getAttribute('url')?.trim(), feedUrl);
    if (!audio) continue; // not playable
    const id = text(item, 'guid') || audio || `${text(item, 'title')}|${text(item, 'pubDate')}`;
    const date = Date.parse(text(item, 'pubDate')) || 0;
    const transcripts = kids(item, 'podcast:transcript').map((t) => ({
      url: absolute(t.getAttribute('url'), feedUrl), type: t.getAttribute('type') || '',
    }));
    episodes.push({
      key: episodeKey(feedUrl, id),
      feedUrl,
      podcastTitle: podcast.title,
      title: text(item, 'title') || 'Untitled episode',
      date,
      duration: parseDuration(text(item, 'itunes:duration')),
      audio,
      type: enc.getAttribute('type') || 'audio/mpeg',
      size: parseInt(enc.getAttribute('length') || '0', 10) || 0,
      description: text(item, 'content:encoded') || text(item, 'description') || text(item, 'itunes:summary'),
      image: absolute(attr(item, 'itunes:image', 'href'), feedUrl) || podImage,
      link: text(item, 'link'),
      chaptersUrl: absolute(attr(item, 'podcast:chapters', 'url'), feedUrl),
      // Podlove Simple Chapters embedded in the feed (common in many feeds).
      chapters: kids(kid(item, 'psc:chapters'), 'psc:chapter')
        .map((c) => ({ start: parseTime(c.getAttribute('start')), title: c.getAttribute('title') || '' }))
        .sort((a, b) => a.start - b.start),
      transcripts,
    });
  }
  episodes.sort((a, b) => b.date - a.date);
  return { podcast, episodes };
}
