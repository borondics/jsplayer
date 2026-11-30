// Full player shown on an episode's page. Controls the shared audio player;
// if another episode is playing, pressing Play switches to this one.
// Includes previous/next section buttons and a clickable section list when
// the episode has chapters.
import { h, icon } from './dom.js';
import { formatTime } from './format.js';

const SPEEDS = [0.8, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2, 2.5];

export function episodePlayer(ctx, ep) {
  const { player, playback, chapters, store, bus } = ctx;
  const isCur = () => player.episode?.key === ep.key;
  let list = [];
  let seeking = false;

  const btn = (name, label, onClick, cls = '') =>
    h('button', { class: `icon-btn ${cls}`, type: 'button', title: label, 'aria-label': label, onclick: onClick }, icon(name, cls.includes('ep-play') ? 34 : 24));

  // Start this episode (optionally at a time) unless it's already loaded.
  const ensure = (startAt) => {
    if (isCur()) { if (startAt != null) player.seek(startAt); return; }
    playback.play(ep, startAt != null ? { startAt } : {});
  };

  const playBtn = btn('play', 'Play', () => (isCur() ? player.toggle() : ensure()), 'ep-play');
  const prevSec = btn('prevSection', 'Previous section', () => (isCur() ? chapters.prev() : ensure(list[0]?.start ?? 0)));
  const nextSec = btn('nextSection', 'Next section', () => (isCur() ? chapters.next() : ensure(list[1]?.start)));
  const back = btn('back', 'Skip back', () => (isCur() ? player.skip(-store.state.set.skipB) : ensure()));
  const fwd = btn('fwd', 'Skip forward', () => (isCur() ? player.skip(store.state.set.skipF) : ensure()));

  const cur = h('span', { class: 'mono small' });
  const rest = h('span', { class: 'mono small' });
  const seek = h('input', { type: 'range', min: 0, max: 1, step: 1, value: 0, class: 'ep-seek', 'aria-label': 'Seek' });
  seek.addEventListener('input', () => { seeking = true; cur.textContent = formatTime(+seek.value); });
  seek.addEventListener('change', () => { seeking = false; ensure(+seek.value); });

  const marks = h('div', { class: 'ep-marks', 'aria-hidden': 'true' });
  const section = h('div', { class: 'ep-section' });
  const speed = h('select', { 'aria-label': 'Playback speed', onchange: (e) => playback.setSpeed(+e.target.value) },
    SPEEDS.map((r) => h('option', { value: r, selected: r === store.state.set.speed }, `${r}×`)));
  const sectionList = h('ol', { class: 'section-list' });
  const sectionsBox = h('div', { class: 'sections' }, h('h2', null, 'Sections'), sectionList);

  function duration() {
    if (isCur() && isFinite(player.duration) && player.duration > 0) return player.duration;
    return playback.progressOf(ep.key).dur || ep.duration || 0;
  }
  function time() { return isCur() ? player.time : playback.progressOf(ep.key).pos || 0; }

  function renderTime() {
    const d = duration(), t = time();
    if (!seeking) {
      seek.max = Math.max(1, Math.floor(d));
      seek.value = Math.floor(t);
      cur.textContent = formatTime(t);
    }
    rest.textContent = d ? `-${formatTime(Math.max(0, d - t))}` : '';
    const idx = isCur() ? chapters.index : chapters.indexAt(list, t);
    section.textContent = list[idx]?.title ? `Section ${idx + 1}/${list.length}: ${list[idx].title}` : '';
    sectionList.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === idx));
  }

  function renderState() {
    const playing = isCur() && player.playing;
    playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 34));
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    speed.value = String(store.state.set.speed);
    renderTime();
  }

  function renderSections() {
    const has = list.length > 0;
    prevSec.hidden = !has;
    nextSec.hidden = !has;
    const d = duration();
    marks.replaceChildren(...(has && d ? list.slice(1).map((c) => h('span', { style: { left: `${(c.start / d) * 100}%` } })) : []));
    sectionList.replaceChildren(...list.map((c) => h('li', null,
      h('button', { class: 'link-btn', type: 'button', onclick: () => ensure(c.start) },
        h('span', { class: 'mono muted' }, formatTime(c.start)), ' ', c.title || 'Untitled section'))));
    sectionsBox.hidden = !has;
    renderTime();
  }

  chapters.load(ep).then((chs) => { list = chs; renderSections(); });

  const offs = [
    bus.on('player:state', renderState),
    bus.on('player:time', () => { if (isCur()) renderTime(); }),
    bus.on('chapters:changed', ({ key, chapters: chs }) => { if (key === ep.key && chs.length) { list = chs; renderSections(); } }),
    bus.on('player:time', ({ duration: d }) => { if (isCur() && d && marks.childElementCount === 0 && list.length > 1) renderSections(); }),
  ];
  ctx.onCleanup?.(() => offs.forEach((off) => off()));

  renderSections();
  renderState();

  return h('div', { class: 'ep-player' },
    h('div', { class: 'ep-seekwrap' }, seek, marks),
    h('div', { class: 'ep-times' }, cur, section, rest),
    h('div', { class: 'ep-controls' }, prevSec, back, playBtn, fwd, nextSec),
    h('div', { class: 'ep-options' }, h('label', null, 'Speed ', speed)),
    sectionsBox);
}
