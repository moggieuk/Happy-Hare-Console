/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// What the Console remembers: the choices in its settings menu, where its panels go and which are shut. One object,
// kept by the browser and, once connected, by the printer's Moonraker database.
import {DEFAULT_LAYOUT, normalizeLayout} from './layout.js';

const oneOf = (...values) => value => values.includes(value);
const flag = value => typeof value === 'boolean';
const within = (min, max) => value => Number.isInteger(value) && value >= min && value <= max;

// Each setting's usual value and what it may hold
const SETTINGS = {
  theme: ['dark', oneOf('dark', 'light')],
  spoolStyle: ['cardboard-windowed', oneOf('cardboard-windowed', 'dark-windowed', 'cardboard-solid', 'dark-solid')],
  spoolRealism: [true, flag],
  spoolAngle: [77, within(65, 90)],
  spoolSpacing: [25, within(10, 60)],
  unitLogos: [true, flag],
  unitNames: [true, flag],
  toolNumbers: [true, flag],
  showDimensions: [true, flag],
  libraryLayout: ['drawer', oneOf('drawer', 'panel')],
  statusHistory: [5000, oneOf(500, 1000, 2500, 5000, 10000)],
  bowdenSpeed: [1, oneOf(1, 2, 4)],
  purgeSpeed: [1, oneOf(1, 4, 8)],
  originCorner: ['front-left', oneOf('front-left', 'front-right', 'rear-left', 'rear-right')],
};
const MAX_PANELS = 64;

// Which panels are shut, by title; one never opened or shut is not listed
function normalizeCollapsed(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  return Object.fromEntries(Object.entries(saved).filter(([, shut]) => flag(shut)).slice(0, MAX_PANELS));
}

export const DEFAULTS = {...Object.fromEntries(Object.entries(SETTINGS).map(([key, [usual]]) => [key, usual])),
  layout: DEFAULT_LAYOUT, collapsed: {}};

// Saved settings made whole: a value that cannot be is replaced by the usual one, and anything unknown is dropped
export function normalizeSettings(saved) {
  const from = saved && typeof saved === 'object' ? saved : {};
  const settings = Object.fromEntries(Object.entries(SETTINGS)
    .map(([key, [usual, valid]]) => [key, valid(from[key]) ? from[key] : usual]));
  return {...settings, layout: normalizeLayout(from.layout), collapsed: normalizeCollapsed(from.collapsed)};
}

// The settings an earlier Console kept under a key each. `storage` is the browser's; the origin corner was kept for
// each printer address, so the one for `printer` is taken
export function migrateLegacy(storage, printer) {
  const read = key => { try { return storage.getItem(key); } catch { return null; } };
  const saved = {};
  if (read('hh-console-theme')) saved.theme = read('hh-console-theme');
  if (read('hh-console-status-history')) saved.statusHistory = Number(read('hh-console-status-history'));
  if (read('hh-console-library-layout')) saved.libraryLayout = read('hh-console-library-layout');
  if (read(`hh-console-origin-corner:${printer}`)) saved.originCorner = read(`hh-console-origin-corner:${printer}`);
  try { saved.layout = JSON.parse(read('hh-console-layout')); } catch { /* the usual layout */ }
  const prefix = 'hh-console-collapsed-';
  saved.collapsed = {};
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) saved.collapsed[key.slice(prefix.length)] = read(key) === '1';
    }
  } catch { /* none kept */ }
  return normalizeSettings(saved);
}
