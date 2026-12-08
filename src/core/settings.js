/*
 * Happy Hare Console
 * Settings
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the Console remembers: the choices in its settings menu, where its panels go and which are shut
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// One object, kept by the browser and, once connected, by the printer's Moonraker database.
import { DEFAULT_LAYOUT, normalizeLayout } from './layout.js'

const oneOf =
  (...values) =>
  (value) =>
    values.includes(value)
const flag = (value) => typeof value === 'boolean'
const within = (min, max) => (value) => Number.isInteger(value) && value >= min && value <= max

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
}
const MAX_PANELS = 64

// Which panels are shut, by title; one never opened or shut is not listed
function normalizeCollapsed(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved)
      .filter(([, shut]) => flag(shut))
      .slice(0, MAX_PANELS),
  )
}

export const DEFAULTS = {
  ...Object.fromEntries(Object.entries(SETTINGS).map(([key, [usual]]) => [key, usual])),
  layout: DEFAULT_LAYOUT,
  collapsed: {},
}

// Saved settings made whole: a value that cannot be is replaced by the usual one, and anything unknown is dropped
export function normalizeSettings(saved) {
  const from = saved && typeof saved === 'object' ? saved : {}
  const settings = Object.fromEntries(
    Object.entries(SETTINGS).map(([key, [usual, valid]]) => [key, valid(from[key]) ? from[key] : usual]),
  )
  return { ...settings, layout: normalizeLayout(from.layout), collapsed: normalizeCollapsed(from.collapsed) }
}
