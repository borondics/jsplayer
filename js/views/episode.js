// Episode page: artwork and title, a full player (with section controls), actions, show notes.
import { h, icon, img } from '../ui/dom.js';
import { empty } from '../ui/components.js';
import { episodePlayer } from '../ui/episode-player.js';
import { sanitizeHtml } from '../feeds/sanitize.js';
import { formatDate, formatDuration } from '../ui/format.js';
import { link } from '../ui/router.js';

export const episodeView = {
  // The player updates itself live, so the page only re-renders for these:
  events: ['queue:changed', 'downloads:changed', 'played:changed'],

  async render(ctx, [feedUrl, key]) {
    const { library, playback, downloads } = ctx;
    const ep = await library.findEpisode(feedUrl, key);
    if (!ep) return empty('Episode not found', 'It may have been removed from the feed.');
    const prog = playback.progressOf(ep.key);
    const inQueue = playback.inQueue(ep.key);
    const transcript = ep.transcripts.find((t) => /html|plain|vtt|srt/.test(t.type)) || ep.transcripts[0];

    return h('section', { class: 'episode-page' },
      h('header', { class: 'ep-head' },
        img(ep.image, '', 'art art-lg'),
        h('div', null,
          h('a', { class: 'muted', href: link('podcast', ep.feedUrl) }, ep.podcastTitle),
          h('h1', null, ep.title),
          h('p', { class: 'muted' }, [formatDate(ep.date), formatDuration(ep.duration), prog.done ? 'Played' : '']
            .filter(Boolean).join(' · ')))),

      episodePlayer(ctx, ep),

      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', type: 'button', onclick: () => (inQueue ? playback.dequeue(ep.key) : playback.enqueue(ep)) },
          icon(inQueue ? 'check' : 'queue', 18), inQueue ? 'In queue' : 'Add to queue'),
        h('button', { class: 'btn', type: 'button', onclick: () => { playback.enqueue(ep, { front: true }); ctx.toast('Will play next'); } }, 'Play next'),
        h('button', { class: 'btn', type: 'button', onclick: () => playback.setPlayed(ep, !prog.done) },
          icon('check', 18), prog.done ? 'Mark unplayed' : 'Mark played'),
        downloads.supported ? h('button', {
          class: 'btn', type: 'button',
          onclick: () => (downloads.has(ep.audio) ? downloads.remove(ep.audio) : downloads.download(ep)),
        }, icon(downloads.has(ep.audio) ? 'trash' : 'download', 18),
        downloads.has(ep.audio) ? 'Delete download' : downloads.progress(ep.audio) ? 'Downloading…' : 'Download') : null,
        transcript ? h('a', { class: 'btn', href: transcript.url, target: '_blank', rel: 'noopener' }, 'Transcript') : null),

      h('h2', null, 'Description'),
      h('div', { class: 'notes' }, sanitizeHtml(ep.description)));
  },
};
