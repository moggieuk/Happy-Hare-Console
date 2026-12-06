/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The page laid out as layout.js says, and the editor in the settings menu that changes it: a map of the page in
// tiles, where a tile is dragged to a new place in its column and a main tile is clicked between full and half width.
import {PANELS, DEFAULT_LAYOUT, normalizeLayout, moveTile, toggleHalf, mainRows, canHalve} from './layout.js';

const KEY = 'hh-console-layout', START_PX = 5;
const NAMES = Object.fromEntries([...PANELS.side, ...PANELS.main]);

export function createLayout(editor) {
  let layout = DEFAULT_LAYOUT, drag = null, pending = null;
  try { layout = normalizeLayout(JSON.parse(localStorage.getItem(KEY))); } catch { /* the usual layout */ }
  const panels = id => [...document.querySelectorAll(`[data-panel="${id}"]`)];
  // A panel off the page for now, or the library while it is a drawer in the playback window, is placed all the same
  const onPage = id => panels(id).some(panel => !panel.hidden && !panel.classList.contains('library-drawer'));

  const tile = id => {
    const half = layout.main.find(item => item.id === id)?.half;
    const hint = canHalve(id) ? ` · ${half ? 'half' : 'full'} width, click to change` : '';
    return `<button type="button" class="layout-tile${onPage(id) ? '' : ' absent'}${drag === id ? ' dragging' : ''}" data-tile="${id}" data-tooltip="${NAMES[id]}${hint}">${NAMES[id]}</button>`;
  };
  function draw() {
    editor.querySelector('.layout-side').innerHTML = layout.side.map(tile).join('');
    editor.querySelector('.layout-main').innerHTML = mainRows(layout)
      .map(row => `<div class="layout-row${row.length === 1 && layout.main.find(item => item.id === row[0]).half ? ' lone' : ''}">${row.map(tile).join('')}</div>`).join('');
  }
  function apply() {
    layout.side.forEach((id, index) => panels(id).forEach(panel => { panel.style.order = index; }));
    layout.main.forEach((item, index) => panels(item.id).forEach(panel => {
      panel.style.order = index;
      panel.classList.toggle('half', Boolean(item.half));
    }));
    draw();
  }
  function change(next) {
    if (next === layout) return;
    layout = next;
    try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* not kept */ }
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
    if (!pressed || event.button !== 0 || drag || pending) return;
    pending = {id: pressed.dataset.tile, x: event.clientX, y: event.clientY};
    document.addEventListener('pointermove', move, {passive: false});
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
  editor.addEventListener('click', event => {
    const pressed = event.target.closest('.layout-tile');
    if (pressed) change(toggleHalf(layout, pressed.dataset.tile));
    else if (event.target.closest('.layout-reset')) change(DEFAULT_LAYOUT);
  });

  apply();
  // `apply` again once a panel has been added to the page; `draw` when panels may have come or gone
  return {apply, draw};
}
