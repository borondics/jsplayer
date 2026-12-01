// Persistent player bar (mini + expandable controls). Updates in place; never re-rendered.
import { h, icon, iconButton, img } from './dom.js';
import { formatTime } from './format.js';
import { link } from './router.js';
import { setShown } from './animate.js';

const SPEEDS = [0.8, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2, 2.5];
const SLEEP = [[0, 'Off'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hour'], ['end', 'End of episode']];

export function mountPlayerBar(root, ctx) {
  const { player, playback, store, bus, chapters, media } = ctx;
  const local = () => !!player.episode?.kind; // local song or video
  let seeking = false;

  const art = img('', '', 'art art-sm');
  const title = h('a', { class: 'pb-title' });
  const sub = h('span', { class: 'pb-sub muted' });
  const playBtn = iconButton('play', 'Play', () => player.toggle(), { class: 'pb-play', size: 28 });
  // Podcasts: skip seconds. Local songs/videos: previous/next item.
  const back = iconButton('back', 'Skip back', () => (local() ? media.prev() : player.skip(-store.state.set.skipB)));
  const fwd = iconButton('fwd', 'Skip forward', () => (local() ? media.next() : player.skip(store.state.set.skipF)));
  const prevSec = iconButton('prevSection', 'Previous section', () => chapters.prev(), { class: 'pb-sec', size: 20 });
  const nextSec = iconButton('nextSection', 'Next section', () => chapters.next(), { class: 'pb-sec', size: 20 });
  prevSec.hidden = nextSec.hidden = true;
  const cur = h('span', { class: 'mono small' }, '0:00');
  const dur = h('span', { class: 'mono small' }, '0:00');
  const seek = h('input', { type: 'range', min: 0, max: 1, step: 1, value: 0, class: 'pb-seek', 'aria-label': 'Seek' });
  seek.addEventListener('input', () => { seeking = true; cur.textContent = formatTime(+seek.value); });
  seek.addEventListener('change', () => { player.seek(+seek.value); seeking = false; });

  const speed = h('select', { 'aria-label': 'Playback speed', onchange: (e) => playback.setSpeed(+e.target.value) },
    SPEEDS.map((r) => h('option', { value: r }, `${r}×`)));
  const sleep = h('select', { 'aria-label': 'Sleep timer', onchange: (e) => player.setSleep(e.target.value === 'end' ? 'end' : +e.target.value) },
    SLEEP.map(([v, l]) => h('option', { value: v }, l)));
  const next = h('button', { class: 'btn small', type: 'button', onclick: () => (local() ? media.next() : playback.next()) }, 'Next in queue');
  const shuffleBtn = h('button', { class: 'btn small', type: 'button', onclick: () => media.toggleShuffle() }, 'Shuffle');
  const repeatBtn = h('button', { class: 'btn small', type: 'button', onclick: () => media.cycleRepeat() }, 'Repeat');
  const speedLabel = h('label', null, 'Speed ', speed);
  const renderModes = () => {
    shuffleBtn.classList.toggle('primary', media.shuffle);
    repeatBtn.classList.toggle('primary', media.repeat !== 'off');
    repeatBtn.textContent = { off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: one' }[media.repeat];
  };
  bus.on('media:changed', renderModes);
  renderModes();

  const expandBtn = iconButton('expand', 'More controls', () => bar.classList.toggle('expanded'), { class: 'pb-expand' });

  const bar = h('div', { class: 'player-bar', hidden: true },
    h('div', { class: 'pb-row' },
      art,
      h('div', { class: 'pb-text' }, title, sub),
      back, playBtn, fwd, expandBtn),
    h('div', { class: 'pb-seekrow' }, prevSec, cur, seek, dur, nextSec),
    h('div', { class: 'pb-extra' },
      speedLabel, shuffleBtn, repeatBtn,
      h('label', null, h('span', null, icon('moon', 16), ' Sleep '), sleep),
      next));
  // Shown instead of the bar when the user hid it: the only way back on a phone (no keyboard).
  const showBtn = h('button', { class: 'show-player', type: 'button', hidden: true, 'aria-label': 'Show player', onclick: () => toggleBar() },
    icon('expand', 18), 'Player');
  root.append(bar, showBtn);

  // The bar shows while something is loaded, unless the user hid it (shortcut key).
  const applyVisibility = () => {
    const visible = !!player.episode && !store.state.set.barHidden;
    setShown(bar, visible); // slides out/in (see .player-bar.is-off in app.css)
    setShown(showBtn, !!player.episode && !!store.state.set.barHidden);
    document.body.classList.toggle('has-player', visible);
  };
  const shortcut = (ctx.config.shortcuts?.togglePlayer || '').toLowerCase();
  const toggleBar = () => {
    const hide = !store.state.set.barHidden;
    store.update((s) => { s.set.barHidden = hide; }, 'settings:changed');
    applyVisibility();
    if (hide && player.episode) bus.emit('toast', `Player hidden. Press ${shortcut.toUpperCase()} or use the Player button to show it.`);
  };

  bus.on('state:replaced', applyVisibility);

  bus.on('player:state', ({ playing, episode, rate }) => {
    applyVisibility();
    if (!episode) return;
    playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 28));
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    title.textContent = episode.title;
    title.href = episode.kind === 'video' ? link('media', 'watch') : episode.kind ? link('media') : link('episode', episode.feedUrl, episode.key);
    const isLocal = !!episode.kind;
    speedLabel.hidden = episode.kind === 'music';
    shuffleBtn.hidden = repeatBtn.hidden = !isLocal;
    next.textContent = isLocal ? 'Next' : 'Next in queue';
    back.replaceChildren(icon(isLocal ? 'prevSection' : 'back', 22));
    fwd.replaceChildren(icon(isLocal ? 'nextSection' : 'fwd', 22));
    back.setAttribute('aria-label', isLocal ? 'Previous' : 'Skip back');
    fwd.setAttribute('aria-label', isLocal ? 'Next' : 'Skip forward');
    if (!chapters.current) sub.textContent = episode.podcastTitle;
    if (art.dataset.src !== episode.image) { art.dataset.src = episode.image || ''; art.classList.remove('art-missing'); if (episode.image) art.src = episode.image; }
    speed.value = String(rate ?? store.state.set.speed);
  });

  bus.on('player:time', ({ time, duration }) => {
    if (seeking) return;
    const d = isFinite(duration) && duration > 0 ? duration : 0;
    seek.max = Math.max(1, Math.floor(d));
    seek.value = Math.floor(time);
    cur.textContent = formatTime(time);
    dur.textContent = d ? `-${formatTime(d - time)}` : '';
  });

  bus.on('chapters:changed', ({ chapters: list, index }) => {
    prevSec.hidden = nextSec.hidden = !list.length;
    const c = list[index];
    sub.textContent = c?.title ? `${player.episode?.podcastTitle || ''} · ${c.title}` : (player.episode?.podcastTitle || '');
  });

  bus.on('player:sleep', (v) => { if (v === null) sleep.value = '0'; });

  // Keyboard shortcuts (listed in the "?" overlay).
  const { shortcuts } = ctx;
  const playing = () => !!player.episode;
  shortcuts.add({ group: 'Player', keys: ' ', label: 'Play / pause', when: playing, run: () => player.toggle() });
  shortcuts.add({ group: 'Player', keys: 'ArrowLeft', when: playing, run: () => player.skip(-store.state.set.skipB),
    label: () => `Skip back ${store.state.set.skipB} seconds` });
  shortcuts.add({ group: 'Player', keys: 'ArrowRight', when: playing, run: () => player.skip(store.state.set.skipF),
    label: () => `Skip forward ${store.state.set.skipF} seconds` });
  if (shortcut) shortcuts.add({ group: 'Player', keys: shortcut, label: 'Hide / show the player bar', once: true, run: toggleBar });
}
