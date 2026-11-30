// Modal dialogs built on <dialog>: menus, text input and a folder picker.
import { h, icon } from './dom.js';

export function openDialog(title, ...body) {
  const dlg = h('dialog', { class: 'dialog' },
    h('div', { class: 'dialog-head' }, h('h3', null, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close', 20))),
    ...body);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // click on backdrop
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

// items: [{ label, icon?, danger?, onClick }]
export function openMenu(title, items) {
  const dlg = openDialog(title, h('div', { class: 'menu-list' }, items.map((it) =>
    h('button', {
      class: `menu-item ${it.danger ? 'danger' : ''}`, type: 'button',
      onclick: () => { dlg.close(); it.onClick(); },
    }, it.icon ? icon(it.icon, 18) : null, it.label))));
  return dlg;
}

// Resolves to the trimmed text, or null if cancelled.
export function askText(title, { value = '', placeholder = '', ok = 'Save' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { type: 'text', value, placeholder, maxlength: 60, required: true, autocomplete: 'off' });
    const form = h('form', {
      class: 'dialog-form',
      onsubmit: (e) => { e.preventDefault(); if (!input.value.trim()) return; result = input.value.trim(); dlg.close(); },
    }, input, h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'submit' }, ok),
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel')));
    const dlg = openDialog(title, form);
    dlg.addEventListener('close', () => resolve(result));
    input.select();
  });
}

// Resolves to a folder id, null for top level, or undefined if cancelled.
export function chooseFolder(folders, { exclude, current } = {}) {
  return new Promise((resolve) => {
    let result;
    const pick = (id) => { result = id; dlg.close(); };
    const option = (label, id, depth) => h('button', {
      class: `menu-item ${current === id ? 'is-current' : ''}`, type: 'button',
      style: { paddingLeft: `${14 + depth * 18}px` }, onclick: () => pick(id),
    }, icon(id ? 'folder' : 'home', 18), label, current === id ? h('span', { class: 'muted small' }, ' (current)') : null);
    const dlg = openDialog('Move to…', h('div', { class: 'menu-list' },
      option('Library (top level)', null, 0),
      folders.tree(exclude).map(({ dir, depth }) => option(dir.n, dir.i, depth + 1))));
    dlg.addEventListener('close', () => resolve(result));
  });
}
