/*
 * Happy Hare Console
 * Panel layout
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where the page's panels go: the order of the side column's, and the order and width (full or half) of
 *       the main area's
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The ui store applies it and LayoutEditor.vue edits it.

// Each panel by its `data-panel` name, with the name shown for it in the editor and, where a full-width tile has
// room for a longer one, that
export const PANELS = {
  side: [
    ['connection', 'Connection'],
    ['playback', 'Playback'],
    ['tool-mapping', 'Tool mapping'],
    ['sensors', 'Sensors'],
    ['parameters', 'Parameters'],
  ],
  main: [
    ['scene', 'Playback window'],
    ['library', 'Spoolman', 'Spoolman library'],
    ['toolhead-movement', 'Toolhead', 'Toolhead movement'],
    ['trace', 'Trace', 'Movement trace'],
    ['console', 'Console'],
  ],
}
// The scene is drawn for the full width
const FULL_ONLY = ['scene']
export const canHalve = (id) => PANELS.main.some(([name]) => name === id) && !FULL_ONLY.includes(id)

// The toolhead's movement and the trace share a row
const DEFAULT_HALF = ['toolhead-movement', 'trace']
export const DEFAULT_LAYOUT = {
  side: PANELS.side.map(([id]) => id),
  main: PANELS.main.map(([id]) => (DEFAULT_HALF.includes(id) ? { id, half: true } : { id })),
}

// A saved layout made whole: panels no longer known are dropped and those it lacks follow in their usual order
export function normalizeLayout(saved) {
  if (!saved) return DEFAULT_LAYOUT
  const ordered = (column, ids) => {
    const known = PANELS[column].map(([id]) => id),
      kept = [...new Set(ids)].filter((id) => known.includes(id))
    return [...kept, ...known.filter((id) => !kept.includes(id))]
  }
  const main = Array.isArray(saved?.main) ? saved.main.filter((tile) => tile && typeof tile.id === 'string') : []
  const halves = new Set(main.filter((tile) => tile.half && canHalve(tile.id)).map((tile) => tile.id))
  return {
    side: ordered('side', Array.isArray(saved?.side) ? saved.side : []),
    main: ordered(
      'main',
      main.map((tile) => tile.id),
    ).map((id) => (halves.has(id) ? { id, half: true } : { id })),
  }
}

const columnOf = (layout, id) =>
  layout.side.includes(id) ? 'side' : layout.main.some((tile) => tile.id === id) ? 'main' : null
const idOf = (tile) => (typeof tile === 'string' ? tile : tile.id)

// The panel moved to stand at `index` of its own column, counted with the panel taken out
export function moveTile(layout, id, index) {
  const column = columnOf(layout, id)
  if (!column) return layout
  const tiles = layout[column],
    moved = tiles.find((tile) => idOf(tile) === id),
    rest = tiles.filter((tile) => tile !== moved)
  rest.splice(Math.max(0, Math.min(rest.length, index)), 0, moved)
  return { ...layout, [column]: rest }
}

export function toggleHalf(layout, id) {
  if (!canHalve(id)) return layout
  return {
    ...layout,
    main: layout.main.map((tile) => (tile.id !== id ? tile : tile.half ? { id } : { id, half: true })),
  }
}

// The main panels as the rows they fall into: a half panel shares its row with a half panel next after it. `shown`
// says which panels are on the page: one that is not leaves the panel it would sit beside alone in the row
export function mainRows(layout, shown = () => true) {
  const rows = []
  let open = null
  for (const tile of layout.main) {
    if (tile.half && open) {
      open.push(tile.id)
      open = null
    } else {
      rows.push([tile.id])
      open = tile.half ? rows.at(-1) : null
    }
  }
  return rows.map((row) => row.filter(shown)).filter((row) => row.length)
}
