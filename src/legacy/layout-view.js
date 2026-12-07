/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The page laid out as layout.js says, and the editor in the settings menu that changes it: a map of the page in
// tiles, where a tile is dragged to a new place in its column and a main tile is clicked between full and half width.
import {PANELS, DEFAULT_LAYOUT, normalizeLayout, moveTile, toggleHalf, mainRows, canHalve} from '../core/layout.js';

const START_PX = 5;
const NAMES = Object.fromEntries([...PANELS.side, ...PANELS.main]);
const LONG_NAMES = Object.fromEntries(PANELS.main.map(([id, name, long]) => [id, long || name]));

// `saved` is the layout to start from, and `keep` is given each one the editor makes
export function createLayout(editor, saved, keep = () => {}) {
  let layout = normalizeLayout(saved), drag = null, pending = null;
  const panels = id => [...document.querySelectorAll(`[data-panel="${id}"]`)];
  // A panel off the page for now, or the library while it is a drawer in the playback window, is placed all the same
  const onPage = id => panels(id).some(panel => !panel.hidden && !panel.classList.contains('library-drawer'));

  // The library as a drawer has no place of its own to change
  const drawer = id => panels(id).some(panel => panel.classList.contains('library-drawer'));
  const tile = id => {
    const half = layout.main.some(item => item.id === id) ? Boolean(layout.main.find(item => item.id === id).half) : undefined;
    const hint = drawer(id) ? ' · shown as a drawer' : canHalve(id) ? ` · ${half ? 'half' : 'full'} width, click to change` : '';
    return `<button type="button" class="layout-tile${onPage(id) ? '' : ' absent'}${drag === id ? ' dragging' : ''}" data-tile="${id}" data-tooltip="${LONG_NAMES[id] || NAMES[id]}${hint}"${drawer(id) ? ' disabled' : ''}>${half === false ? LONG_NAMES[id] : NAMES[id]}</button>`;
  };
  function draw() {
    editor.querySelector('.layout-side').innerHTML = layout.side.map(tile).join('');
    editor.querySelector('.layout-main').innerHTML = mainRows(layout)
      .map(row => `<div class="layout-row${row.length === 1 && layout.main.find(item => item.id === row[0]).half ? ' lone' : ''}">${row.map(tile).join('')}</div>`).join('');
  }
  const showing = id => panels(id).filter(panel => !panel.hidden && !panel.classList.contains('library-drawer'));
  const collapsed = panel => panel.classList.contains('collapsed');
  const setCollapsed = (panel, to) => { if (collapsed(panel) !== to) panel.querySelector('.collapse-toggle')?.click(); };
  // The panel sharing a row with this one, where two half panels on the page do
  const partner = id => mainRows(layout, onPage).find(row => row.length === 2 && row.includes(id))?.find(other => other !== id);
  function apply() {
    layout.side.forEach((id, index) => panels(id).forEach(panel => { panel.style.order = index; }));
    // A half panel with no other beside it has the whole row
    layout.main.forEach((item, index) => panels(item.id).forEach(panel => {
      panel.style.order = index;
      panel.classList.toggle('half', Boolean(item.half && partner(item.id)));
    }));
    // Two in a row are open or shut together: open, if either is
    for (const row of mainRows(layout, onPage).filter(row => row.length === 2)) {
      const both = row.flatMap(showing);
      both.forEach(panel => setCollapsed(panel, both.every(collapsed)));
    }
    draw();
  }
  // A panel coming or going changes who shares a row, and one opened or shut takes the panel beside it along
  const watcher = new MutationObserver(records => {
    for (const {target, attributeName, oldValue} of records) {
      if (attributeName !== 'class' || target.hidden || /\bcollapsed\b/.test(oldValue || '') === collapsed(target)) continue;
      const beside = partner(target.dataset.panel);
      if (beside) showing(beside).forEach(panel => setCollapsed(panel, collapsed(target)));
    }
    apply();
  });
  for (const panel of PANELS.main.flatMap(([id]) => panels(id)))
    watcher.observe(panel, {attributes: true, attributeFilter: ['hidden', 'class'], attributeOldValue: true});
  function change(next) {
    if (next === layout) return;
    layout = next;
    keep(layout);
    apply();
  }

  // Where in its column the dragged tile would stand: after every other tile above the pointer, or left of it in
  // the pointer's own row
  function placeAt(x, y) {
    const column = editor.querySelector(layout.side.includes(drag) ? '.layout-side' : '.layout-main');
    return [...column.querySelectorAll('.layout-tile')].filter(other => other.dataset.tile !== drag).filter(other => {
      const box = other.getBoundingClientRect();
      return box.bottom <= y || (box.top <= y && box.left+box.width/2 < x);
    }).length;
  }
  function move(event) {
    if (!drag && pending && Math.hypot(event.clientX-pending.x, event.clientY-pending.y) >= START_PX) {
      drag = pending.id;
      document.body.classList.add('dragging-layout');
    }
    if (!drag) return;
    event.preventDefault();
    change(moveTile(layout, drag, placeAt(event.clientX, event.clientY)));
    draw();
  }
  function end() {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    if (drag) {
      // The press that ends a drag is not a click on the tile
      const swallow = event => { event.stopPropagation(); event.preventDefault(); };
      document.addEventListener('click', swallow, {capture: true, once: true});
      setTimeout(() => document.removeEventListener('click', swallow, {capture: true}));
    }
    // Only a drag redraws: a tile replaced under a press would never get its click
    const dragged = drag;
    drag = pending = null;
    document.body.classList.remove('dragging-layout');
    if (dragged) draw();
  }
  editor.addEventListener('pointerdown', event => {
    const pressed = event.target.closest('.layout-tile');
    if (!pressed || pressed.disabled || event.button !== 0 || drag || pending) return;
    pending = {id: pressed.dataset.tile, x: event.clientX, y: event.clientY};
    document.addEventListener('pointermove', move, {passive: false});
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
  editor.addEventListener('click', event => {
    const pressed = event.target.closest('.layout-tile');
    if (pressed?.disabled) return;
    if (pressed) change(toggleHalf(layout, pressed.dataset.tile));
    else if (event.target.closest('.layout-reset')) change(DEFAULT_LAYOUT);
  });

  apply();
  // `apply` again once a panel has been added to the page; `draw` when panels may have come or gone
  // A layout from elsewhere, which is not handed back
  const set = next => { layout = normalizeLayout(next); apply(); };
  return {apply, draw, set};
}
