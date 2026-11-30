// Playback engine: wraps one media element + the Media Session API (lock screen,
// headphone buttons). It's a <video> element so it can show local videos too; for
// audio it simply stays hidden. Knows nothing about storage or queues.
// The element must stay in the document (a detached element pauses), so it lives
// in `mount` (the video dock) and is moved around by ui/video-dock.js.
//
// Events (via bus): 'player:state' {playing, episode}, 'player:time' {time, duration},
//                   'player:ended' episode, 'player:error' error

export function createPlayer({ bus, mount = document.body }) {
  const audio = document.createElement('video');
  audio.preload = 'metadata';
  audio.playsInline = true;
  audio.setAttribute('playsinline', '');
  audio.className = 'media-el';
  mount.append(audio);
  let episode = null;
  let sleepTimer = null;
  let sleepAtEnd = false;
  let lastPosUpdate = 0;
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;

  const emitState = () => bus.emit('player:state', { playing: !audio.paused, episode, rate: audio.playbackRate });

  audio.addEventListener('play', () => { emitState(); if (ms) ms.playbackState = 'playing'; });
  audio.addEventListener('pause', () => { emitState(); if (ms) ms.playbackState = 'paused'; });
  audio.addEventListener('ratechange', emitState);
  audio.addEventListener('loadedmetadata', () => bus.emit('player:time', { time: audio.currentTime, duration: audio.duration }));
  audio.addEventListener('timeupdate', () => {
    bus.emit('player:time', { time: audio.currentTime, duration: audio.duration || episode?.duration || 0 });
    const now = Date.now();
    if (ms?.setPositionState && now - lastPosUpdate > 5000 && isFinite(audio.duration)) {
      lastPosUpdate = now;
      try { ms.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate }); } catch { /* ignore */ }
    }
  });
  audio.addEventListener('ended', () => {
    if (sleepAtEnd) { sleepAtEnd = false; bus.emit('player:sleep', null); emitState(); return; }
    bus.emit('player:ended', episode);
  });
  audio.addEventListener('error', () => {
    if (!episode) return;
    bus.emit('player:error', new Error('Could not play this episode (network or unsupported format).'));
  });

  const api = {
    audio,
    element: audio,
    get episode() { return episode; },
    get playing() { return !audio.paused; },
    get time() { return audio.currentTime; },
    get duration() { return audio.duration || episode?.duration || 0; },

    // Call play() synchronously from a click handler; iOS blocks deferred playback.
    load(ep, { startAt = 0, autoplay = true, rate = 1 } = {}) {
      episode = ep;
      audio.src = ep.audio;
      audio.playbackRate = rate;
      const seek = () => { if (startAt > 0 && startAt < (audio.duration || Infinity) - 2) audio.currentTime = startAt; };
      if (audio.readyState >= 1) seek(); else audio.addEventListener('loadedmetadata', seek, { once: true });
      if (ms) {
        ms.metadata = new MediaMetadata({
          title: ep.title, artist: ep.podcastTitle, album: ep.podcastTitle,
          artwork: ep.image ? [{ src: ep.image, sizes: '512x512' }] : [],
        });
      }
      emitState();
      if (autoplay) return api.play();
      return Promise.resolve();
    },
    setArtwork(url) {
      if (!episode) return;
      episode.image = url;
      if (ms?.metadata) ms.metadata = new MediaMetadata({ title: ms.metadata.title, artist: ms.metadata.artist, album: ms.metadata.album, artwork: [{ src: url, sizes: '512x512' }] });
      emitState();
    },
    play() { return audio.play().catch((e) => { if (e.name !== 'AbortError') bus.emit('player:error', e); }); },
    pause() { audio.pause(); },
    toggle() { return audio.paused ? api.play() : api.pause(); },
    seek(t) { if (isFinite(t)) audio.currentTime = Math.max(0, Math.min(t, audio.duration || t)); },
    skip(delta) { api.seek(audio.currentTime + delta); },
    setRate(r) { audio.playbackRate = r; },
    stop() { audio.pause(); audio.removeAttribute('src'); audio.load(); episode = null; emitState(); },

    // minutes: number, 'end' (end of episode) or 0 to cancel
    setSleep(minutes) {
      clearTimeout(sleepTimer); sleepTimer = null; sleepAtEnd = false;
      if (minutes === 'end') sleepAtEnd = true;
      else if (minutes > 0) sleepTimer = setTimeout(() => { audio.pause(); sleepTimer = null; bus.emit('player:sleep', null); }, minutes * 60000);
      bus.emit('player:sleep', minutes || null);
    },

    bindMediaKeys({ next, prev, skipBack, skipForward }) {
      if (!ms) return;
      const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported */ } };
      set('play', () => api.play());
      set('pause', () => api.pause());
      set('seekbackward', (d) => api.skip(-(d.seekOffset || skipBack())));
      set('seekforward', (d) => api.skip(d.seekOffset || skipForward()));
      set('seekto', (d) => api.seek(d.seekTime));
      set('nexttrack', () => next());
      if (prev) set('previoustrack', () => prev());
    },
  };
  return api;
}
