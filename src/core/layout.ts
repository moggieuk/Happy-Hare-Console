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
export type Column = 'side' | 'main'
export interface Tile {
  id: string
  half?: boolean
}
export interface Layout {
  side: string[]
  main: Tile[]
}
// Its `data-panel` name, the name shown for it and, where there is one, the longer name
type PanelName = [id: string, label: string, long?: string]

export const PANELS: Record<Column, PanelName[]> = {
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
export const canHalve = (id: string) => PANELS.main.some(([name]) => name === id) && !FULL_ONLY.includes(id)

// The toolhead's movement and the trace share a row
const DEFAULT_HALF = ['toolhead-movement', 'trace']
export const DEFAULT_LAYOUT: Layout = {
  side: PANELS.side.map(([id]) => id),
  main: PANELS.main.map(([id]): Tile => (DEFAULT_HALF.includes(id) ? { id, half: true } : { id })),
}

// A saved layout made whole: panels no longer known are dropped and those it lacks follow in their usual order
export function normalizeLayout(saved: unknown): Layout {
  if (!saved || typeof saved !== 'object') return DEFAULT_LAYOUT
  const { side, main: tiles } = saved as { side?: unknown; main?: unknown }
  const ordered = (column: Column, ids: string[]) => {
    const known = PANELS[column].map(([id]) => id),
      kept = [...new Set(ids)].filter((id) => known.includes(id))
    return [...kept, ...known.filter((id) => !kept.includes(id))]
  }
  const main: Tile[] = Array.isArray(tiles) ? tiles.filter((tile) => tile && typeof tile.id === 'string') : []
  const halves = new Set(main.filter((tile) => tile.half && canHalve(tile.id)).map((tile) => tile.id))
  return {
    side: ordered('side', Array.isArray(side) ? side : []),
    main: ordered(
      'main',
      main.map((tile) => tile.id),
    ).map((id): Tile => (halves.has(id) ? { id, half: true } : { id })),
  }
}

const columnOf = (layout: Layout, id: string): Column | null =>
  layout.side.includes(id) ? 'side' : layout.main.some((tile) => tile.id === id) ? 'main' : null
const idOf = (tile: string | Tile) => (typeof tile === 'string' ? tile : tile.id)

// The panel moved to stand at `index` of its own column, counted with the panel taken out
export function moveTile(layout: Layout, id: string, index: number): Layout {
  const column = columnOf(layout, id)
  if (!column) return layout
  const tiles: (string | Tile)[] = layout[column],
    moved = tiles.find((tile) => idOf(tile) === id)!,
    rest = tiles.filter((tile) => tile !== moved)
  rest.splice(Math.max(0, Math.min(rest.length, index)), 0, moved)
  return { ...layout, [column]: rest }
}

export function toggleHalf(layout: Layout, id: string): Layout {
  if (!canHalve(id)) return layout
  return {
    ...layout,
    main: layout.main.map((tile) => (tile.id !== id ? tile : tile.half ? { id } : { id, half: true })),
  }
}

// The main panels as the rows they fall into: a half panel shares its row with a half panel next after it. `shown`
// says which panels are on the page: one that is not leaves the panel it would sit beside alone in the row
export function mainRows(layout: Layout, shown: (id: string) => boolean = () => true) {
  const rows: string[][] = []
  let open: string[] | null = null
  for (const tile of layout.main) {
    if (tile.half && open) {
      open.push(tile.id)
      open = null
    } else {
      rows.push([tile.id])
      open = tile.half ? rows.at(-1)! : null
    }
  }
  return rows.map((row) => row.filter(shown)).filter((row) => row.length)
}
