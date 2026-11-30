// Where the media element is shown. Audio: hidden. Video: inside the video page
// when it's open, otherwise in a small floating window (click it to return).
import { h, iconButton } from './dom.js';
import { link } from './router.js';

export function createVideoDock({ bus }) {
  let player = null;
  const dock = h('div', { class: 'video-dock', title: 'Open video' });
  const close = iconButton('close', 'Stop video', (e) => { e.stopPropagation(); player.pause(); document.body.classList.remove('video-floating'); }, { class: 'dock-close', size: 18 });
  dock.append(close);
  dock.addEventListener('click', () => { location.hash = link('media', 'watch'); });
  document.body.append(dock);
  let host = null; // element on the video page holding the player, if open

  const isVideo = () => player?.episode?.kind === 'video';
  function place() {
    if (!player) return;
    const el = player.element;
    const target = host && isVideo() ? host : dock;
    if (el.parentNode !== target) target.prepend(el); // moving in one task keeps playback going
    el.controls = target !== dock; // native controls (fullscreen, PiP) on the watch page
    document.body.classList.toggle('video-floating', isVideo() && !host && player.playing);
  }

  bus.on('player:state', place);

  return {
    mount: dock,
    connect(p) { player = p; },
    // Called by the video page; returns a function that gives the element back.
    attach(container) { host = container; place(); return () => { host = null; place(); }; },
  };
}
