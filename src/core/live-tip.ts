/*
 * Happy Hare Console
 * Live filament tip
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where the filament tip is drawn in the Live view, from the reported position and sensors
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { short, positions, clamp, finite } from './util.ts'
import { sensedTip } from './filament-motion.ts'
import { preloadEndstop, sensorPlace } from './scene-state.ts'
import { t } from './i18n.ts'
import type { LiveMmu, SceneState, TipMemory } from './types.ts'

// Lowest, highest, reference
type Range = [number, number, number]
// The sensors in the toolhead that a load can home to
interface Homes {
  toolhead: boolean
  extruder: boolean
}
type Place = (pos: number) => number
type Status = Pick<
  LiveMmu,
  | 'filament_pos'
  | 'filament_position'
  | 'filament_position_live'
  | 'filament_direction'
  | 'bowden_progress'
  | 'sync_mode'
  | 'sync_drive'
  | 'homing'
  | 'action'
>
// What places a tip along a calibrated path
interface TipFrame {
  calibrated?: boolean
  directFeed?: boolean
  bufferSlack?: number
  encoder?: number
  nozzle: number
  mmuBlade?: number
  cut?: ToolheadCut
  // The extruder's commanded position
  extruded?: number
}
// A toolhead cutter: its blade, whether that is before the extruder, whether the toolhead is pressing it, and how
// far back the cut macro retracts the tip first
interface ToolheadCut {
  blade: number
  before: boolean
  extruded?: number
  pressed?: boolean
  retract?: number
}
type Scene = Pick<SceneState, 'unit' | 'gate' | 'sensors'> &
  Partial<
    Pick<
      SceneState,
      'retained_segment' | 'encoder_reference' | 'preload_reference' | 'gate_status' | 'active_sensors' | 'layout'
    >
  >

const PRESENCE = /^(mmu_exit(_\d+)?|mmu_shared_exit|extruder|toolhead)$/
const REPORTED = /^(mmu_entry(_\d+)?|mmu_exit(_\d+)?|mmu_shared_exit|extruder|toolhead)$/

// Where a filament_pos state allows the tip to be: [lowest, highest, reference]. A state at one place has no span.
export function tipRange(pos: number, at: Place): Range | null {
  const home = at(1),
    gears = at(6),
    toolhead = at(8),
    nozzle = at(10)
  if ([0, 1, 5, 6, 8, 10].includes(pos)) return [at(pos), at(pos), at(pos)]
  const spans: Record<number, Range> = {
    2: [home, gears, home],
    3: [home, gears, at(3)],
    4: [home, gears, at(4)],
    7: [gears, toolhead, at(7)],
    9: [toolhead, nozzle, at(9)],
  }
  return spans[pos] || null
}

// A state that says the filament has homed to a place still sees it fed on from there before the next state is
// reported: the place it may reach by then. Only the live position can show that travel.
const FED_ON: Record<number, number> = { 5: 6, 6: 8, 8: 10 }
// With no toolhead sensor the filament is never reported homed at one: it is fed on from the gears to the nozzle.
// With no extruder sensor either it is never reported homed at all: it is fed on from the end of the Bowden
const fedOn = (pos: number, homes: Homes) =>
  !homes.toolhead && (pos === 6 || (pos === 4 && !homes.extruder)) ? 10 : FED_ON[pos]

// With a calibrated Bowden the live position places the tip, so it may also carry a parked or gate-homed filament
// on, and an unloading one back, before the next state is reported: a loaded filament is drawn back as its tip is
// formed or cut. The extruder alone cannot move it out of its own gears: only the MMU's gear, driving or homing it,
// draws it back from them to the extruder's entry
// Homed at the gate, an unloading filament is then drawn back to its park
const FED_FROM: Record<number, number> = { 0: 6, 1: 6 },
  FED_BACK: Record<number, number> = { 10: 6, 9: 6, 8: 6, 6: 5, 1: 0 },
  DRAWN_BACK: Record<number, number> = { 10: 5, 9: 5, 8: 5, 6: 5, 1: 0 }
const gearDriven = (status: Status) =>
  [1, 3].includes(status.sync_mode ?? NaN) || Boolean(status.sync_drive) || Boolean(status.homing)
// Happy Hare restarts the position from zero at the start of a load or unload without saying so: landing on zero, or
// a step against the direction of travel larger than any tightening move, is taken to be that. It also re-sets it
// part way through a load, as the filament homes in the extruder
const RESET_MM = 25

// A load counts on from where it began. An unload that began in the extruder is re-set by Happy Hare to the distance
// back from the nozzle wherever it learns where the end is, so that is read from the nozzle.
function positionedTip(
  memory: TipMemory | null,
  status: Status,
  pos: number,
  [lo, hi, reference]: Range,
  at: Place,
  nozzle: number,
  blade: number | undefined,
  bufferSlack = 0,
  directFeed = false,
  homes: Homes = { toolhead: true, extruder: true },
  cut?: ToolheadCut,
  extruded = cut?.extruded,
) {
  const p = status.filament_position_live ?? NaN,
    direction = status.filament_direction === -1 ? -1 : 1
  let frame: 'anchor' | 'nozzle' = 'anchor',
    anchor: number,
    ceiling = Infinity,
    tip = reference,
    slack: number | null = null,
    offset = 0,
    tension = 0,
    severed = false,
    fragment: { start: number; end: number } | null = null,
    counted: number | undefined,
    via: number | undefined,
    taken = memory?.taken ?? 0
  // How far the live position is from the commanded one: a move Happy Hare makes is commanded to its target
  const ahead = finite(status.filament_position) ? p - status.filament_position : 0
  // Which motors move the filament: the gear alone as it homes. Unsynced, with no move of Happy Hare's under way,
  // it is the extruder moved by G-code
  const mode = status.sync_mode ?? 3
  const drive = status.homing ? -1 : mode === 0 && Math.abs(ahead) < 0.05 ? 2 : mode
  const alone = mode === 0 && (Boolean(status.homing) || Math.abs(ahead) > 0.05)
  let cutting = false
  if (memory) {
    const last = memory.filamentPosition
    frame = memory.frame || 'anchor'
    ceiling = memory.ceiling ?? Infinity
    anchor = finite(memory.anchor) ? memory.anchor : memory.tip - (finite(last) ? last : p)
    const reset =
      (memory.direction ?? direction) !== direction ||
      (finite(last) && ((p === 0 && last !== 0) || (frame === 'anchor' && (p - last) * direction < -RESET_MM)))
    if (reset) {
      frame = direction === -1 && memory.pos >= 7 ? 'nozzle' : 'anchor'
      anchor = ceiling = memory.tip
    }
    // The live position restarts from zero where the extruder was, and both are at rest when neither has changed:
    // that places the extruder's commanded position in the live one, until a move of Happy Hare's own
    const e = extruded
    if (reset) counted = finite(memory.extruded) ? -memory.extruded : undefined
    else if (Math.abs(ahead) > 0.05) counted = undefined
    else counted = finite(e) && e === memory.extruded && p === last ? p - e : memory.counted
    // Loaded, the position counts from where the tip was parked, and goes on doing so until the filament has left
    // the extruder
    if (frame === 'nozzle' && pos >= 9)
      offset = reset ? (memory.pos === 10 ? memory.tip - nozzle : 0) : (memory.offset ?? 0)
    // Homing in the extruder on a load re-sets the position to a calibrated one, not to zero: the tip is at the
    // place the new state names, or where it was, and is followed on from there
    if (reset && direction === 1 && pos >= 5 && p !== 0) {
      ceiling = pos !== memory.pos && lo === hi ? reference : memory.tip
      anchor = ceiling - p
    }
    // Held in the extruder's gears, the gear alone moves only what the buffer takes up: the tip stays where it is.
    // The commanded position is a move's target: another one, or reaching it, ends the move the last update saw
    if (frame === 'anchor' && !reset && finite(last) && memory.tip > at(6) + 1) {
      const moved = p - last,
        target = last - (memory.ahead ?? 0)
      const ended =
        memory.drive !== -1 &&
        ((finite(status.filament_position) && status.filament_position !== target) ||
          (target - last) * (p - target) >= 0)
      const first = ended ? Math.sign(moved) * Math.min(Math.abs(moved), Math.abs(target - last)) : moved
      const kept = (memory.alone ? first : 0) + (alone ? moved - first : 0)
      anchor -= kept
      taken += kept
    }
    tip = frame === 'nozzle' ? Math.min(ceiling, nozzle + p + offset) : anchor + p
    // A G-code move of the extruder has its target in the toolhead's position: a new target means the last one was
    // reached, however little of it the updates saw
    const stroked = Math.abs(memory.ahead ?? 0) < 0.05 && Math.abs(ahead) < 0.05 && !reset
    if (stroked && finite(memory.counted) && finite(memory.extruded) && finite(e) && e !== memory.extruded)
      via = tip - p + memory.extruded + memory.counted
    cutting = !!cut && frame === 'nozzle' && pos === 10 && status.action === 'Cutting Tip' && !reset && finite(last)
    if (cutting) via = undefined
    if (cut && cutting && finite(last)) {
      tip = memory.tip
      tension = memory.tension ?? 0
      severed = Boolean(memory.severed)
      fragment = memory.fragment ? { ...memory.fragment } : null
      const sever = () => {
        if (tip > cut.blade) fragment = { start: cut.blade, end: tip }
        tip = cut.blade
        severed = true
      }
      // Held in the extruder's gears only the extruder moves the tip, and the gear alone pulls the filament taut
      // behind it. Cut before the extruder, only the gear moves the end, returning that tension first. What was cut
      // off is pushed on by the end and stays where it is left
      const travel = (mm: number, by: number) => {
        const extruder = by > 0,
          gear = by !== 2
        if (cut.before && !severed && !extruder && mm > 0 && tension > 0) sever()
        if (!severed || !cut.before) {
          if (extruder) tip = severed ? tip + mm : Math.min(ceiling, tip + mm)
          else if (cut.before) tension = Math.max(0, tension - mm)
          // The macro's retraction is over before the gear pulls
          const short = tip - (nozzle - (cut.retract ?? NaN))
          if (!severed && short > 0 && tension > 0) {
            tip -= Math.min(short, tension)
            tension -= Math.min(short, tension)
          }
        } else if (gear) {
          const given = Math.max(0, Math.min(tension, mm))
          tension -= given
          tip += mm - given
        }
        if (fragment && tip > fragment.start) {
          const length = fragment.end - fragment.start
          fragment.start = Math.min(nozzle, tip)
          fragment.end = Math.min(nozzle, tip + length)
        }
      }
      if (cut.pressed && !severed) sever()
      // The commanded position is a move's target: another one, or reaching it, ends the move the last update saw.
      // A G-code move of the extruder has its target in the toolhead's position, and ends as another is commanded
      const own = Math.abs(memory.ahead ?? 0) > 0.05 || Math.abs(ahead) > 0.05
      const gcode = !own && finite(counted) && finite(memory.extruded) && cut.extruded !== memory.extruded
      const target = gcode ? (memory.extruded ?? 0) + (counted ?? 0) : last - (memory.ahead ?? 0),
        ended =
          gcode ||
          (memory.drive !== -1 &&
            ((finite(status.filament_position) && status.filament_position !== target) ||
              (target - last) * (p - target) >= 0))
      if (ended) travel(target - last, memory.drive ?? drive)
      const rest = ended ? p - target : p - last
      // Happy Hare then re-sets the position to the blade, where the end is
      if (cut.before && Math.abs(rest) > RESET_MM && Math.abs(nozzle + p - (severed ? tip : cut.blade)) < RESET_MM) {
        if (!severed) sever()
        tip = nozzle + p
        tension = 0
      } else travel(rest, drive)
    }
    // Out of the extruder's gears, a sync-feedback buffer that is not at its tension end gives up what it holds
    // before the tip moves: as much as it held when the tip got there
    if (frame === 'nozzle' && !reset && !cutting && tip < at(6)) {
      slack = memory.slack ?? Math.max(0, bufferSlack)
      tip += Math.min(at(6) - tip, slack)
    }
  }
  // Only a load carries a filament on from the gate: UNLOADED is otherwise the park, wherever the tip was last put
  const loading = frame === 'anchor' && direction === 1
  // A cutter at the MMU is fed the parked filament and gives it back, while it is reported unloaded and then at the
  // start of the Bowden: it is followed from the park by what it moves, whatever the position is counted from
  const atMmu =
    status.action === 'Cutting Filament' &&
    !!memory &&
    finite(memory.filamentPosition) &&
    (memory.pos === 0 || Boolean(memory.cutting))
  // What was fed past the blade is cut off: it is gone when the filament is first drawn back from where it had come
  // to rest. A homing move that stopped short of its target only brings the live position back to where the filament is
  const held = atMmu ? memory : null,
    was = held?.filamentPosition ?? NaN
  const trimmed =
    !!held && finite(blade) && p < was && held.tip > blade && !(Math.abs(held.ahead ?? NaN) > 0.05) ? blade : null
  if (held) tip = (trimmed ?? held.tip) + p - was
  else if (pos === 0 && !(loading && memory?.pos === 0)) tip = reference
  const back = gearDriven(status) ? DRAWN_BACK : FED_BACK
  // With no bowden move the filament is drawn back to its park while still reported homed at the extruder sensor
  const low =
    atMmu || (directFeed && direction === -1 && pos === 5)
      ? Math.min(lo, at(0))
      : cut && cutting
        ? Math.min(lo, at(5), cut.blade)
        : direction === -1 && back[pos] !== undefined
          ? Math.min(lo, at(back[pos]))
          : lo
  const onward = FED_FROM[pos] ?? fedOn(pos, homes)
  const high = onward !== undefined && (pos > 1 || loading || atMmu) ? Math.max(hi, at(onward)) : hi
  return {
    tip: clamp(tip, low, high),
    via: finite(via) ? clamp(via, low, high) : undefined,
    frame,
    ceiling,
    direction: direction as 1 | -1,
    cutting: atMmu,
    trimmed: trimmed !== null,
    slack,
    ahead,
    offset,
    drive,
    alone,
    taken,
    tension,
    severed,
    fragment,
    held: cutting && !severed && !!cut?.before,
    counted,
    extruded,
  }
}

// The bypass's end from status alone. Happy Hare reports no state between unloaded and loaded for it, so past the
// gears, as far as it is fed by hand, it is carried by what the live position moves by. That position restarts
// from zero where a load or an unload begins
export function bypassTip(
  memory: TipMemory | null | undefined,
  status: Status,
  s: Scene,
  at: Place,
  extruded?: number,
) {
  const pos = status.filament_pos,
    direction = status.filament_direction === -1 ? -1 : 1
  const p = finite(status.filament_position_live) ? status.filament_position_live : status.filament_position
  const known = memory && memory.unit === s.unit && memory.gate === s.gate ? memory : null
  const last = known?.filamentPosition,
    gears = at(6)
  // A move Happy Hare makes is commanded to its target, ahead of where the live position has got to
  const ahead = finite(p) && finite(status.filament_position) ? p - status.filament_position : 0
  let tip = at(pos),
    counted = known?.counted,
    via: number | undefined
  if (pos !== 10 && known && finite(p) && finite(last)) {
    const restarted = (known.direction ?? direction) !== direction || (p - last) * direction < -RESET_MM
    const moved = restarted ? p : p - last
    const inside = known.tip >= gears
    const from = Math.max(known.tip, gears)
    // Out of the extruder, a load carries it in from the gears, where the live position counts from zero
    if (!inside && direction === 1 && p > 0 && p !== last) tip = gears + p
    else if (pos !== 0 || (known.pos === 0 && inside)) tip = from + moved
    if (tip >= gears || pos !== 0) tip = clamp(tip, gears, at(10))
    // The live position restarts from zero where the extruder was at rest
    if (restarted) counted = finite(known.extruded) ? -known.extruded : undefined
    // A G-code move of the extruder has its target in the toolhead's position: a new target means the last one was
    // reached, however little of it the updates saw
    const own = Math.abs(known.ahead ?? 0) > 0.05 || Math.abs(ahead) > 0.05
    if (
      !own &&
      !restarted &&
      finite(counted) &&
      finite(known.extruded) &&
      finite(extruded) &&
      extruded !== known.extruded
    )
      via = clamp(from + known.extruded + counted - last, gears, at(10))
  }
  const remembered: TipMemory = { unit: s.unit, gate: s.gate, pos, filamentPosition: p, tip, direction, ahead }
  if (finite(extruded)) remembered.extruded = extruded
  if (finite(counted)) remembered.counted = counted
  return { tip, via, warnings: [] as string[], memory: remembered }
}

// The selected gate's tip from status alone. filament_position is the commanded position: it steps to a move's
// target and restarts from a different zero on unload, so it only moves the tip within a state.
// filament_position_live, where Happy Hare reports it, is where the stepper has got to: it is used in its place,
// and is true during a homing move, which the commanded position is not.
export function resolveTip(
  memory: TipMemory | null | undefined,
  status: Status,
  s: Scene,
  at: Place,
  bowdenStart: number,
  frame?: TipFrame,
) {
  const pos = status.filament_pos,
    range = tipRange(pos, at),
    name = positions[pos] || 'UNKNOWN'
  // What is remembered, where it is of this gate
  const known = memory && memory.unit === s.unit && memory.gate === s.gate ? memory : null
  const progress =
    finite(status.bowden_progress) && status.bowden_progress >= 0 ? Math.min(100, status.bowden_progress) : null
  const homing = Boolean(status.homing)
  const live = finite(status.filament_position_live)
  const reported = live
    ? status.filament_position_live
    : finite(status.filament_position)
      ? status.filament_position
      : undefined
  const last = known?.filamentPosition
  const held = homing && !live
  const filamentPosition = held ? last : reported
  const warnings: string[] = []
  if (!range) {
    if (s.gate >= 0) warnings.push(t('Scene.Warnings.PositionUnknown'))
    const remembered: TipMemory = { unit: s.unit, gate: s.gate, pos, filamentPosition, tip: at(pos) }
    return { tip: at(pos), warnings, memory: remembered }
  }
  const [lo, hi, reference] = range
  const fitted = (name: string) => Object.keys(s.sensors).some((sensor) => short(sensor) === name)
  const homes = { toolhead: fitted('toolhead'), extruder: fitted('extruder') }
  const fed = live && fedOn(pos, homes) !== undefined,
    reach = fed ? Math.max(hi, at(fedOn(pos, homes))) : hi
  const followed =
    frame?.calibrated && live
      ? positionedTip(
          known && finite(known.tip) ? known : null,
          status,
          pos,
          range,
          at,
          frame.nozzle,
          frame.mmuBlade,
          frame.bufferSlack,
          frame.directFeed,
          homes,
          frame.cut,
          frame.cut?.extruded ?? frame.extruded,
        )
      : null
  let tip: number
  if (followed) tip = followed.tip
  else if (progress !== null && lo < hi) tip = clamp(bowdenStart + ((at(6) - bowdenStart) * progress) / 100, lo, hi)
  else if (known && known.pos === pos) {
    const moved = !held && finite(reported) && finite(last) ? reported - last : 0
    tip = clamp(known.tip + moved, lo, reach)
  } else tip = !fed && known && known.tip > lo && known.tip < hi ? known.tip : reference

  // A parked filament moved by hand, with nothing else under way, is carried by what the commanded position changes
  // by and held to its sensors, as a recorded move is. It stays there until the gate's contents or its state change
  const commanded = finite(status.filament_position) ? status.filament_position : undefined,
    contents = s.gate_status?.[s.gate]
  const sensed: Record<string, boolean> = {}
  const places: { name: string; at: number }[] = []
  if (s.encoder_reference && s.preload_reference && s.layout)
    for (const [sensor, d] of Object.entries(s.sensors)) {
      if (s.active_sensors && !s.active_sensors.includes(sensor)) continue
      if (!sensorPlace(s, sensor) || d.enabled === false || typeof d.state !== 'boolean' || d.assumed) continue
      if (!finite(d.position)) continue
      sensed[sensor] = d.state
      places.push({ name: sensor, at: preloadEndstop(s as Parameters<typeof preloadEndstop>[0], sensor, d.position) })
    }
  const idle = (!status.action || status.action === 'Idle') && !homing
  const resting = idle && pos === 0 && known?.pos === 0 && known.contents === contents
  const step = resting && finite(commanded) && finite(known.commanded) ? commanded - known.commanded : 0
  const byHand = resting && (Boolean(known.byHand) || step !== 0)
  if (byHand) {
    const readings = places.map(({ name, at }) => ({
      at,
      was: known.sensed?.[name],
      now: sensed[name],
      passing: sensorPlace(s, name) === 'passed',
    }))
    // Where an empty gate's filament was is not known until a sensor has it: it is at the first one it sets off
    const unseen = contents === 0 && !Object.values(known.sensed || {}).some(Boolean)
    const first = unseen ? sensedTip(-Infinity, step, readings) : NaN
    tip = finite(first) ? first : sensedTip(known.tip + step, step, readings)
  }

  const kept = s.retained_segment,
    endstop = short(s.encoder_reference?.endstop || '').replace(/_\d+$/, '')
  let lower = -Infinity,
    upper = Infinity
  for (const [sensor, d] of Object.entries(s.sensors)) {
    const label = short(sensor).replace(/_\d+$/, '')
    if (
      !REPORTED.test(short(sensor)) ||
      d.enabled === false ||
      typeof d.state !== 'boolean' ||
      d.assumed ||
      !finite(d.position)
    )
      continue
    const fragment = !!kept && kept.start <= d.position && kept.end >= d.position
    // A gate sensor the gate does not home on is drawn at a nominal place: a parked filament may well reach it
    const placed = PRESENCE.test(short(sensor)) && (!label.startsWith('mmu_') || label === endstop)
    if (placed) {
      if (!d.state) upper = Math.min(upper, d.position)
      else if (!fragment) lower = Math.max(lower, d.position)
    }
    // A homing move reports its state only once it ends, so until then the sensors are ahead of it
    if (homing) continue
    if (placed && d.state && !fragment && hi < d.position)
      warnings.push(t('Scene.Warnings.SensorTriggered', { position: name, sensor: label }))
    // UNLOADED says nothing about a filament being there, and homing back to a sensor ends with it clear
    if (!d.state && pos > 0 && lo >= d.position && !(lo === hi && lo === d.position))
      warnings.push(t('Scene.Warnings.SensorClear', { position: name, sensor: label }))
  }
  // Drawn back, a filament the encoder still measures has not left it, wherever the position puts the tip
  const encoder = frame?.encoder
  if (finite(encoder) && status.filament_direction === -1 && known && known.tip >= encoder)
    lower = Math.max(lower, encoder)
  if (lower > upper) warnings.push(t('Scene.Warnings.SensorsDisagree'))
  else tip = clamp(tip, lower, upper)
  // A filament held in the extruder that a sensor before the blade no longer sees has been cut, and its end has
  // sprung back: that much of its tension is given up
  const blade = frame?.cut?.blade ?? NaN
  const sprung = !!followed?.held && tip < blade && followed.tip > blade
  const severed = followed?.severed || sprung,
    fragment = sprung ? { start: blade, end: followed.tip } : followed?.fragment
  const from = sprung ? blade : (followed?.tip ?? tip)
  const tension = severed ? Math.max(0, (followed?.tension ?? 0) - Math.max(0, from - tip)) : followed?.tension
  if (pos > 0 && s.gate_status?.[s.gate] === 0) warnings.push(t('Scene.Warnings.GateEmpty', { position: name }))
  if (!followed && progress !== null && (pos < 2 || pos > 4))
    warnings.push(t('Scene.Warnings.BowdenProgress', { position: name }))
  const frameMemory = followed
    ? {
        frame: followed.frame,
        ceiling: followed.ceiling,
        direction: followed.direction,
        cutting: followed.cutting,
        ahead: followed.ahead,
        drive: followed.drive,
        ...(followed.alone ? { alone: true } : {}),
        ...(followed.taken ? { taken: followed.taken } : {}),
        ...(followed.offset ? { offset: followed.offset } : {}),
        ...(tension ? { tension } : {}),
        ...(severed ? { severed: true } : {}),
        ...(finite(followed.counted) ? { counted: followed.counted } : {}),
        ...(finite(followed.extruded) ? { extruded: followed.extruded } : {}),
        ...(fragment ? { fragment } : {}),
        ...(followed.slack === null ? {} : { slack: followed.slack }),
        ...(followed.frame === 'anchor' ? { anchor: tip - (filamentPosition ?? NaN) } : {}),
      }
    : {}
  const remembered: TipMemory = {
    unit: s.unit,
    gate: s.gate,
    pos,
    filamentPosition,
    tip,
    ...frameMemory,
    // What Happy Hare commands while it is at work, such as the position it re-sets as a gate is selected, is no hand move
    ...(idle && pos === 0 && finite(commanded) ? { commanded, contents, sensed } : {}),
    ...(byHand ? { byHand: true } : {}),
  }
  return {
    tip,
    ...(finite(followed?.via) ? { via: clamp(followed.via, lower > upper ? -Infinity : lower, upper) } : {}),
    warnings,
    ...(followed?.trimmed ? { trimmed: true } : {}),
    memory: remembered,
  }
}

// Sensor and state changes arrive in separate updates, so a disagreement counts only once it has lasted
export function lastingWarnings(
  seen: Map<string, number>,
  warnings: string[],
  now: number,
  idle: boolean,
  hold = 1000,
) {
  for (const text of [...seen.keys()]) if (!warnings.includes(text)) seen.delete(text)
  for (const text of warnings) if (!seen.has(text)) seen.set(text, now)
  return warnings.filter((text) => idle || now - (seen.get(text) ?? now) >= hold)
}
