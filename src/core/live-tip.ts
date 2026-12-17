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

// With a calibrated Bowden the live position places the tip, so it may also carry a parked or gate-homed filament
// on, and an unloading one back, before the next state is reported: a loaded filament is drawn back as its tip is
// formed or cut. The extruder alone cannot move it out of its own gears: only the MMU's gear, driving or homing it,
// draws it back from them to the extruder's entry
const FED_FROM: Record<number, number> = { 0: 6, 1: 6, ...FED_ON },
  FED_BACK: Record<number, number> = { 10: 6, 8: 6, 6: 5 },
  DRAWN_BACK: Record<number, number> = { 10: 5, 8: 5, 6: 5 }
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
) {
  const p = status.filament_position_live ?? NaN,
    direction = status.filament_direction === -1 ? -1 : 1
  let frame: 'anchor' | 'nozzle' = 'anchor',
    anchor: number,
    ceiling = Infinity,
    tip = reference,
    slack: number | null = null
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
    // Homing in the extruder on a load re-sets the position to a calibrated one, not to zero: the tip is at the
    // place the new state names, or where it was, and is followed on from there
    if (reset && direction === 1 && pos >= 5 && p !== 0) {
      ceiling = pos !== memory.pos && lo === hi ? reference : memory.tip
      anchor = ceiling - p
    }
    tip = frame === 'nozzle' ? Math.min(ceiling, nozzle + p) : anchor + p
    // Out of the extruder's gears, a sync-feedback buffer that is not at its tension end gives up what it holds
    // before the tip moves: as much as it held when the tip got there
    if (frame === 'nozzle' && !reset && tip < at(6)) {
      slack = memory.slack ?? Math.max(0, bufferSlack)
      tip += Math.min(at(6) - tip, slack)
    }
  }
  // Only a load carries a filament on from the gate: UNLOADED is otherwise the park, wherever the tip was last put
  const loading = frame === 'anchor' && direction === 1
  // A cutter at the MMU is fed the parked filament and gives it back, while it is reported unloaded and then at the
  // start of the Bowden: it is followed from the park by what it moves, whatever the position is counted from
  const cutting =
    status.action === 'Cutting Filament' &&
    !!memory &&
    finite(memory.filamentPosition) &&
    (memory.pos === 0 || Boolean(memory.cutting))
  // What was fed past the blade is cut off: it is gone when the filament is first drawn back from where it had come
  // to rest. A homing move that stopped short of its target only brings the live position back to where the filament is
  const ahead = finite(status.filament_position) ? p - status.filament_position : 0
  const held = cutting ? memory : null,
    was = held?.filamentPosition ?? NaN
  const trimmed =
    !!held && finite(blade) && p < was && held.tip > blade && !(Math.abs(held.ahead ?? NaN) > 0.05) ? blade : null
  if (held) tip = (trimmed ?? held.tip) + p - was
  else if (pos === 0 && !(loading && memory?.pos === 0)) tip = reference
  const back = gearDriven(status) ? DRAWN_BACK : FED_BACK
  // With no bowden move the filament is drawn back to its park while still reported homed at the extruder sensor
  const low =
    cutting || (directFeed && direction === -1 && pos === 5)
      ? Math.min(lo, at(0))
      : direction === -1 && back[pos] !== undefined
        ? Math.min(lo, at(back[pos]))
        : lo
  const high = FED_FROM[pos] !== undefined && (pos > 1 || loading || cutting) ? Math.max(hi, at(FED_FROM[pos])) : hi
  return {
    tip: clamp(tip, low, high),
    frame,
    ceiling,
    direction: direction as 1 | -1,
    cutting,
    trimmed: trimmed !== null,
    slack,
    ahead,
  }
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
  const fed = live && FED_ON[pos] !== undefined,
    reach = fed ? Math.max(hi, at(FED_ON[pos])) : hi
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
  const resting =
    (!status.action || status.action === 'Idle') &&
    !homing &&
    pos === 0 &&
    known?.pos === 0 &&
    known.contents === contents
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
    ...(pos === 0 && finite(commanded) ? { commanded, contents, sensed } : {}),
    ...(byHand ? { byHand: true } : {}),
  }
  return { tip, warnings, ...(followed?.trimmed ? { trimmed: true } : {}), memory: remembered }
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
