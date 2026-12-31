/*
 * Happy Hare Console
 * Panel layout
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where the page's panels go: the order of the side column's, the order and width (full, two thirds, half
 *       or third) of the main area's, and which of the side's have been moved there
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
  // At most one of the three, and none for the full width
  twoThirds?: boolean
  half?: boolean
  third?: boolean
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
    ['toolhead-movement', key('Panels.Toolhead.Short'), key('Panels.Toolhead.Title')],
    ['trace', key('Panels.Trace.Short'), key('Panels.Trace.Title')],
    ['flow-graph', key('Panels.FlowGraph.Short'), key('Panels.FlowGraph.Title')],
    ['console', key('Panels.Console.Title')],
  ],
}
// A side panel can be moved to the main area, where it starts a third wide: about the width it was made for
export const isSide = (id: string) => PANELS.side.some(([name]) => name === id)
// Most are made for the side column's width, and keep it there: their contents stay that size in the middle of a
// larger panel. What the sensors' panel lists has the room it is given, so in the main area it can be made wider
const FLUID = ['sensors']
export const keepsSize = (id: string) => isSide(id) && !FLUID.includes(id)
// The scene is drawn for the full width. The main area's other panels can be given another, and so can a side panel
// there whose contents use the room
const FULL_ONLY = ['scene']
export const canSetWidth = (id: string) =>
  FLUID.includes(id) || (PANELS.main.some(([name]) => name === id) && !FULL_ONLY.includes(id))

// What a panel lists or charts can be given more or less room
const RESIZABLE = ['toolhead-movement', 'trace', 'flow-graph', 'console']
export const canResize = (id: string) => RESIZABLE.includes(id)
export const MIN_HEIGHT = 200,
  MAX_HEIGHT = 1600
export const clampHeight = (height: number) => Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, height)))

// The toolhead's movement and the trace share a row, and so do the clog and tangle meters and the graph of what
// they watch: the meters start in the main area, to the graph's left
const DEFAULT_WIDTH: Record<string, Partial<Tile>> = {
  'toolhead-movement': { half: true },
  trace: { half: true },
  'flow-graph': { twoThirds: true },
}
const DEFAULT_MOVED: Record<string, string> = { flowguard: 'flow-graph' }
export const DEFAULT_LAYOUT: Layout = {
  side: PANELS.side.map(([id]) => id).filter((id) => !(id in DEFAULT_MOVED)),
  main: PANELS.main.flatMap(([id]): Tile[] => [
    ...Object.keys(DEFAULT_MOVED)
      .filter((moved) => DEFAULT_MOVED[moved] === id)
      .map((moved) => ({ id: moved, third: true })),
    { id, ...DEFAULT_WIDTH[id] },
  ]),
}

// A saved layout made whole: panels no longer known are dropped and those it lacks follow in their usual order, each
// in the column it belongs to
export function normalizeLayout(saved: unknown): Layout {
  if (!saved || typeof saved !== 'object') return DEFAULT_LAYOUT
  const { side, main: tiles } = saved as { side?: unknown; main?: unknown }
  const main: Tile[] = Array.isArray(tiles) ? tiles.filter((tile) => tile && typeof tile.id === 'string') : []
  const known = { side: PANELS.side.map(([id]) => id), main: PANELS.main.map(([id]) => id) }
  // The main area's own panels and the side's that were moved to it
  const placed = [...new Set(main.map((tile) => tile.id))].filter((id) => known.main.includes(id) || isSide(id))
  const kept = [...new Set(Array.isArray(side) ? (side as unknown[]) : [])].filter(
    (id): id is string => typeof id === 'string' && isSide(id) && !placed.includes(id),
  )
  const narrow = main.filter((tile) => canSetWidth(tile.id))
  const widths = new Map(narrow.map((tile) => [tile.id, widthOf(tile)]))
  const heights = new Map(
    main
      .filter((tile) => canResize(tile.id) && Number.isFinite(tile.height))
      .map((tile) => [tile.id, clampHeight(tile.height!)]),
  )
  return {
    side: [...kept, ...known.side.filter((id) => !kept.includes(id) && !placed.includes(id))],
    main: [...placed, ...known.main.filter((id) => !placed.includes(id))].map((id): Tile => ({
      id,
      ...WIDTHS[keepsSize(id) ? 'third' : (widths.get(id) ?? 'full')].flag,
      ...(heights.has(id) && { height: heights.get(id) }),
    })),
  }
}

const columnOf = (layout: Layout, id: string): Column | null =>
  layout.side.includes(id) ? 'side' : layout.main.some((tile) => tile.id === id) ? 'main' : null

// The panel moved to stand at `index` of a column, counted with the panel taken out: its own column, or for a side
// panel either. In the main area a side panel is a third wide
export function moveTile(layout: Layout, id: string, index: number, to?: Column): Layout {
  const from = columnOf(layout, id),
    column = to ?? from
  if (!from || !column || (column !== from && !isSide(id))) return layout
  const at = (length: number) => Math.max(0, Math.min(length, index))
  const side = layout.side.filter((other) => other !== id),
    main = layout.main.filter((tile) => tile.id !== id)
  if (column === 'side') side.splice(at(side.length), 0, id)
  else main.splice(at(main.length), 0, layout.main.find((tile) => tile.id === id) ?? { id, third: true })
  return { ...layout, side, main }
}

// A row is six columns wide, and a tile takes this many of them
export const ROW_SPAN = 6
// The widths a panel may have, widest first, each with how many of the row's columns it takes and how a tile says it
export type Width = 'full' | 'twoThirds' | 'half' | 'third'
const WIDTHS: Record<Width, { span: number; flag: Partial<Tile> }> = {
  full: { span: 6, flag: {} },
  twoThirds: { span: 4, flag: { twoThirds: true } },
  half: { span: 3, flag: { half: true } },
  third: { span: 2, flag: { third: true } },
}
const ORDER = Object.keys(WIDTHS) as Width[]
// The narrowest it says, so that one saved with more than one is still one width
export const widthOf = (tile: Tile): Width =>
  tile.third ? 'third' : tile.half ? 'half' : tile.twoThirds ? 'twoThirds' : 'full'
export const spanOf = (tile: Tile) => WIDTHS[widthOf(tile)].span

// The panel's next width: full, then two thirds, then half, then third, then full again
export function cycleWidth(layout: Layout, id: string): Layout {
  if (!canSetWidth(id) || !layout.main.some((tile) => tile.id === id)) return layout
  return {
    ...layout,
    main: layout.main.map((tile) => {
      if (tile.id !== id) return tile
      const next = ORDER[(ORDER.indexOf(widthOf(tile)) + 1) % ORDER.length]
      return { id: tile.id, ...WIDTHS[next].flag, ...(tile.height !== undefined && { height: tile.height }) }
    }),
  }
}

// The panel at the width given, where its width can be set
export function setWidth(layout: Layout, id: string, width: Width): Layout {
  const tile = layout.main.find((other) => other.id === id)
  if (!tile || !canSetWidth(id) || widthOf(tile) === width) return layout
  return {
    ...layout,
    main: layout.main.map((other) =>
      other === tile ? { id, ...WIDTHS[width].flag, ...(tile.height !== undefined && { height: tile.height }) } : other,
    ),
  }
}
// The width a panel of the width given has in a row with this many columns left: its own where that fits, else the
// widest that does, and its own again where none does
export function widthToFit(width: Width, room: number): Width {
  if (WIDTHS[width].span <= room) return width
  return ORDER.find((other) => WIDTHS[other].span <= room) ?? width
}

// The panels given a height, or with `null` their usual one again
export function setHeight(layout: Layout, ids: string[], height: number | null): Layout {
  return {
    ...layout,
    main: layout.main.map((tile) => {
      if (!ids.includes(tile.id) || !canResize(tile.id)) return tile
      return {
        id: tile.id,
        ...WIDTHS[widthOf(tile)].flag,
        ...(height !== null && { height: clampHeight(height) }),
      }
    }),
  }
}

// The main panels as the rows they fall into: a panel joins the row before it where that row has room for it.
// `shown` says which panels are on the page: one that is not leaves its room to the others in its row
export function mainRows(layout: Layout, shown: (id: string) => boolean = () => true) {
  const rows: string[][] = []
  let room = 0
  for (const tile of layout.main) {
    const span = spanOf(tile)
    if (span > room) {
      rows.push([])
      room = ROW_SPAN
    }
    rows.at(-1)!.push(tile.id)
    room -= span
  }
  return rows.map((row) => row.filter(shown)).filter((row) => row.length)
}

// How many of a row's columns each panel on the page takes: its own, and for the last in a row whatever the row
// has left over
export function mainSpans(layout: Layout, shown: (id: string) => boolean = () => true) {
  const spans = new Map<string, number>()
  for (const row of mainRows(layout, shown)) {
    const own = row.map((id) => spanOf(layout.main.find((tile) => tile.id === id)!))
    const spare = ROW_SPAN - own.reduce((sum, span) => sum + span, 0)
    row.forEach((id, index) => spans.set(id, own[index] + (index === row.length - 1 ? spare : 0)))
  }
  return spans
}

// The width a side panel has in its column, which in the main area it is never wider than. The clog and tangle
// meters are narrower there: one above the other, to leave the panel beside them the room
export const SIDE_WIDTH = 320
const NARROW: Record<string, number> = { flowguard: 174 }
export const fixedWidth = (id: string) => (keepsSize(id) ? (NARROW[id] ?? SIDE_WIDTH) : 0)
// How a row's width is shared out. A side panel that keeps its size has a `fixed` width, the most it is. The others
// have a `share` of what the fixed ones in their row, `rowFixed`, leave, by the columns they take
export function mainShares(layout: Layout, shown: (id: string) => boolean = () => true) {
  const spans = mainSpans(layout, shown)
  const shares = new Map<string, { fixed: number; share: number; rowFixed: number[] }>()
  for (const row of mainRows(layout, shown)) {
    const free = row.filter((id) => !fixedWidth(id))
    const rowFixed = row.map(fixedWidth).filter(Boolean)
    // What the last of the row was given to fill the row is the last free panel's where a fixed one ends it
    const own = free.map((id) => (id === row.at(-1) ? spans.get(id)! : spanOf(layout.main.find((t) => t.id === id)!)))
    if (rowFixed.length && free.length && fixedWidth(row.at(-1)!))
      own[own.length - 1] += spans.get(row.at(-1)!)! - WIDTHS.third.span
    const total = own.reduce((sum, span) => sum + span, 0)
    for (const id of row) {
      const at = free.indexOf(id)
      shares.set(id, { fixed: fixedWidth(id), share: at < 0 ? 0 : own[at] / total, rowFixed })
    }
  }
  return shares
}
