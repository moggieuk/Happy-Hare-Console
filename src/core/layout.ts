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

import { key } from './i18n.ts'
import type { MessageKey } from './i18n.ts'

// Each panel by its `data-panel` name, with the name shown for it in the editor and, where a full-width tile has
// room for a longer one, that
type Column = 'side' | 'main'
interface Tile {
  id: string
  half?: boolean
  // Its height in pixels, where it has been given one
  height?: number
}
export interface Layout {
  side: string[]
  main: Tile[]
}
// Its `data-panel` name, the message that names it and, where there is one, the message that is its longer name
type PanelName = [id: string, label: MessageKey, long?: MessageKey]

export const PANELS: Record<Column, PanelName[]> = {
  side: [
    ['connection', key('Panels.Connection.Title')],
    ['playback', key('Panels.Playback.Short')],
    ['tool-mapping', key('Panels.ToolMapping.Title')],
    ['flowguard', key('Panels.FlowGuard.Short')],
    ['sensors', key('Panels.Sensors.Short')],
    ['parameters', key('Panels.Parameters.Short')],
  ],
  main: [
    ['scene', key('Panels.Scene.Title')],
    ['library', key('Panels.Library.Short'), key('Panels.Library.Title')],
    ['toolhead-movement', key('Panels.Toolhead.Short'), key('Panels.Toolhead.Title')],
    ['trace', key('Panels.Trace.Short'), key('Panels.Trace.Title')],
    ['flow-graph', key('Panels.FlowGraph.Short'), key('Panels.FlowGraph.Title')],
    ['console', key('Panels.Console.Title')],
  ],
}
// The scene is drawn for the full width
const FULL_ONLY = ['scene']
export const canHalve = (id: string) => PANELS.main.some(([name]) => name === id) && !FULL_ONLY.includes(id)

// What a panel lists or charts can be given more or less room
const RESIZABLE = ['toolhead-movement', 'trace', 'flow-graph', 'console']
export const canResize = (id: string) => RESIZABLE.includes(id)
export const MIN_HEIGHT = 200,
  MAX_HEIGHT = 1600
export const clampHeight = (height: number) => Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, height)))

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
  const heights = new Map(
    main
      .filter((tile) => canResize(tile.id) && Number.isFinite(tile.height))
      .map((tile) => [tile.id, clampHeight(tile.height!)]),
  )
  return {
    side: ordered('side', Array.isArray(side) ? side : []),
    main: ordered(
      'main',
      main.map((tile) => tile.id),
    ).map((id): Tile => ({
      id,
      ...(halves.has(id) && { half: true }),
      ...(heights.has(id) && { height: heights.get(id) }),
    })),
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
    main: layout.main.map((tile) => {
      if (tile.id !== id) return tile
      const { half, ...rest } = tile
      return half ? rest : { ...rest, half: true }
    }),
  }
}

// The panels given a height, or with `null` their usual one again
export function setHeight(layout: Layout, ids: string[], height: number | null): Layout {
  return {
    ...layout,
    main: layout.main.map((tile) => {
      if (!ids.includes(tile.id) || !canResize(tile.id)) return tile
      return {
        id: tile.id,
        ...(tile.half && { half: true }),
        ...(height !== null && { height: clampHeight(height) }),
      }
    }),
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
