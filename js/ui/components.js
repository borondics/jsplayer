// Reusable UI pieces shared by several views.
import { h, icon, iconButton, img } from './dom.js';
import { formatDate, formatDuration, formatTime, formatBytes } from './format.js';
import { link } from './router.js';
import { plainText } from '../feeds/sanitize.js';

export function episodeRow(ctx, ep, { showPodcast = false, queueControls = false, compact = false } = {}) {
  const { playback, downloads, player } = ctx;
  const prog = playback.progressOf(ep.key);
  const isCurrent = player.episode?.key === ep.key;
  const remaining = prog.pos && !prog.done && (prog.dur || ep.duration)
    ? `${formatTime((prog.dur || ep.duration) - prog.pos)} left` : formatDuration(ep.duration);

  const dl = downloads.progress(ep.audio);
  const dlLabel = downloads.has(ep.audio) ? 'Downloaded'
    : dl ? `Downloading ${dl.total ? Math.round((dl.received / dl.total) * 100) + '%' : formatBytes(dl.received)}` : '';

  const playBtn = h('button', {
    class: `play-chip ${isCurrent && player.playing ? 'is-playing' : ''}`, type: 'button',
    'aria-label': isCurrent && player.playing ? 'Pause' : 'Play',
    onclick: (e) => { e.stopPropagation(); if (isCurrent) player.toggle(); else playback.play(ep); },
  }, icon(isCurrent && player.playing ? 'pause' : 'play', 18));

  const actions = h('div', { class: 'row-actions' },
    queueControls
      ? [iconButton('up', 'Move up', () => playback.move(ep.key, -1)),
         iconButton('down', 'Move down', () => playback.move(ep.key, 1)),
         iconButton('close', 'Remove from queue', () => playback.dequeue(ep.key))]
      : iconButton(playback.inQueue(ep.key) ? 'check' : 'queue', playback.inQueue(ep.key) ? 'In queue' : 'Add to queue',
          () => (playback.inQueue(ep.key) ? playback.dequeue(ep.key) : playback.enqueue(ep))),
    downloads.supported && iconButton(downloads.has(ep.audio) ? 'trash' : dl ? 'close' : 'download',
      downloads.has(ep.audio) ? 'Delete download' : dl ? 'Cancel download' : 'Download for offline',
      () => (downloads.has(ep.audio) ? downloads.remove(ep.audio) : dl ? downloads.cancel(ep.audio) : downloads.download(ep))),
  );

  const cls = `episode ${prog.done ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}`;

  // Compact: one line per episode (used inside a podcast). The whole line opens the episode.
  if (compact) {
    const href = link('episode', ep.feedUrl, ep.key);
    const line = h('div', { class: `${cls} episode-line`, onclick: (e) => { if (!e.target.closest('button, a')) location.hash = href; } },
      playBtn,
      h('a', { class: 'line-title', href, title: ep.title }, ep.title),
      h('span', { class: 'line-meta muted' },
        prog.pos && !prog.done && prog.dur ? h('progress', { max: prog.dur, value: prog.pos }) : null,
        dlLabel ? h('span', { class: 'badge', dataset: { dl: ep.audio } }, dlLabel) : null,
        h('span', { class: 'line-date' }, formatDate(ep.date)),
        h('span', { class: 'line-dur' }, prog.done ? 'Played' : remaining)),
      actions);
    return line;
  }

  return h('article', { class: cls },
    showPodcast ? img(ep.podcastImage || ep.image, '', 'art art-sm') : null,
    h('div', { class: 'episode-main' },
      h('div', { class: 'meta' },
        showPodcast ? h('span', { class: 'pod-name' }, ep.podcastTitle) : null,
        h('span', null, formatDate(ep.date))),
      h('a', { class: 'episode-title', href: link('episode', ep.feedUrl, ep.key) }, ep.title),
      showPodcast ? null : h('p', { class: 'summary' }, plainText(ep.description, 160)),
      h('div', { class: 'episode-foot' },
        playBtn,
        h('span', { class: 'muted' }, prog.done ? 'Played' : remaining),
        dlLabel ? h('span', { class: 'badge', dataset: { dl: ep.audio } }, dlLabel) : null,
        prog.pos && !prog.done && prog.dur ? h('progress', { max: prog.dur, value: prog.pos }) : null,
        actions)));
}

export function empty(title, text, action) {
  return h('div', { class: 'empty' }, h('h3', null, title), h('p', null, text), action || null);
}

export function spinner(label = 'Loading…') {
  return h('div', { class: 'loading' }, h('span', { class: 'spin' }), label);
}
