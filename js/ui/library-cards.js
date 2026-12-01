// Library cards: podcasts, folders and the "up" card.
//  - Podcast card: click opens the podcast.
//  - Folder / up card: double-click (a single tap on touch screens, or Enter) opens / goes up.
//  - Drag a card onto a folder or the up card to move it (desktop);
//    the ⋯ button offers the same actions on touch screens.
import { h, icon, img } from './dom.js';
import { link } from './router.js';
import { openMenu, askText, chooseFolder } from './dialog.js';

const DND_TYPE = 'application/x-jsplayer';

export const folderLink = (id) => (id ? link('home', id) : '#/');

const touchScreen = matchMedia('(pointer: coarse)');

// Fires on a double click with a mouse, and on a single tap on touch screens
// (double-tapping isn't discoverable on a phone, and there's no drag to select for).
function onDoubleActivate(el, fn) {
  let last = 0;
  el.addEventListener('click', (e) => {
    if (touchScreen.matches) { fn(e); return; }
    if (e.timeStamp - last < 450) { last = 0; fn(e); } else last = e.timeStamp;
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); } });
}

function draggable(el, payload) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData(DND_TYPE, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
}

function dropTarget(el, ctx, targetFolderId) {
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DND_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    el.classList.add('drop-hover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-hover'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drop-hover');
    let data;
    try { data = JSON.parse(e.dataTransfer.getData(DND_TYPE)); } catch { return; }
    moveItem(ctx, data, targetFolderId);
  });
}

function moveItem(ctx, item, target) {
  try {
    if (item.type === 'sub') ctx.folders.moveSub(item.id, target);
    else if (item.type === 'dir' && item.id !== target) ctx.folders.moveFolder(item.id, target);
  } catch (e) { ctx.toast(e.message); }
}

function moreButton(onClick) {
  return h('button', {
    class: 'card-more icon-btn', type: 'button', 'aria-label': 'Options', title: 'Options', draggable: false,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); onClick(); },
  }, icon('more', 18));
}

export function podcastCard(ctx, sub, image) {
  const { folders, library } = ctx;
  const card = h('div', { class: 'pod-card' },
    h('a', { class: 'pod-card-link', href: link('podcast', sub.u), draggable: false },
      img(image, ''),
      h('span', { class: 'pod-card-title' }, sub.t)),
    moreButton(() => openMenu(sub.t, [
      { label: 'Move to folder…', icon: 'folder', onClick: async () => {
        const target = await chooseFolder(folders, { current: sub.d || null });
        if (target !== undefined) moveItem(ctx, { type: 'sub', id: sub.u }, target);
      } },
      { label: 'Unsubscribe', icon: 'trash', danger: true, onClick: () => library.unsubscribe(sub.u) },
    ])));
  draggable(card, { type: 'sub', id: sub.u });
  return card;
}

export function folderCard(ctx, dir, images, count) {
  const { folders } = ctx;
  const art = images.filter(Boolean).slice(0, 4);
  const card = h('div', {
    class: 'pod-card folder-card', tabindex: 0, role: 'button',
    title: 'Double-click to open', 'aria-label': `Folder ${dir.n}, ${count} podcasts. Double-click to open.`,
  },
    h('div', { class: `folder-art n${art.length}` },
      art.length ? art.map((src) => img(src, '', 'folder-thumb')) : icon('folder', 56),
      h('span', { class: 'folder-badge' }, icon('folder', 16))),
    h('span', { class: 'pod-card-title' }, dir.n),
    h('span', { class: 'muted small' }, `${count} podcast${count === 1 ? '' : 's'}`),
    moreButton(() => openMenu(dir.n, [
      { label: 'Open', icon: 'folder', onClick: () => { location.hash = folderLink(dir.i); } },
      { label: 'Rename…', icon: 'settings', onClick: async () => {
        const name = await askText('Rename folder', { value: dir.n });
        if (name) folders.rename(dir.i, name);
      } },
      { label: 'Move to folder…', icon: 'folder', onClick: async () => {
        const target = await chooseFolder(folders, { exclude: dir.i, current: dir.p || null });
        if (target !== undefined) moveItem(ctx, { type: 'dir', id: dir.i }, target);
      } },
      { label: 'Delete folder (keeps podcasts)', icon: 'trash', danger: true, onClick: () => folders.remove(dir.i) },
    ])));
  card.addEventListener('click', () => {
    document.querySelectorAll('.pod-card.selected').forEach((c) => c !== card && c.classList.remove('selected'));
    card.classList.add('selected');
  });
  onDoubleActivate(card, () => { location.hash = folderLink(dir.i); });
  draggable(card, { type: 'dir', id: dir.i });
  dropTarget(card, ctx, dir.i);
  return card;
}

export function upCard(ctx, parentId) {
  const parent = ctx.folders.get(parentId);
  const label = parent ? parent.n : 'Library';
  const card = h('div', {
    class: 'pod-card up-card', tabindex: 0, role: 'button',
    title: `Double-click to go up to ${label}`, 'aria-label': `Up to ${label}. Double-click to go up.`,
  },
    h('div', { class: 'up-art' }, icon('arrowUp', 56)),
    h('span', { class: 'pod-card-title' }, 'Up'),
    h('span', { class: 'muted small' }, `to ${label}`));
  onDoubleActivate(card, () => { location.hash = folderLink(parentId); });
  dropTarget(card, ctx, parentId);
  return card;
}
