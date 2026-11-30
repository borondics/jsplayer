// Keyboard shortcuts: one registry, one keydown listener, and the "?" help overlay
// that lists everything registered. Modules add their own shortcuts with
// shortcuts.add({ keys, label, run, when?, group? }).
//
//   keys   key values as in KeyboardEvent.key ('p', '?', 'ArrowLeft', ' ' for Space)
//   label  what the help overlay shows (a string, or a function returning one)
//   run    handler, called with the event
//   when   optional () => boolean; the shortcut is inactive (but still listed) when false
//   group  heading in the overlay
//
// Shortcuts never fire while typing in a text field or with Cmd/Ctrl/Alt held.
import { h } from './dom.js';
import { removeAnimated } from './animate.js';

const KEY_NAMES = { ' ': 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc' };
const keyName = (k) => KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k);
const norm = (k) => (k.length === 1 ? k.toLowerCase() : k);

// Elements where a key press means typing (or activating the element), not a shortcut.
const TYPING = 'input, textarea, select, [contenteditable]';
const ACTIVATING = 'button, a, summary'; // Space/Enter act on these, so leave them alone

export function createShortcuts({ helpKey = '?' } = {}) {
  const list = [];
  let overlay = null;
  let returnFocus = null;

  const onOutside = (e) => { if (overlay && !overlay.contains(e.target)) closeHelp(); };

  function closeHelp() {
    if (!overlay) return;
    removeAnimated(overlay);
    overlay = null;
    removeEventListener('pointerdown', onOutside, true);
    returnFocus?.focus?.({ preventScroll: true });
  }

  function openHelp() {
    if (overlay) return;
    returnFocus = document.activeElement;
    const groups = new Map();
    for (const s of list) {
      if (!groups.has(s.group)) groups.set(s.group, []);
      groups.get(s.group).push(s);
    }
    overlay = h('div', {
      class: 'shortcuts-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Keyboard shortcuts', tabindex: '-1',
      onclick: closeHelp,
    },
      h('div', { class: 'shortcuts-box' },
        h('h2', null, 'Keyboard shortcuts'),
        [...groups].map(([group, items]) => h('section', null,
          group ? h('h3', null, group) : null,
          h('dl', null, items.map((s) => [
            h('dt', null, s.keys.map((k, i) => [i ? h('span', { class: 'or' }, ' or ') : null, h('kbd', null, keyName(k))])),
            h('dd', null, typeof s.label === 'function' ? s.label() : s.label),
          ])))),
        h('p', { class: 'shortcuts-hint' }, 'Press ', h('kbd', null, keyName(helpKey)), ' or ', h('kbd', null, 'Esc'), ' to close')));
    document.body.append(overlay);
    overlay.focus();
    addEventListener('pointerdown', onOutside, true); // a click on the page around the panel closes it
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (overlay) {
      // While the overlay is open, keys only close it.
      if (e.key === 'Escape' || e.key === helpKey) { e.preventDefault(); closeHelp(); }
      return;
    }
    if (e.target.closest?.(TYPING)) return;
    if (e.key === helpKey && !e.repeat) { e.preventDefault(); openHelp(); return; }
    const key = norm(e.key);
    const s = list.find((x) => x.keys.some((k) => norm(k) === key));
    if (!s || (s.when && !s.when())) return;
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.(ACTIVATING)) return;
    if (s.once && e.repeat) return;
    e.preventDefault();
    s.run(e);
  });

  return {
    add(s) { list.push({ group: '', ...s, keys: [].concat(s.keys).filter(Boolean) }); },
    openHelp,
    closeHelp,
    get open() { return !!overlay; },
    list: () => list.slice(),
  };
}
