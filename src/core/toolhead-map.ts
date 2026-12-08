/*
 * Happy Hare Console
 * Toolhead movement chart
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The toolhead movement chart: the build plate from above with the positions Happy Hare's macros send the
 *       toolhead to, the path it has taken, and beside it a strip showing the height along that path
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { escape, finite, number } from './util.ts'
import { key, t } from './i18n.ts'
import type { MessageKey } from './i18n.ts'

// A macro's variables, and every macro's by its name
type Variables = Record<string, unknown>
type Macros = Record<string, Variables | undefined>
// The toolhead's travel: [x, y, z] each
interface Limits {
  min: number[]
  max: number[]
}
interface Named {
  id: string
  label: string
  param?: string
}
type PointMarker = Named & { kind: 'park' | 'pin' | 'purge' | 'saved'; x: number; y: number }
type SpanMarker = Named & { kind: 'span'; x: number; x2: number; y: number }
type LineMarker = Named & { kind: 'line'; axis: 'x' | 'y'; value: number }
type Placed = PointMarker | SpanMarker
type Marker = Placed | LineMarker
interface HeightMark {
  label: string
  z: number
  param?: string
}
export interface Move {
  from: number[]
  to: number[]
  origin?: number[]
  speed?: number
  acceleration?: number
}
interface Trail {
  active: boolean
  last: number[] | null
  path: { from: number[]; to: number[] }[]
}
// [left, top, right, bottom]
type Box = [number, number, number, number]

const LEFT = 10,
  TOP = 8,
  PLATE = 230,
  GAP = 16,
  STRIP = 34,
  RIGHT = 56,
  BOTTOM = 16
const REGULAR = '#808080',
  CURRENT = '#2ca9bc'
const NO_MOVE = -999,
  LOWEST_STRIP = 5
// How far down its box the chart is drawn, into the room spare under it
const DROP = 6.4
// A letter's width at the chart's text size, and how far a name may be moved up or down from its marker
const LETTER = 2.7,
  ROW = 5.5,
  NAME_GAP = 2

const PARKS: [string, MessageKey][] = [
  ['park_toolchange', key('Toolhead.Parks.Toolchange')],
  ['park_runout', key('Toolhead.Parks.Runout')],
  ['park_pause', key('Toolhead.Parks.Pause')],
  ['park_cancel', key('Toolhead.Parks.Cancel')],
  ['park_complete', key('Toolhead.Parks.Complete')],
  ['pre_unload_position', key('Toolhead.Parks.PreUnload')],
  ['post_form_tip_position', key('Toolhead.Parks.PostTip')],
  ['pre_load_position', key('Toolhead.Parks.PreLoad')],
]
const text1 = (value: number) => (Math.round(value * 10) / 10 || 0).toFixed(1)
const pair = (value: unknown): number[] | null =>
  Array.isArray(value) && finite(value[0]) && finite(value[1]) ? value : null

// Where the macros send the toolhead, in gcode coordinates: [{id, label, kind, x, y}] with kind 'park', 'pin',
// 'purge' or 'saved'; {kind: 'line', axis, value} for a park that moves one axis only; and {kind: 'span', x, x2, y}
// for the brush. `param` is the runtime parameter that sets it, where one does. `macros` is {macro name: its variables}; `limits` is {min, max} of the toolhead's travel
export function keyPositions(macros: Macros = {}, limits?: Partial<Limits> | null) {
  // Parks along one line share its name; those at one point are each named, since each is set by its own variable
  const markers: Marker[] = [],
    add = (marker: Marker) => {
      const same =
        marker.kind === 'line' &&
        markers.find((m) => m.kind === 'line' && m.axis === marker.axis && m.value === marker.value)
      if (same) same.label += ' / ' + marker.label
      else markers.push(marker)
    }
  const sequence = macros._MMU_SEQUENCE_VARS || {}
  for (const [name, message] of PARKS) {
    const at = pair(sequence[name])
    if (!at) continue
    const label = t(message)
    const [x, y] = at,
      moves = [x !== NO_MOVE, y !== NO_MOVE]
    // -999 leaves an axis where it is
    const param = `macro:_MMU_SEQUENCE_VARS:${name}`
    if (moves[0] && moves[1]) add({ id: name, label, kind: 'park', x, y, param })
    else if (moves[0] || moves[1])
      add({ id: name, label, kind: 'line', axis: moves[0] ? 'x' : 'y', value: moves[0] ? x : y, param })
  }
  const cut = macros._MMU_CUT_TIP_VARS || {},
    pin = pair(cut.pin_loc_xy),
    compressed = pair(cut.pin_loc_compressed_xy)
  if (pin) {
    add({
      id: 'pin',
      label: t('Toolhead.Markers.CutterPin'),
      kind: 'pin',
      x: pin[0],
      y: pin[1],
      param: 'macro:_MMU_CUT_TIP_VARS:pin_loc_xy',
    })
    // The cut starts this far from the pin along the cutting axis
    const away = cut.pin_park_dist,
      start = finite(away)
        ? { x: pin[0] + (cut.cutting_axis === 'y' ? 0 : away), y: pin[1] + (cut.cutting_axis === 'y' ? away : 0) }
        : null
    if (start)
      add({
        id: 'pin_park',
        label: t('Toolhead.Markers.CutStart'),
        kind: 'park',
        param: 'macro:_MMU_CUT_TIP_VARS:pin_park_dist',
        ...start,
      })
    // The toolhead comes in and backs out this far along X from where the cut starts, within the travel
    const margin = pair(cut.safe_margin_xy)
    if (start && margin)
      add({
        id: 'pin_approach',
        label: t('Toolhead.Markers.CutApproach'),
        kind: 'park',
        param: 'macro:_MMU_CUT_TIP_VARS:safe_margin_xy',
        x: Math.max(limits?.min?.[0] ?? -Infinity, Math.min(limits?.max?.[0] ?? Infinity, start.x + margin[0])),
        y: start.y,
      })
  }
  if (compressed)
    add({
      id: 'pin_compressed',
      label: t('Toolhead.Markers.PinCompressed'),
      kind: 'pin',
      x: compressed[0],
      y: compressed[1],
      param: 'macro:_MMU_CUT_TIP_VARS:pin_loc_compressed_xy',
    })
  const blob = macros._BLOBIFIER_VARS || {},
    back = limits?.max?.[1]
  const { purge_x: purgeX, brush_start: brushStart, brush_clearance_x: brushClearance } = blob,
    { shaker_pos_x: shakerX, brush_width: brushWidth } = blob
  // Blobifier sits at the back of the travel, as its macros work it out
  if (finite(purgeX) && finite(back))
    add({
      id: 'blobifier',
      label: t('Toolhead.Markers.Blobifier'),
      kind: 'purge',
      x: purgeX,
      y: back - number(blob.y_offset),
      param: 'macro:_BLOBIFIER_VARS:purge_x',
    })
  // The nozzle waits beside the brush on its way to and from the tray, never left of X 30
  if (finite(brushStart) && finite(brushClearance) && finite(back))
    add({
      id: 'brush_approach',
      label: t('Toolhead.Markers.BrushApproach'),
      kind: 'park',
      x: Math.max(brushStart - brushClearance, 30),
      y: back - number(blob.y_offset),
      param: 'macro:_BLOBIFIER_VARS:brush_clearance_x',
    })
  if (blob.enable_shaker && finite(shakerX) && finite(back))
    add({
      id: 'shaker',
      label: t('Toolhead.Markers.Shaker'),
      kind: 'park',
      x: shakerX,
      y: back - number(blob.y_offset),
      param: 'macro:_BLOBIFIER_VARS:shaker_pos_x',
    })
  if (finite(brushStart) && finite(brushWidth) && finite(back))
    add({
      id: 'brush',
      label: t('Toolhead.Markers.Brush'),
      kind: 'span',
      x: brushStart,
      x2: brushStart + brushWidth,
      y: back - number(blob.brush_y_offset),
      param: 'macro:_BLOBIFIER_VARS:brush_start',
    })
  const park = macros._MMU_PARK || {},
    saved = pair(park.saved_xyz),
    next = pair(park.next_xy)
  if (park.saved_pos && saved)
    add({
      id: 'saved',
      label: finite(saved[2]) ? t('Toolhead.Markers.SavedAt', { z: text1(saved[2]) }) : t('Toolhead.Markers.Saved'),
      kind: 'saved',
      x: saved[0],
      y: saved[1],
    })
  if (park.next_pos && next)
    add({ id: 'next', label: t('Toolhead.Markers.Next'), kind: 'saved', x: next[0], y: next[1] })
  return markers
}

// Heights worth a line in the strip: the plane parking moves in, the lowest it may be, the height the print is left
// at while parked, and where Blobifier works.
// `param` is the runtime parameter that sets one, where one does; marks at the same height share a line
export function heightMarks(macros: Macros = {}) {
  const marks: HeightMark[] = [],
    add = (label: string, z: number, param?: string) => {
      const same = marks.find((mark) => mark.z === z)
      if (same) same.label += ' / ' + label
      else marks.push({ label, z, ...(param ? { param } : {}) })
    }
  const plane = macros._MMU_PARK?.toolchange_z,
    floor = macros._MMU_SEQUENCE_VARS?.min_toolchange_z,
    blob = macros._BLOBIFIER_VARS || {}
  if (finite(plane) && plane >= 0) add(t('Toolhead.Heights.Park'), plane)
  if (finite(floor)) add(t('Toolhead.Heights.Min'), floor, 'macro:_MMU_SEQUENCE_VARS:min_toolchange_z')
  const saved = macros._MMU_PARK?.saved_pos ? pair(macros._MMU_PARK.saved_xyz) : null
  if (saved && finite(saved[2])) add(t('Toolhead.Heights.Saved'), saved[2])
  const { tray_top: tray, purge_start: purge, brush_top: brush, shaker_arm_z: shaker } = blob
  if (finite(tray)) add(t('Toolhead.Heights.Tray'), tray, 'macro:_BLOBIFIER_VARS:tray_top')
  if (finite(tray) && finite(purge)) add(t('Toolhead.Heights.Purge'), tray + purge, 'macro:_BLOBIFIER_VARS:purge_start')
  if (finite(brush)) add(t('Toolhead.Heights.Brush'), brush, 'macro:_BLOBIFIER_VARS:brush_top')
  if (blob.enable_shaker && finite(shaker))
    add(t('Toolhead.Heights.Shaker'), shaker, 'macro:_BLOBIFIER_VARS:shaker_arm_z')
  return marks
}

// What a step of the recording shows: the moves of its command so far, and the toolhead `fraction` of the way
// through the last of them where the step is that move. `moves` is every move of the session
export function pathShown(event: { path?: number[]; move?: unknown } | null | undefined, moves: Move[], fraction = 1) {
  const path = event?.path ? moves.slice(event.path[0], event.path[1]) : [],
    last = path.at(-1)
  if (!last) return { path, head: null }
  // The step that is this move takes the toolhead along it; any other finds it at the end
  const part =
    event?.move === undefined
      ? 1
      : travelFraction(
          fraction,
          Math.hypot(...last.to.map((to, i) => to - last.from[i])),
          last.speed,
          last.acceleration,
        )
  return { path, head: last.from.map((from, i) => from + (last.to[i] - from) * part + (last.origin?.[i] || 0)) }
}

// How far along a move the toolhead is, `fraction` of the way through its time: it speeds up from rest at
// `acceleration` to `speed` and slows to rest again, or never reaches that speed on a short move
export function travelFraction(fraction: number, distance: number, speed = 0, acceleration = 0) {
  const f = Math.max(0, Math.min(1, fraction))
  if (!(distance > 0) || !(speed > 0) || !(acceleration > 0)) return f
  const peak = Math.min(speed, Math.sqrt(distance * acceleration)),
    ramp = peak / acceleration
  const total = 2 * ramp + (distance - peak * ramp) / peak,
    t = f * total
  const gone =
    t < ramp
      ? (acceleration * t * t) / 2
      : t > total - ramp
        ? distance - (acceleration * (total - t) ** 2) / 2
        : (peak * ramp) / 2 + peak * (t - ramp)
  return gone / distance
}

// What the status subscription says of the toolhead: its travel, where it is, the offset of gcode coordinates,
// the macros' variables, and whether Happy Hare is in the middle of an operation. Null until the travel is known
type LiveObjects = Record<string, unknown> & {
  toolhead?: { axis_minimum?: number[]; axis_maximum?: number[]; position?: number[] }
  gcode_move?: { position?: number[]; gcode_position?: number[] }
  motion_report?: { live_position?: number[] }
  mmu?: { operation?: string; action?: string }
}
export function liveToolhead(objects: LiveObjects = {}) {
  const { toolhead, gcode_move: move, motion_report: report, mmu } = objects
  if (!toolhead?.axis_minimum || !toolhead?.axis_maximum) return null
  // Where the toolhead is now, or failing that where its last queued move ends
  const at = report?.live_position || toolhead.position
  const machine = move?.position,
    gcode = move?.gcode_position
  const origin = machine && gcode ? [0, 1, 2].map((i) => machine[i] - gcode[i]) : [0, 0, 0]
  const macros = Object.fromEntries(
    Object.entries(objects)
      .filter(([name]) => name.startsWith('gcode_macro '))
      .map(([name, variables]) => [name.slice(12).toUpperCase(), variables as Variables]),
  )
  return {
    limits: { min: toolhead.axis_minimum.slice(0, 3), max: toolhead.axis_maximum.slice(0, 3) },
    head: at ? at.slice(0, 3) : null,
    origin,
    macros,
    operation: mmu?.operation || '',
    active: Boolean(mmu?.operation) || Boolean(mmu?.action && mmu.action !== 'Idle'),
  }
}

// The trail of sampled positions: kept while an operation is under way and after it, begun again by the next
const LIVE_TRAIL = 2000
export function trailStep(trail: Trail, head: number[] | null | undefined, active: boolean): Trail {
  if (!head) return trail
  if (!active) return { ...trail, active: false, last: head }
  const path = trail.active ? trail.path : [],
    from = trail.last || head
  const moved = from.some((value, i) => Math.abs(value - head[i]) > 0.01)
  return { active: true, last: head, path: moved ? [...path, { from, to: head }].slice(-LIVE_TRAIL) : path }
}
export const NO_TRAIL: Trail = { active: false, last: null, path: [] }

// How many times the usual size the names are drawn on a chart `width` pixels wide, so that they stay the size they
// are at the chart's full width; narrower than a half-width panel's chart they shrink with it
// A chart in a box too short for its width is drawn as wide as that height allows
const FULL_WIDTH = 692,
  HALF_WIDTH = 460
const plateHeight = (limits: Limits) =>
  Math.round(
    PLATE * Math.min(1.5, Math.max(0.5, (limits.max[1] - limits.min[1] || 1) / (limits.max[0] - limits.min[0] || 1))),
  )
// The room kept right of the height strip, at the usual text size: for the strip's scale and the longest name beside
// it. The park height comes and goes with each park, so its room is kept whether it is there or not
const heightName = (name: string, mm: string) => t('Toolhead.HeightName', { name, mm })
export function nameRoom(zMarks: HeightMark[] = []) {
  const longest = Math.max(
    heightName(t('Toolhead.Heights.Park'), '000.0').length,
    ...zMarks.map((mark) => heightName(mark.label, text1(mark.z)).length),
  )
  return Math.min(RIGHT, Math.max(3 + 5 * LETTER, longest ? 6 + longest * LETTER : 0) + 2)
}
// `room` is that kept right of the strip
export function textScale(width: number, height: number, limits?: Limits | null, room = RIGHT) {
  if (!(width > 0)) return 1
  if (height > 0 && limits)
    width = Math.min(width, (height * (LEFT + PLATE + GAP + STRIP + room)) / (TOP + plateHeight(limits) + BOTTOM))
  const fixed = LEFT + PLATE + GAP + STRIP,
    wide = Math.max(HALF_WIDTH, Math.min(FULL_WIDTH, width)),
    full = FULL_WIDTH / (fixed + RIGHT)
  return (full * fixed) / (wide - full * room)
}

export const positionText = (at?: number[] | null) =>
  at ? t('Toolhead.Position', { x: text1(at[0]), y: text1(at[1]), z: text1(at[2]) }) : ''

// {viewBox, markup}: the chart's contents for an <svg>. `limits` is {min: [x,y,z], max: [x,y,z]} in the toolhead's
// own coordinates, which the plate is drawn in; `origin` is added to gcode coordinates to reach them. `path` is the
// moves made, [{from, to, origin}], the last being the one in progress; `head` is where the toolhead is, in the
// toolhead's coordinates. `flipX` and `flipY` put 0,0 at another corner than the front left. `text` is how many times
// the usual size the names are drawn, which they are given room for
// What the park macro holds while the toolhead is away from the print: what it parked for and how far the filament
// is drawn back. `operation` is Happy Hare's, where it is known. Empty when not parked
export function parkStatus(macros: Macros = {}, operation = '', retracted = 0) {
  if (!macros._MMU_PARK?.saved_pos) return ''
  return [
    operation ? t('Toolhead.ParkedFor', { operation }) : t('Toolhead.Parked'),
    retracted > 0 ? t('Toolhead.Retracted', { mm: Number(retracted.toFixed(1)) }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function toolheadMapChart({
  limits,
  origin = [0, 0, 0],
  markers = [],
  path = [],
  head = null,
  zMarks = [],
  flipX = false,
  flipY = false,
  text = 1,
}: {
  limits: Limits
  origin?: number[]
  markers?: Marker[]
  path?: Move[]
  head?: number[] | null
  zMarks?: HeightMark[]
  flipX?: boolean
  flipY?: boolean
  text?: number
}) {
  const letter = LETTER * text,
    pitch = ROW * text,
    above = 4.3 * text,
    below = 2 * text,
    baseline = 1.7 * text
  const [minX, minY] = limits.min,
    [maxX, maxY] = limits.max,
    spanX = maxX - minX || 1,
    spanY = maxY - minY || 1
  const height = plateHeight(limits)
  const px = (x: number) => {
    const f = (x - minX) / spanX
    return Number((LEFT + PLATE * (flipX ? 1 - f : f)).toFixed(1))
  }
  const py = (y: number) => {
    const f = (y - minY) / spanY
    return Number((TOP + height * (flipY ? f : 1 - f)).toFixed(1))
  }
  const shifted = (point: number[], by?: number[]) => point.map((value, i) => value + (by?.[i] || 0))
  const moves = path.map((move) => ({ from: shifted(move.from, move.origin), to: shifted(move.to, move.origin) }))
  const out = [`<rect data-part="thm-plate" x="${LEFT}" y="${TOP}" width="${PLATE}" height="${height}" rx="2"/>`]
  // Where 0,0 is, and which way each axis runs
  if (minX <= 0 && maxX >= 0 && minY <= 0 && maxY >= 0) {
    const x = px(0),
      y = py(0),
      dx = flipX ? -14 : 14,
      dy = flipY ? 14 : -14
    out.push(
      `<g data-part="thm-origin"><path d="M ${x + dx} ${y} L ${x} ${y} L ${x} ${y + dy}"/>`,
      `<text x="${x + dx + (flipX ? -2 : 2)}" y="${Number((y + 2.5 * text).toFixed(1))}" text-anchor="${flipX ? 'end' : 'start'}">X</text>`,
      `<text x="${x}" y="${Number((y + dy + (flipY ? 7 * text : -2)).toFixed(1))}" text-anchor="middle">Y</text></g>`,
    )
  }
  const middle = LEFT + PLATE / 2
  // Names are kept clear of each other and of the other markers. Those of markers too close for a name beside each
  // are stacked in one column next to the group, each joined to its marker by a line
  const width = (label: string) => label.length * letter,
    hits = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const glyph = (marker: Placed): Box => {
    const x = px(marker.x + origin[0]),
      y = py(marker.y + origin[1]),
      x2 = marker.kind === 'span' ? px(marker.x2 + origin[0]) : x
    return [Math.min(x, x2) - 4, y - 4, Math.max(x, x2) + 4, y + 4]
  }
  const glyphs = new Map(
    markers.filter((marker): marker is Placed => marker.kind !== 'line').map((marker) => [marker, glyph(marker)]),
  )
  const boxOf = (marker: Placed) => glyphs.get(marker) ?? glyph(marker)
  const taken = markers
    .filter((marker): marker is LineMarker => marker.kind === 'line')
    .map((marker): Box => {
      const at = marker.axis === 'x' ? px(marker.value + origin[0]) : py(marker.value + origin[1])
      return marker.axis === 'x'
        ? [at + 2, TOP + 2, at + 2 + width(marker.label), TOP + 2 + 8 * text]
        : [LEFT + 3, at - 2 - 6 * text, LEFT + 3 + width(marker.label), at]
    })
  // Where the toolhead is, in words under the plate, level with the strip's caption
  const readout = head ? positionText(head) : '',
    readoutY = Number((TOP + height + 10 * text).toFixed(1))
  if (readout)
    taken.push([middle - width(readout) / 2, readoutY - above, middle + width(readout) / 2, readoutY + below])
  const level = (marker: Placed) => (boxOf(marker)[1] + boxOf(marker)[3]) / 2
  // A marker with its name beside it, on the side with more room
  const beside = (marker: Placed): Box => {
    const own = boxOf(marker),
      wide = width(marker.label)
    return (own[0] + own[2]) / 2 > middle
      ? [own[0] - NAME_GAP - wide, own[1], own[2], own[3]]
      : [own[0], own[1], own[2] + NAME_GAP + wide, own[3]]
  }
  const groups: Placed[][] = []
  for (const marker of glyphs.keys()) {
    const joined = groups.filter((group) => group.some((other) => hits(beside(marker), beside(other))))
    for (const group of joined) groups.splice(groups.indexOf(group), 1)
    groups.push([...joined.flat(), marker])
  }
  const names = new Map<Placed, { row: number; side: boolean; x: number; beside: boolean }>()
  for (const group of groups) {
    const boxes = group.map(boxOf),
      wide = Math.max(...group.map((marker) => width(marker.label)))
    const reach = [
      Math.min(...boxes.map((box) => box[0])),
      Math.min(...boxes.map((box) => box[1])),
      Math.max(...boxes.map((box) => box[2])),
      Math.max(...boxes.map((box) => box[3])),
    ]
    const left = (reach[0] + reach[2]) / 2 > middle,
      down = (reach[1] + reach[3]) / 2 < TOP + height / 2 ? 1 : -1
    let chosen: { order: Placed[]; rows: number[]; side: boolean; x: number; gap: number } | null = null
    search: for (const shift of [0, 1, 2, 3, 4])
      for (const side of [left, !left])
        for (const way of [down, -down]) {
          // The column runs away from the marker nearest it, so no line crosses another
          const order = [...group].sort(
            (a, b) =>
              way * (Math.round(level(a)) - Math.round(level(b))) ||
              (side ? boxOf(a)[0] - boxOf(b)[0] : boxOf(b)[2] - boxOf(a)[2]),
          )
          const rows = order.map((marker, i) => level(order[0]) + way * (shift + i) * pitch)
          // Far enough out that the line to a name on another row leaves its marker at 45 degrees and ends level
          const edge = (marker: Placed) => (side ? boxOf(marker)[0] === reach[0] : boxOf(marker)[2] === reach[2])
          const gap = Math.max(
            NAME_GAP,
            ...order.map((marker, i) => (edge(marker) ? Math.abs(rows[i] - level(marker)) : 0)),
          )
          const x = side ? reach[0] - gap : reach[2] + gap
          const box: Box = [
            side ? x - wide : x,
            Math.min(...rows) - above,
            side ? x : x + wide,
            Math.max(...rows) + below,
          ]
          chosen ||= { order, rows, side, x, gap }
          if (box[0] < 1 || box[2] > LEFT + PLATE + GAP - 2 || box[1] < 0 || box[3] > TOP + height + BOTTOM * text)
            continue
          // Not across the plate's outline: a column beside markers on an edge starts a row in from it
          if (
            [TOP, TOP + height].some((edge) => box[1] < edge && edge < box[3]) ||
            [LEFT, LEFT + PLATE].some((edge) => box[0] < edge && edge < box[2])
          )
            continue
          if (
            taken.some((other) => hits(box, other)) ||
            [...glyphs].some(([other, at]) => !group.includes(other) && hits(box, at))
          )
            continue
          chosen = { order, rows, side, x, gap }
          break search
        }
    if (!chosen) continue
    const { order, rows, side, x, gap } = chosen
    order.forEach((marker, i) => {
      const row = Number(rows[i].toFixed(1)),
        own = boxOf(marker)
      names.set(marker, {
        row,
        side,
        x,
        beside: gap === NAME_GAP && row === level(marker) && (side ? own[0] === reach[0] : own[2] === reach[2]),
      })
      taken.push(
        side
          ? [x - width(marker.label), row - above, x, row + below]
          : [x, row - above, x + width(marker.label), row + below],
      )
    })
  }
  for (const marker of markers) {
    const title = `<title>${escape(
      marker.kind === 'line'
        ? t('Toolhead.LineTitle', {
            name: marker.label,
            axis: marker.axis.toUpperCase(),
            value: text1(marker.value),
          })
        : t('Toolhead.PointTitle', { name: marker.label, x: text1(marker.x), y: text1(marker.y) }),
    )}</title>`
    // One set from a macro variable opens that variable in the runtime parameters
    const link = marker.param
      ? ` class="scene-link" role="button" tabindex="0" data-parameter="${escape(marker.param)}" aria-label="${escape(t('Toolhead.Edit', { name: marker.label }))}"`
      : ''
    const open = `<g data-part="thm-marker" data-kind="${marker.kind}" data-id="${escape(marker.id)}"${link}>${title}`
    if (marker.kind === 'line') {
      const at = marker.axis === 'x' ? px(marker.value + origin[0]) : py(marker.value + origin[1])
      out.push(
        open,
        marker.axis === 'x'
          ? `<path d="M ${at} ${TOP} L ${at} ${TOP + height}"/>`
          : `<path d="M ${LEFT} ${at} L ${LEFT + PLATE} ${at}"/>`,
        marker.axis === 'x'
          ? `<text x="${at + 2}" y="${Number((TOP + 8 * text).toFixed(1))}">${escape(marker.label)}</text>`
          : `<text x="${LEFT + 3}" y="${at - 2}">${escape(marker.label)}</text>`,
        '</g>',
      )
      continue
    }
    const x = px(marker.x + origin[0]),
      y = py(marker.y + origin[1])
    const shape =
      marker.kind === 'span'
        ? `<path d="M ${x} ${y} L ${px(marker.x2 + origin[0])} ${y}"/>`
        : marker.kind === 'pin'
          ? `<path d="M ${x} ${y - 3.5} L ${x + 3.5} ${y} L ${x} ${y + 3.5} L ${x - 3.5} ${y} Z"/>`
          : marker.kind === 'saved'
            ? `<rect x="${x - 3}" y="${y - 3}" width="6" height="6"/>`
            : `<circle cx="${x}" cy="${y}" r="3"/>`
    const name = names.get(marker)
    if (!name) continue
    const { row, side, x: textX, beside: adjacent } = name,
      own = boxOf(marker),
      from = side ? own[0] + 4 : own[2] - 4,
      to = textX + (side ? 1 : -1)
    // The line leaves the marker on a diagonal toward the column, then runs level to the name
    const out1 = side ? -1 : 1,
      up = Math.sign(row - y),
      startX = from + out1 * 2.5,
      startY = y + up * 2.5
    const bend = Number(
      (startX + out1 * Math.min(Math.abs(row - startY), Math.max(0, out1 * (to - startX)))).toFixed(1),
    )
    const pointer = adjacent
      ? ''
      : `<path data-part="thm-pointer" d="${row === y ? `M ${side ? own[0] : own[2]} ${y}` : `M ${startX} ${startY} L ${bend} ${row}`} L ${to} ${row}"/>`
    out.push(
      open,
      shape,
      pointer,
      `<text x="${textX}" y="${Number((row + baseline).toFixed(1))}" text-anchor="${side ? 'end' : 'start'}">${escape(marker.label)}</text>`,
      '</g>',
    )
  }
  const last = moves.length - 1
  const earlier = moves
    .slice(0, last)
    .map(({ from, to }) => `M ${px(from[0])} ${py(from[1])} L ${px(to[0])} ${py(to[1])}`)
    .join(' ')
  if (moves.length)
    out.push(
      `<rect data-part="thm-start" x="${px(moves[0].from[0]) - 2}" y="${py(moves[0].from[1]) - 2}" width="4" height="4" fill="${REGULAR}"/>`,
    )
  if (earlier) out.push(`<path data-part="thm-path" d="${earlier}" stroke="${REGULAR}"/>`)
  // The move in progress is drawn only as far as the toolhead has got
  if (last >= 0) {
    const { from, to } = moves[last],
      end = head || to
    out.push(
      `<path data-part="thm-move" d="M ${px(from[0])} ${py(from[1])} L ${px(end[0])} ${py(end[1])}" stroke="${CURRENT}"/>`,
    )
  }
  if (head) {
    const x = px(head[0]),
      y = py(head[1])
    out.push(
      `<g data-part="thm-head" stroke="${CURRENT}"><title>${escape(t('Toolhead.HeadTitle', { position: positionText(head) }))}</title><circle cx="${x}" cy="${y}" r="4.5"/>`,
      `<path d="M ${x - 8} ${y} L ${x + 8} ${y} M ${x} ${y - 8} L ${x} ${y + 8}"/></g>`,
    )
  }
  // Height along the path: scaled to what is reached, not to the whole axis, so a hop of a millimeter shows
  const stripX = LEFT + PLATE + GAP,
    heights = [
      ...moves.flatMap((move) => [move.from[2], move.to[2]]),
      ...(head ? [head[2]] : []),
      ...zMarks.map((mark) => mark.z + origin[2]),
    ]
  const top = Math.max(LOWEST_STRIP, ...heights.filter(finite)) * 1.15
  const pz = (z: number) => Number((TOP + height * (1 - Math.max(0, Math.min(top, z)) / top)).toFixed(1))
  out.push(
    `<rect data-part="thm-strip" x="${stripX}" y="${TOP}" width="${STRIP}" height="${height}" rx="2"/>`,
    `<text data-part="thm-scale" x="${stripX + STRIP + 3}" y="${Number((TOP + baseline).toFixed(1))}">${text1(top)}</text>`,
    `<text data-part="thm-scale" x="${stripX + STRIP + 3}" y="${Number((TOP + height + baseline).toFixed(1))}">0</text>`,
    `<text data-part="thm-caption" x="${stripX + STRIP / 2}" y="${readoutY}" text-anchor="middle">Z</text>`,
  )
  if (readout)
    out.push(
      `<text data-part="thm-position" x="${middle}" y="${readoutY}" text-anchor="middle">${escape(readout)}</text>`,
    )
  // Names of heights that are close are spread down the strip's side, each joined to its line
  const named = zMarks.map((mark) => ({ mark, y: pz(mark.z + origin[2]), row: 0 })).sort((a, b) => a.y - b.y)
  const lowest = TOP + height - pitch
  named.forEach((entry, i) => {
    entry.row = Math.max(entry.y, i ? named[i - 1].row + pitch : TOP + pitch * 2)
  })
  for (let i = named.length - 1; i >= 0; i--)
    named[i].row = Math.min(named[i].row, i === named.length - 1 ? lowest : named[i + 1].row - pitch)
  for (const { mark, y, row } of named) {
    const link = mark.param
      ? ` class="scene-link" role="button" tabindex="0" data-parameter="${escape(mark.param)}" aria-label="${escape(t('Toolhead.Edit', { name: mark.label }))}"`
      : ''
    const edge = stripX + STRIP,
      at = Number(row.toFixed(1))
    out.push(
      `<g data-part="thm-zmark"${link}><title>${escape(t('Toolhead.HeightTitle', { name: mark.label, z: text1(mark.z) }))}</title><path d="M ${stripX} ${y} L ${edge} ${y}"/>`,
      // Every name starts at the same place, joined to its line: on a diagonal where it was moved, then level
      `<path data-part="thm-pointer" d="M ${edge} ${y}${at === y ? '' : ` L ${Number((edge + Math.min(Math.abs(at - y), 3)).toFixed(1))} ${at}`} L ${edge + 5} ${at}"/>`,
      `<text x="${edge + 6}" y="${Number((at + baseline).toFixed(1))}">${escape(heightName(mark.label, text1(mark.z)))}</text></g>`,
    )
  }
  if (moves.length) {
    const step = STRIP / moves.length,
      sx = (i: number) => Number((stripX + step * i).toFixed(1))
    // As on the plate: earlier moves dimmed, the move in progress in the toolhead's color
    const earlier = moves
      .slice(0, last)
      .map(({ from, to }, i) => `${i ? 'L' : 'M'} ${sx(i)} ${pz(from[2])} L ${sx(i + 1)} ${pz(to[2])}`)
      .join(' ')
    if (earlier) out.push(`<path data-part="thm-rise" d="${earlier}" stroke="${REGULAR}"/>`)
    out.push(
      `<path data-part="thm-profile" d="M ${sx(last)} ${pz(moves[last].from[2])} L ${sx(last + 1)} ${pz(head ? head[2] : moves[last].to[2])}" stroke="${CURRENT}"/>`,
    )
  }
  if (head) {
    const y = pz(head[2])
    out.push(
      `<path data-part="thm-height" d="M ${stripX - 3} ${y} L ${stripX + STRIP + 2} ${y}" stroke="${CURRENT}"/>`,
      `<circle data-part="thm-level" cx="${moves.length ? stripX + STRIP : stripX + STRIP / 2}" cy="${y}" r="2.4" fill="${CURRENT}" stroke="none"/>`,
    )
  }
  return {
    viewBox: `0 ${-DROP} ${Number((LEFT + PLATE + GAP + STRIP + nameRoom(zMarks) * text).toFixed(1))} ${Number((TOP + height + BOTTOM * text).toFixed(1))}`,
    markup: out.join(''),
  }
}
