/*
 * Happy Hare Console
 * Scene geometry
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The scene's fixed geometry: the Bowden's path, the selector's lanes, the rack of spools and the
 *       toolhead's drawing range
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { clamp01, finite, short as sensorName } from './util.ts'
import { measurePath } from './path-measure.ts'
import { isBypass } from './bypass.ts'
import type { PathLayout, UnitLayout } from './types.ts'

// What each of these reads of a scene state
interface SelectorState {
  selector_type?: string | null
  unit_gates?: number[]
  tips: unknown[]
  gate: number
}
interface GateChangeState {
  gate: number
  gate_slide?: number
  gate_from?: number
  gate_to?: number
  gate_focus?: number
}
interface ToolheadState {
  layout: Partial<PathLayout>
  sensors?: Record<string, { position: number | null }>
  active_sensors?: string[]
}

export const SCENE_WIDTH = 850,
  BOWDEN_EXIT_X = 270,
  EXTRUDER_X = 680
// The buffer sits on the Bowden's horizontal run; everything left of its centre belongs to the MMU side.
export const BUFFER_CENTER_X = BOWDEN_EXIT_X + 200
const VIRTUAL_COLUMNS = 6
// From the exit up and over to the top of the extruder: a vertical run, then a rounded horizontal run at y=75.
const BOWDEN_STRAIGHT_TOP = 150
// A scanner in the Bowden sits just before its top bend, whatever the selector
export const TD1_TOP = BOWDEN_STRAIGHT_TOP + 12
const bowdenToExtruder = (endY: number) =>
  `L${BOWDEN_EXIT_X} ${BOWDEN_STRAIGHT_TOP} Q${BOWDEN_EXIT_X} 75 ${BOWDEN_EXIT_X + 95} 75 L${EXTRUDER_X - 95} 75 Q${EXTRUDER_X} 75 ${EXTRUDER_X} 170 L${EXTRUDER_X} ${endY}`

// How the Bowden descends into the MMU: from the hub at the exit, over a diagonal, to the lane of a gate,
// then on to the extruder. `pathFrom` starts at height `start` and ends at `endY` in the extruder.
// The straight run below the shoulder holds a gate's exit sensor, its park, the gears and the entry sensor
function bowdenDescent(verticalOffset: number, shoulderRise = 0) {
  const bottom = 570 + verticalOffset,
    shoulder = 346 - shoulderRise + verticalOffset,
    hub = 156 + verticalOffset
  const distanceAtY = (laneX: number) => {
    const diagonal = Math.hypot(laneX - BOWDEN_EXIT_X, shoulder - hub)
    return (y: number) =>
      y >= shoulder
        ? bottom - y
        : y <= hub
          ? bottom - shoulder + diagonal + hub - y
          : bottom - shoulder + (diagonal * (shoulder - y)) / (shoulder - hub)
  }
  const bend = 20,
    sweep = 46
  const branchPath = (x: number, start = bottom) => {
    // Each bend starts `bend` along the vertical, just above an exit sensor, and sweeps `sweep` along the
    // diagonal, which softens the radius.
    const diagonalLength = Math.hypot(BOWDEN_EXIT_X - x, hub - shoulder)
    const dx = ((BOWDEN_EXIT_X - x) * sweep) / diagonalLength,
      dy = ((hub - shoulder) * sweep) / diagonalLength
    return `M${x} ${start} V${shoulder + bend} Q${x} ${shoulder} ${x + dx} ${shoulder + dy} L${BOWDEN_EXIT_X - dx} ${hub - dy} Q${BOWDEN_EXIT_X} ${hub} ${BOWDEN_EXIT_X} ${hub - bend}`
  }
  const lane = (x: number) => ({
    distanceAtY: distanceAtY(x),
    pathFrom: (start = bottom, endY = 449) => `${branchPath(x, start)} ${bowdenToExtruder(endY)}`,
  })
  // `joined` is where every gate's path has finished bending into the one Bowden
  const joined = hub - bend
  // Where devices sit on a merged selector's path, as heights: A the top of a gate's vertical section before its
  // bend, B past that bend on every gate's diagonal, C where the gates have merged, T just before the Bowden's top
  // bend, D halfway from C to T. `near0` and `near1` are a pair drawn close together around C, the first met and then the second
  const refs = {
    A: shoulder + bend,
    B: shoulder - sweep + 6,
    C: joined,
    D: (joined + TD1_TOP) / 2,
    T: TD1_TOP,
    near0: joined + 7,
    near1: joined - 12,
  }
  return { bottom, shoulder, hub, joined, refs, branchPath, lane }
}

// A selector with one gate position (not virtual) uses the path of the right-most gate of a four gate virtual selector,
// which sits further from the exit than the rest and so brings the unit closer to the middle of the drawing.
export const bowdenLaneOffset = (spacing: number) => 1.5 * spacing
export function bowdenLane(spacing = 54, verticalOffset = 0) {
  const x = BOWDEN_EXIT_X + bowdenLaneOffset(spacing)
  return { x, ...bowdenDescent(verticalOffset).lane(x) }
}

// Which side of a virtual selector's gates the 'synced' indicator sits: left while the gears are in the first half
// of the gates, right in the second half and at the centre.
export const syncIndicatorSide = <T>({ branches, active }: { branches: T[]; active: T }) =>
  branches.indexOf(active) < (branches.length - 1) / 2 ? -1 : 1

// Only a linear selector carries one gear along its gates, drawn as a rack sliding under the Bowden. Every other
// kind (virtual, rotary, servo, indexed, macro) has its gates merge into the Bowden. One not reported is taken as linear.
export const mergedSelector = (type?: string | null) => !!type && !type.startsWith('Linear')
// A merged selector's gates bend toward the Bowden this much higher than a linear selector's lane does
const MERGED_SHOULDER_RISE = 16
export function virtualSelectorLayout(state: SelectorState, spacing = 54, verticalOffset = 0) {
  if (!mergedSelector(state.selector_type)) return null
  const gates = state.unit_gates || state.tips.map((_, index) => index)
  const columns = Math.min(VIRTUAL_COLUMNS, gates.length),
    selected = Math.max(0, gates.indexOf(state.gate))
  const firstGate = Math.floor(selected / VIRTUAL_COLUMNS) * VIRTUAL_COLUMNS,
    rowGates = gates.slice(firstGate, firstGate + VIRTUAL_COLUMNS)
  const branches = rowGates.map((gate, column) => ({ gate, x: BOWDEN_EXIT_X + (column - (columns - 1) / 2) * spacing }))
  const active = branches.find((branch) => branch.gate === state.gate) || branches[0]
  if (!active) return null
  const { bottom, shoulder, hub, joined, refs, branchPath, lane } = bowdenDescent(verticalOffset, MERGED_SHOULDER_RISE)
  return {
    branches,
    active,
    bottom,
    shoulder,
    hub,
    joined,
    refs,
    branchPath,
    parkDistance: bottom - shoulder - 12,
    ...lane(active.x),
  }
}

// Every unit side by side as one scrollable rack. The rack slides so the focused gate (or, for a virtual
// selector, its unit) stays under the Bowden exit. Gates wrap into rows within their unit.
// `manual` is an extra shift from the edge arrows; the clamped value is returned.
interface RackSlide {
  from: number
  to: number
  t: number
  start?: number | null
  hidden?: boolean
  progress?: number
}
interface RackUnit {
  name: string
  gates: number[]
  virtual: boolean
  columns: number
  first: number
  last: number
  rows: number
  left: number
  right: number
}
interface RackLane {
  index: number
  row: number
  x: number
  unit: string
  virtual: boolean
}
export function rackGrid(
  layouts: Pick<UnitLayout, 'name' | 'gates' | 'selector_type'>[],
  {
    focus,
    slide = null,
    spacing,
    angle,
    manual = 0,
    bleed = 0,
    extend = 0,
    fullOpacity = 1,
    availableWidth = SCENE_WIDTH,
    gap = 18,
  }: {
    focus: number
    slide?: RackSlide | null
    spacing: number
    angle: number
    manual?: number
    bleed?: number
    // How far past each end of `availableWidth` the rack has room, where the scene is wider than usual
    extend?: number
    fullOpacity?: number
    availableWidth?: number
    gap?: number
  },
) {
  const padding = 17 * 3.3 * Math.cos(angle) + ((34 / 3) * 3.3 * Math.sin(angle)) / 2 + 24,
    margin = 14
  const capacity = Math.max(1, Math.floor((availableWidth + 2 * extend - 2 * margin - 2 * padding) / spacing) + 1)
  const units: RackUnit[] = [],
    lanes: RackLane[] = [],
    anchors = new Map<number, number>(),
    laneExit = BOWDEN_EXIT_X + bowdenLaneOffset(spacing)
  let left = 0
  for (const layout of layouts) {
    const count = layout.gates.length
    if (!count) continue
    const virtual = mergedSelector(layout.selector_type)
    const columns = Math.min(virtual ? VIRTUAL_COLUMNS : capacity, count),
      width = (columns - 1) * spacing + 2 * padding
    units.push({
      name: layout.name,
      gates: layout.gates,
      virtual,
      columns,
      first: left + padding,
      last: left + padding + (columns - 1) * spacing,
      rows: Math.ceil(count / columns),
      left,
      right: left + width,
    })
    layout.gates.forEach((index, slot) => {
      const x = left + padding + (slot % columns) * spacing
      lanes.push({ index, row: Math.floor(slot / columns), x, unit: layout.name, virtual })
      anchors.set(index, virtual ? left + width / 2 : x - bowdenLaneOffset(spacing))
    })
    left += width + gap
  }
  const first = lanes[0]?.index,
    anchorOf = (gate: number) => anchors.get(gate) ?? anchors.get(first) ?? BOWDEN_EXIT_X
  // A slide moves the rack by distance, so its speed stays constant across the gap between units.
  const low = Math.floor(focus),
    high = Math.ceil(focus)
  const anchor = slide
    ? anchorOf(slide.from) + (anchorOf(slide.to) - anchorOf(slide.from)) * slide.t
    : anchorOf(low) + (anchorOf(high) - anchorOf(low)) * (focus - low)
  const rackRight = Math.max(0, left - gap)
  // A slide that starts with the rack scrolled by hand goes straight from there to the gate it is selecting.
  // `hidden` is one scrolled far enough to have hidden the Bowden already
  const start = slide && finite(slide.start) ? slide.start : null,
    direct = slide && start !== null ? slide : null,
    hidden = Boolean(direct?.hidden),
    travelled = direct ? clamp01(direct.progress ?? direct.t) : 0
  const base =
    direct && start !== null
      ? start + (BOWDEN_EXIT_X - anchorOf(direct.to) - start) * travelled * travelled * (3 - 2 * travelled)
      : BOWDEN_EXIT_X - anchor
  const applied = direct
    ? 0
    : Math.max(
        Math.min(0, availableWidth + extend - margin - (rackRight + base)),
        Math.min(Math.max(0, margin - extend - base), manual),
      )
  const shift = base + applied
  // Everything on the MMU side of the exit (Bowden, gears, sensors) stays attached to the unit holding the
  // selected gate. When the gate change crosses units it fades before the slide starts (`fullOpacity` is the
  // animation's own fade phase), stays hidden while the units pass, and fades in again once the new unit is in
  // place. Moving between gates of one unit never fades. Scrolled by hand, it fades as the exit leaves the unit, and
  // a slide that starts with it hidden keeps it so until the new unit is in place.
  const unitOf = (gate: number) => units.find((unit) => unit.gates.includes(gate)) ?? units[0]
  const attached = (unit: RackUnit | undefined, role: 'from' | 'to') => {
    if (!unit) return 1
    if (slide)
      return (role === 'from' && slide.t === 0 && !hidden) || (role === 'to' && slide.t === 1) ? fullOpacity : 0
    return unit.virtual
      ? clamp01(Math.min(BOWDEN_EXIT_X - (unit.left + shift), unit.right + shift - BOWDEN_EXIT_X) / padding)
      : clamp01(1 - Math.max(0, unit.first + shift - laneExit, laneExit - (unit.last + shift)) / spacing)
  }
  const from = slide ? slide.from : low,
    to = slide ? slide.to : high
  const reach =
    unitOf(from) === unitOf(to) && slide && !hidden
      ? 1
      : Math.max(attached(unitOf(from), 'from'), attached(unitOf(to), 'to'))
  return {
    rows: Math.max(1, ...units.map((unit) => unit.rows)),
    shift,
    manual: applied,
    reach,
    // Only units actually clipped by the panel edge (which bleeds out by `bleed`) call for an arrow.
    overflow: { left: shift < -bleed, right: rackRight + shift > availableWidth + bleed },
    units: units.map((unit) => ({ ...unit, left: unit.left + shift, right: unit.right + shift })),
    // The spool passing under the exit rises with it; a virtual unit's spools rise by gate number instead.
    lanes: lanes.map((lane) => ({
      ...lane,
      x: lane.x + shift,
      lift:
        10 *
        Math.max(0, 1 - (lane.virtual ? Math.abs(lane.index - focus) : Math.abs(lane.x + base - laneExit) / spacing)),
    })),
  }
}

// Once scrolled away, the MMU side stays detached (faded) until the selected spool is back under the Bowden, then
// fades back in over `spacing` of scroll. A selection slide has its own fade and never stays detached.
export function bowdenAttachment(detached: boolean, reach: number, offset: number, spacing: number, sliding = false) {
  if (sliding) return { detached: false, reach }
  const alignment = clamp01(1 - Math.abs(offset) / spacing)
  const held = (detached || reach < 1) && alignment < 1
  return { detached: held, reach: held ? Math.min(reach, alignment) : reach }
}

// Gates sharing one buffer keep it through a gate change. One the new gate lacks (another unit's, or none for the
// bypass, whichever unit holds its slot) fades out over the first half of the slide, and the new one in over the rest
export function bufferFade(state: GateChangeState & { unit_layouts?: UnitLayout[]; bypass_gate?: number }, reach = 1) {
  const bufferOf = (gate?: number) =>
    gate === undefined || isBypass(state, gate)
      ? null
      : (state.unit_layouts?.find((layout) => layout.gates.includes(gate))?.buffer ?? null)
  if (state.gate_slide === undefined || bufferOf(state.gate_from) === bufferOf(state.gate_to)) return 1
  return Math.min(reach, Math.abs(2 * state.gate_slide - 1))
}

// How bright the selected gate's path into the Bowden is. During a gate change it fades out over the first part
// of the slide and back in over the last, the same however far apart the gates are.
const BRANCH_FADE = 0.25
export function branchFade(state: GateChangeState) {
  if (state.gate_slide === undefined) return Math.max(0, 1 - Math.abs(state.gate - (state.gate_focus ?? state.gate)))
  const arriving = state.gate === state.gate_to
  return clamp01(1 - (arriving ? 1 - state.gate_slide : state.gate_slide) / BRANCH_FADE)
}

// Whether a gate's branch draws its own dim cone tip. The selected gate's is drawn bright over it, and fades with
// its path during a gate change: the dim one is then what is left showing
export const parkedTipShown = (branchGate: number, gate: number, fade: number) => branchGate !== gate || fade < 1

// How selected a gate looks while the selection moves. Only the gate being left and the gate being reached
// change; gates the selection passes over stay unselected.
export function gateSelectionLit(state: GateChangeState, gate: number) {
  const from = state.gate_from ?? state.gate,
    to = state.gate_to ?? state.gate,
    span = Math.abs(to - from)
  const arrived = state.gate_focus === undefined || !span ? 1 : clamp01(Math.abs(state.gate_focus - from) / span)
  return gate === to ? arrived : gate === from ? 1 - arrived : 0
}

// The MMU gears ease between gripped and released over half a second. Returns the tween advanced to `now`.
const gripSpacingTime = 500
export interface Tween {
  from: number
  to: number
  start: number
  value: number
  done: boolean
}
export function tweenTo(
  tween: Tween | null | undefined,
  target: number,
  now: number,
  duration = gripSpacingTime,
): Tween {
  if (!tween) return { from: target, to: target, start: now, value: target, done: true }
  if (tween.to !== target) tween = { ...tween, from: tween.value, to: target, start: now }
  const t = Math.min(1, Math.max(0, (now - tween.start) / duration))
  return { ...tween, value: tween.from + (tween.to - tween.from) * t * t * (3 - 2 * t), done: t >= 1 }
}

// A rack scrolled by hand returns to the selected gate once the user has been idle this long.
// A gate selection slides the rack to its gate by itself; anything else acts on the selected gate, which must be in view
export const rackReturnsFor = (script: string) => !/^\s*MMU_SELECT/i.test(script)
export const rackIdleReturn = (manual: number, idleMs: number, limit = 2500) => manual !== 0 && idleMs >= limit

export function gearAngle(distance: number, pixelsPerMm: number, radius = 19) {
  return (((distance * pixelsPerMm) / radius) * 180) / Math.PI
}

// Sensor readings constrain the illustration; modeled displacement supplies overtravel.
export interface PistonDevice {
  maximum?: number
  range?: number
  rest?: number
  travel?: number
  occupied?: boolean
  proportional?: boolean
  value?: number | null
  displacement?: number
  latched?: number
}
export function bufferPiston(
  device: PistonDevice,
  tension: boolean | null = false,
  compression: boolean | null = false,
) {
  const maximum = Math.max(0, device.maximum || 0),
    range = Math.min(maximum, Math.max(0, device.range ?? maximum))
  const center = maximum / 2,
    low = center - range / 2,
    high = center + range / 2
  let position = device.travel ?? device.rest ?? center
  if (device.occupied === false) position = device.rest ?? center
  if (device.proportional) {
    const reading = Math.max(-1, Math.min(1, device.value || 0))
    position = center + (reading * range) / 2
    const displacement = device.displacement
    if (displacement !== undefined && (displacement < low || displacement > high)) position = displacement
  } else {
    // A closed switch has the piston at its threshold or past it, less what a gear has since drawn back
    const slack = Math.max(0, device.latched || 0)
    if (tension) position = Math.min(position, low + slack)
    if (compression) position = Math.max(position, high - slack)
  }
  const bounded = Math.max(0, Math.min(maximum, position))
  const total = device.occupied === false ? bounded : (device.displacement ?? position)
  return {
    fraction: maximum ? bounded / maximum : 0.5,
    position: bounded,
    low,
    high,
    maximum,
    excess: total - Math.max(0, Math.min(maximum, total)),
  }
}

// Five rounded turns with straight ends; fixed height, variable pitch.
export function bufferSpringPath(wall: number, edge: number, centerY = 52.5) {
  const direction = Math.sign(edge - wall)
  const lead = Math.min(4, Math.abs(edge - wall) / 4)
  const start = wall + direction * lead,
    finish = edge - direction * lead
  const turns = 5,
    pitch = (finish - start) / turns,
    amplitude = (3.7 * 4) / 3
  let path = `M${wall} ${centerY} H${start}`
  for (let turn = 0; turn < turns; turn++) {
    const x = start + turn * pitch
    path += ` C${x + 0.8 * pitch} ${centerY - amplitude} ${x - 0.3 * pitch} ${centerY - amplitude} ${x + 0.5 * pitch} ${centerY}`
    path += ` C${x + 1.3 * pitch} ${centerY + amplitude} ${x + 0.2 * pitch} ${centerY + amplitude} ${x + pitch} ${centerY}`
  }
  return path + ` H${edge}`
}

// Keep the housing and gear-to-nozzle span fixed; the entry sensor has its own gap.
// Where the first active sensor of a kind is, when its position is known and before `limit`
function sensorPosition(state: ToolheadState, kind: string, limit = Infinity) {
  for (const [name, sensor] of Object.entries(state.sensors || {}))
    if (
      (!state.active_sensors || state.active_sensors.includes(name)) &&
      sensorName(name) === kind &&
      finite(sensor.position) &&
      sensor.position < limit
    )
      return sensor.position
}

export function toolheadDrawingRange(state: ToolheadState) {
  const entry = state.layout.extruder_gears ?? state.layout.extruder_entry ?? 700
  const sensor = sensorPosition(state, 'extruder', entry)
  // The drawing divides by the length from the gears to the nozzle, so never let it collapse to nothing.
  return {
    entry,
    end: Math.max(entry + 1, state.layout.nozzle ?? (state.layout.toolhead ?? 760) + 30),
    height: 243,
    sensorEntry: sensor ?? entry,
    sensorGap: sensor === undefined ? 0 : 35,
  }
}

// Reserve a 10-unit visible gap between the 19-unit gear and 5-unit sensor.
export function toolheadProgress(state: ToolheadState, position: number, range = toolheadDrawingRange(state)) {
  const fraction = (position - range.entry) / (range.end - range.entry)
  const sensor = sensorPosition(state, 'toolhead')
  const pivot = sensor === undefined ? 0 : (sensor - range.entry) / (range.end - range.entry)
  if (pivot <= 0 || pivot >= 1) return fraction
  const drawn = Math.max(pivot, 34 / range.height)
  return fraction <= pivot ? (fraction * drawn) / pivot : drawn + ((fraction - pivot) * (1 - drawn)) / (1 - pivot)
}

// Where everything on the filament's path is drawn, as the state and the settings alone decide it: the gates shown,
// the selector's lanes, the tube and the scale that maps a filament position to a distance along it, and the nozzle
export function sceneLayout(
  state: SelectorState & ToolheadState,
  {
    spoolSpacing,
    previewGateCount = 0,
    nozzleDiameter,
  }: { spoolSpacing: number; previewGateCount?: number; nozzleDiameter: number },
) {
  const gate = state.gate >= 0 ? state.gate : 0
  const { entry, end, height: toolheadHeight, sensorEntry, sensorGap } = toolheadDrawingRange(state)
  // Fixed path with a compressed Bowden section. Position maps monotonically to it.
  const unitGates = state.unit_gates || state.tips.map((_, index) => index)
  const previewCount = Math.max(0, Math.min(42, Math.trunc(previewGateCount || 0)))
  const displayGates = previewCount
    ? Array.from({ length: previewCount }, (_, i) => unitGates[i] ?? state.tips.length + i - unitGates.length)
    : unitGates
  // Keep the real selected gate visible when previewing a smaller unit.
  if (previewCount && state.gate >= 0 && !displayGates.includes(state.gate))
    displayGates[displayGates.length - 1] = state.gate
  const mmuOffset = 84 // Keep the enclosure below the purge animation.
  const hardwareOffset = mmuOffset - 34 // Leave room above the enclosure for the gears and the sensors either side.
  const virtual = virtualSelectorLayout({ ...state, unit_gates: displayGates }, spoolSpacing, mmuOffset)
  // Without a virtual selector the Bowden follows the lane of a single gate position.
  const single = bowdenLane(spoolSpacing, mmuOffset),
    lane = virtual ? null : single
  const guide = virtual ?? single
  // The horizontal extent of the Bowden inside the MMU: all the gate branches, or the one lane.
  const mmuColumn = virtual
    ? { left: virtual.branches[0].x - 20, right: virtual.branches[virtual.branches.length - 1].x + 20 }
    : { left: single.x - 20, right: single.x + 20 }
  const mmuDistanceAtY = (y: number) => {
    // Resolve positions on the rounded branch rather than its sharp-corner approximation.
    let low = 0,
      high = guide.distanceAtY(150) + 20
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2
      if (tube.getPointAtLength(middle).y > y) low = middle
      else high = middle
    }
    return (low + high) / 2
  }
  const path = guide.pathFrom()
  const nozzleWidth = (7 * nozzleDiameter) / 1.75
  // Match the 2mm tip cone, truncated at the selected outlet diameter.
  const funnelShoulder = 449 + ((2 * toolheadHeight) / (end - entry)) * (1 - nozzleWidth / 7)
  const nozzleExit = Math.max(455, 449 + (2 * toolheadHeight) / (end - entry) + 2)
  // Round shadow caps extend 0.4 units inward; stop early to preserve the outlet width.
  const shadowEndX = nozzleWidth / 2 + 0.4
  const shadowEndY = 449 + ((funnelShoulder - 449) * (3.5 - shadowEndX)) / (3.5 - nozzleWidth / 2)
  const nozzleFunnel = `M${EXTRUDER_X - 3.5} 449 L${EXTRUDER_X - nozzleWidth / 2} ${funnelShoulder} V${nozzleExit} H${EXTRUDER_X + nozzleWidth / 2} V${funnelShoulder} L${EXTRUDER_X + 3.5} 449 Z`
  const nozzleBody = `M${EXTRUDER_X - 18} 435 L${EXTRUDER_X - 2.8} ${nozzleExit} H${EXTRUDER_X + 2.8} L${EXTRUDER_X + 18} 435 Z`
  const nozzleEntrance = `M${EXTRUDER_X - 5.5} 435 Q${EXTRUDER_X - 3.5} 435 ${EXTRUDER_X - 3.5} 437 V449 H${EXTRUDER_X + 3.5} V437 Q${EXTRUDER_X + 3.5} 435 ${EXTRUDER_X + 5.5} 435 Z`
  const bodyTop = 181 // Fixed 254-unit housing, ending at y=435.
  const bowdenPath = guide.pathFrom(470 + mmuOffset, 435)
  // The tube is measured from its path alone, so nothing has to be in the page yet
  const tube = measurePath(path),
    length = tube.getTotalLength()
  const mmuExitFraction = (virtual ? mmuDistanceAtY(400 + hardwareOffset) : 224) / length
  const toolheadFraction = (length - toolheadHeight) / length
  const progress = (p: number) =>
    p < 0
      ? Math.max(
          0,
          ((p - Math.min(-100, (state.layout.mmu_entry ?? -150) - 40)) /
            -Math.min(-100, (state.layout.mmu_entry ?? -150) - 40)) *
            mmuExitFraction,
        )
      : p < sensorEntry
        ? mmuExitFraction + ((toolheadFraction - sensorGap / length - mmuExitFraction) * p) / sensorEntry
        : p < entry
          ? toolheadFraction - sensorGap / length + ((sensorGap / length) * (p - sensorEntry)) / (entry - sensorEntry)
          : Math.min(1, toolheadFraction + (1 - toolheadFraction) * toolheadProgress(state, p))
  const pathDistance = (position: number) => progress(position) * length
  // Where the Bowden is at a given height within the MMU.
  const descentX = (y: number) => tube.getPointAtLength(mmuDistanceAtY(y)).x
  const tipAtPathDistance = (distance: number) => {
    const target = Math.max(0, distance) / length
    let low = Math.min(-100, (state.layout.mmu_entry ?? -150) - 40),
      high = end
    for (let i = 0; i < 32; i++) {
      const mid = (low + high) / 2
      if (progress(mid) < target) low = mid
      else high = mid
    }
    return (low + high) / 2
  }
  const tipScale = toolheadHeight / (end - entry)
  return {
    gate,
    entry,
    end,
    toolheadHeight,
    sensorEntry,
    unitGates,
    displayGates,
    mmuOffset,
    hardwareOffset,
    virtual,
    lane,
    mmuColumn,
    path,
    tube,
    length,
    mmuDistanceAtY,
    descentX,
    nozzleWidth,
    nozzleExit,
    shadowEndX,
    shadowEndY,
    nozzleFunnel,
    nozzleBody,
    nozzleEntrance,
    bodyTop,
    bowdenPath,
    progress,
    pathDistance,
    tipAtPathDistance,
    tipScale,
  }
}
