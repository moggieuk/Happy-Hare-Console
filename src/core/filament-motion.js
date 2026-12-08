/*
 * Happy Hare Console
 * Filament motion
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where the filament is drawn between two states: the tip's interpolation, what sensors hold it to, gate
 *       changes, homing and cuts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { clamp01, short as sensorName } from './util.ts'
import { purgeColor, purgeOutletColor } from './purge.ts'
import { bufferPiston, tweenTo } from './scene-geometry.ts'

// Residual contact melts only the immersed hair; retain at least 5mm.
export function shortenedHair(length, tip, residualTop) {
  return Math.max(5, Math.min(length, residualTop - tip - 1))
}

export function interpolate(event, fraction) {
  const a = event.before,
    b = event.state
  if (!a || fraction >= 1) return event.settled_state || b
  const motorMode = event.telemetry?.start?.motor_mode || event.motor_mode
  const synced = ['gear+extruder', 'extruder+gear', 'synced'].includes(motorMode)
  const hasMotorMode = event.kind === 'movement' && Boolean(motorMode)
  if (fraction <= 0) return hasMotorMode ? { ...a, synced } : a
  if (event.kind === 'gate_changed') {
    const selection = clamp01((fraction - 0.25) / 0.5)
    const eased = selection * selection * (3 - 2 * selection)
    const state = structuredClone(fraction < 0.5 ? a : b)
    const from = a.gate >= 0 ? a.gate : b.gate
    const to = b.gate >= 0 ? b.gate : a.gate
    state.gate_focus = from + (to - from) * eased
    Object.assign(state, { gate_slide: eased, gate_from: from, gate_to: to }) // Pixel progress of the rack slide
    const retract = fraction < 0.25 ? fraction / 0.25 : fraction > 0.75 ? (1 - fraction) / 0.25 : 1
    state.gate_retraction = retract * retract * (3 - 2 * retract)
    return state
  }
  if (event.kind === 'cut') return fraction < 0.4 ? a : b
  if (event.gate_transition) return gateTransitionFrame(event.gate_transition, a, b, fraction)
  if (gripChanges(event)) return fraction < 0.4 ? a : event.settled_state || b // The late grip change belongs to this step
  const mix = (x, y) => (typeof x === 'number' && typeof y === 'number' ? x + (y - x) * fraction : x)
  const s = structuredClone(a)
  if (hasMotorMode) s.synced = synced
  s.tip_shapes = b.tip_shapes || a.tip_shapes
  if (a.tip_shapes?.[b.gate] === 'square' && b.tip_shapes?.[b.gate] === 'cone' && b.tips[b.gate] < a.tips[b.gate])
    s.cone_edge_opacity = fraction
  // Older captures flagged the successful reverse-home endpoint as a clear-sensor conflict.
  const reverseHome = event.homing && event.homed && (event.distance ?? event.requested) < 0
  s.sensor_conflicts = (b.sensor_conflicts || []).filter(
    (warning) => !reverseHome || warning !== `${event.endstop}: movement past a clear sensor`,
  )
  for (const key of ['tips', 'tails']) s[key] = a[key].map((x, i) => mix(x, b[key][i]))
  s.filament_position = mix(a.filament_position, b.filament_position)
  if (event.raw_before && event.raw_state && !event.homing_anchor) {
    // Reach a physical stop at commanded pace, then hold while gears keep feeding.
    s.tips = a.tips.map((tip, i) => {
      const delta =
        i === b.gate && event.filament_travel_mm != null
          ? event.filament_travel_mm
          : event.raw_state.tips[i] - event.raw_before.tips[i]
      const takeup = i === b.gate ? event.buffer_takeup_mm || 0 : 0
      const approach = event.buffer_takeup_after_mm || 0
      const recovered = takeup && delta < 0 ? Math.min(takeup, Math.max(0, -delta * fraction - approach)) : 0
      const candidate = tip + delta * fraction + recovered
      return delta >= 0 ? Math.min(candidate, b.tips[i]) : Math.max(candidate, b.tips[i])
    })
  }
  const gate = b.gate
  if (a.tip_shapes?.[gate] === 'cone' && b.tip_shapes?.[gate] === 'square' && b.tips[gate] >= b.layout.nozzle - 0.001) {
    s.tip_shapes = [...s.tip_shapes]
    s.tip_shapes[gate] = 'cone'
  }
  s.hair_lengths = (b.hair_lengths || a.hair_lengths || []).map((length, i) =>
    a.tip_shapes?.[i] === 'cone' && s.tips[i] > a.tips[i] && s.tips[i] >= s.layout.extruder_gears
      ? shortenedHair(a.hair_lengths?.[i] ?? 15, s.tips[i], s.layout.nozzle - s.filament.residual_mm)
      : length,
  )
  if (a.retained_segment) {
    const segment = a.retained_segment
    const gate = b.gate
    const push = Math.max(0, s.tips[gate] - Math.max(a.tips[gate], segment.start))
    const nozzle = b.layout.nozzle
    s.retained_segment = {
      ...segment,
      start: Math.min(nozzle, segment.start + push),
      end: Math.min(nozzle, segment.end + push),
    }
    if (push > 0 && segment.tip_shape === 'cone')
      s.retained_segment.hair_length = shortenedHair(
        segment.hair_length ?? 15,
        segment.end + push,
        nozzle - s.filament.residual_mm,
      )
    if (s.retained_segment.start >= s.retained_segment.end) s.retained_segment = null
  }
  s.extruded_mm = a.extruded_mm || 0
  const emitted = (b.extruded_mm || 0) - s.extruded_mm
  if (emitted > 0) {
    const gate = b.gate
    const segment = a.retained_segment
    const approach =
      event.purge_approach_mm ??
      (segment
        ? Math.max(0, segment.start - a.tips[gate]) +
          Math.max(0, b.layout.nozzle - (b.filament?.residual_mm || 0) - segment.end)
        : Math.max(0, (b.layout?.nozzle ?? a.tips[gate]) - a.tips[gate]))
    s.extruded_mm += Math.max(0, Math.min(emitted, (approach + emitted) * fraction - approach))
  }
  s.purge_base_mm = b.purge_base_mm ?? 0
  if ((b.purge_base_mm || 0) > (a.purge_base_mm || 0)) {
    s.purge_base_mm = a.purge_base_mm || 0
    s.purge_drop = fraction
  }
  s.purge_transition = b.purge_transition || a.purge_transition
  s.nozzle_color = purgeColor(s, s.extruded_mm)
  s.nozzle_outlet_color = purgeOutletColor(s, s.extruded_mm)
  if (
    (emitted <= 0 || a.nozzle_outlet_color === b.nozzle_outlet_color) &&
    a.nozzle_outlet_color &&
    b.nozzle_outlet_color
  ) {
    s.nozzle_outlet_color = purgeColor(
      {
        purge_transition: {
          start_mm: 0,
          retained_mm: 1,
          mix_mm: 1,
          old_color: a.nozzle_outlet_color,
          new_color: b.nozzle_outlet_color,
        },
      },
      fraction,
    )
  }
  for (const [name, value] of Object.entries(b.motors)) s.motors[name] = mix(a.motors[name] || 0, value)
  const contact = event.buffer_contact_fraction
  const bufferFraction = contact == null ? fraction : clamp01((fraction - contact) / Math.max(1e-9, 1 - contact))
  const bufferMix = (x, y) => (typeof x === 'number' && typeof y === 'number' ? x + (y - x) * bufferFraction : x)
  for (const [name, device] of Object.entries(a.devices)) {
    for (const [key, value] of Object.entries(device))
      s.devices[name][key] = (name.endsWith(':buffer') ? bufferMix : mix)(value, b.devices[name]?.[key])
  }
  const wheel = s.devices[`${b.unit}:encoder`],
    turned = b.devices[`${b.unit}:encoder`]?.rotation
  if (wheel && typeof turned === 'number' && typeof a.devices[`${b.unit}:encoder`]?.rotation === 'number') {
    const from = a.devices[`${b.unit}:encoder`].rotation
    wheel.rotation =
      from +
      (turned - from) * encoderTurnFraction(a.tips[gate], b.tips[gate], s.tips[gate], b.layout?.mmu_encoder, fraction)
  }
  s.bowden_unabsorbed_mm = mix(a.bowden_unabsorbed_mm || 0, b.bowden_unabsorbed_mm || 0)
  for (const [name, device] of Object.entries(s.devices)) {
    if (!name.endsWith(':buffer') || !Number.isFinite(device.displacement) || !(device.maximum > 0)) continue
    if (event.buffer_release && name === `${s.unit}:buffer`) {
      const { approach_mm, travel_mm, from, to } = event.buffer_release
      const released = Math.max(0, travel_mm * fraction - approach_mm)
      device.displacement = from + Math.sign(to - from) * Math.min(Math.abs(to - from), released)
    }
    device.travel = Math.max(0, Math.min(device.maximum, device.displacement))
    device.excess = device.displacement - device.travel
    if (!device.proportional)
      device.value = Math.max(-1, Math.min(1, (2 * device.travel - device.maximum) / (device.range || device.maximum)))
    if (name === `${s.unit}:buffer`) s.bowden_unabsorbed_mm = device.excess
  }
  const occupancy = (state, name, position) => {
    const suffix = name.match(/_(\d+)$/),
      gate = suffix ? Number(suffix[1]) : state.gate
    return gate >= 0 && state.tips[gate] >= position && (state.tails[gate] === null || state.tails[gate] <= position)
  }
  for (const [name, sensor] of Object.entries(s.sensors)) {
    const end = b.sensors[name]
    if (!end || sensor.state === null || end.state === null || sensor.position === null) continue
    if (/filament_(tension|compression)$/.test(name)) {
      const geometry = Object.values(a.buffers).find((g) => g.gates.includes(a.gate))
      const next = Object.values(b.buffers).find((g) => g.gates.includes(a.gate))
      if (geometry && next) {
        const travel =
          s.devices[`${s.unit}:buffer`]?.travel ??
          Math.max(
            0,
            Math.min(
              geometry.maxrange,
              bufferMix(
                geometry.travel[a.gate] + (geometry.excess?.[a.gate] || 0),
                next.travel[a.gate] + (next.excess?.[a.gate] || 0),
              ),
            ),
          )
        const threshold = name.endsWith('tension')
          ? (v) => v <= (geometry.tension_travel || 0)
          : (v) => v >= geometry.compression_travel
        if (
          sensor.state !== end.state &&
          threshold(geometry.travel[a.gate]) === sensor.state &&
          threshold(next.travel[a.gate]) === end.state
        )
          sensor.state = threshold(travel)
      }
    } else if (
      !name.includes('encoder') &&
      occupancy(a, name, sensor.position) === sensor.state &&
      occupancy(b, name, end.position) === end.state
    ) {
      sensor.state = occupancy(s, name, sensor.position)
    }
  }
  // Recorded buffer sensors bound inferred relaxation, including between frames.
  for (const [name, device] of Object.entries(s.devices)) {
    if (!name.endsWith(':buffer')) continue
    const unit = name.slice(0, -7)
    const triggered = (suffix) =>
      Object.entries(s.sensors).some(
        ([n, v]) => n.startsWith(unit + ':') && n.endsWith(suffix) && v.enabled !== false && v.state === true,
      )
    const piston = bufferPiston(device, triggered('filament_tension'), triggered('filament_compression'))
    device.travel = piston.position
    device.displacement = piston.position + piston.excess
    device.excess = piston.excess
  }
  return s
}
// All positions use the same drawing-path coordinates. Sensor readings win last.
export function constrainFilament(tip, tail, sensors, fragments = [], reported = []) {
  let lower = 0,
    upper = Infinity
  const warnings = [...reported]
  for (const sensor of sensors) {
    const { position, state, name } = sensor
    // A sensor drawn at a nominal place says nothing about where the tip is
    if (!Number.isFinite(position) || sensor.enabled === false || typeof state !== 'boolean' || sensor.assumed) continue
    const fragment = fragments.some((part) => part.start <= position && part.end >= position)
    if (!state && (tail === null || tail <= position)) {
      upper = Math.min(upper, position)
      // The tip is still pulled back to the sensor, but an encoder-derived estimate within the
      // sensor's tolerance (the encoder resolution) of it is not a disagreement worth reporting.
      if (tip > position + (sensor.tolerance || 0) || fragment)
        warnings.push(`${name}: estimated tip is beyond a clear sensor`)
    } else if (state && !fragment && (tail === null || tail <= position)) {
      lower = Math.max(lower, position)
    }
  }
  if (lower > upper) warnings.push('Presence sensors disagree')
  const bounded = (value) => Math.max(0, Math.min(upper, Math.max(lower, value)))
  return { tip: bounded(tip), warnings: [...new Set(warnings)] }
}

// A parked tip as the gate's own sensors allow it to be shown. They are drawn at nominal places, so a tip resolved
// from status, in millimetres, has not been held to them
export const heldByGateSensors = (tip, tail, sensors) =>
  constrainFilament(
    tip,
    tail,
    sensors.filter((sensor) => /^mmu_(?:entry|exit)(?:_\d+)?$/.test(String(sensor.name).split(':').at(-1))),
  ).tip

// A gate's tip as the toolhead sensors allow it to be shown: at least at a triggered one, at most at a clear one
export function visualTip(s, gate) {
  let result = s.tips[gate]
  for (const [name, sensor] of Object.entries(s.sensors || {})) {
    if (s.active_sensors && !s.active_sensors.includes(name)) continue
    if (
      !['extruder', 'toolhead'].includes(sensorName(name)) ||
      sensor.enabled === false ||
      !Number.isFinite(sensor.position)
    )
      continue
    const fragment = s.retained_segment
    if (fragment && fragment.start <= sensor.position && fragment.end >= sensor.position) continue
    if (sensor.state === true) result = Math.max(result, sensor.position)
    else if (sensor.state === false) result = Math.min(result, sensor.position)
  }
  return result
}

// A sensor reading can hold the drawn tip back from where a move's distance puts it. Blend that hold from the
// move's start to its end, so the tip leaves from where it was drawn and arrives where it will be drawn.
export function movingTip(free, progress, startHold, endHold) {
  return free + startHold * (1 - progress) + endHold * progress
}

// Where a playing move's tip was last drawn, when that is where the move starts. A move played backward starts
// from its end, so its start is wherever the state before it is drawn.
export const drawnStart = (last, gate, from, reverse) =>
  !reverse && last?.gate === gate && Math.abs(last.raw - from) < 25 ? last.drawn : null

// An empty gate has no filament to show: what was drawn there withdraws into the spool, and returns the same way.
// `previous` is the last result (null at first); the result's `tip` is the one to draw.
// `placed` is a filament put there by hand, which is there at once.
export function withdrawTip(previous, { gate, tip, empty, spool, now, animate = true, placed = false }) {
  const last = previous?.gate === gate ? previous : { tween: null, shown: empty ? spool : tip }
  const tween = tweenTo(animate && !(placed && !empty) ? last.tween : null, empty ? 1 : 0, now, 450)
  const shown = !empty && tween.value === 0 ? tip : last.shown
  const from = empty ? shown : tip
  return { gate, tween, shown, tip: from + (Math.min(from, spool) - from) * tween.value }
}

// Approximate each discrete move from rest; recorded distances remain authoritative.
export function motionProfile(event) {
  const distance = Math.abs(event.distance ?? 0),
    speed = event.speed,
    acceleration = event.acceleration
  if (
    event.kind !== 'movement' ||
    !Number.isFinite(distance) ||
    distance <= 0 ||
    !Number.isFinite(speed) ||
    speed <= 0 ||
    !Number.isFinite(acceleration) ||
    acceleration <= 0
  )
    return null
  const stopAtSensor = Boolean(event.homing && event.homed)
  const ramps = stopAtSensor ? 1 : 2
  const peak = Math.min(speed, Math.sqrt((2 * acceleration * distance) / ramps))
  const rampTime = peak / acceleration,
    rampDistance = (peak * rampTime) / 2
  const cruiseTime = Math.max(0, (distance - ramps * rampDistance) / peak)
  return { distance, acceleration, peak, rampTime, rampDistance, cruiseTime, seconds: ramps * rampTime + cruiseTime }
}

export function motionFraction(event, timeFraction) {
  if (timeFraction <= 0) return 0
  if (timeFraction >= 1) return 1
  const profile = motionProfile(event)
  if (!profile) return timeFraction
  const { distance, acceleration, peak, rampTime, rampDistance, cruiseTime, seconds } = profile
  const time = timeFraction * seconds
  const travelled =
    time < rampTime
      ? (acceleration * time * time) / 2
      : time < rampTime + cruiseTime
        ? rampDistance + peak * (time - rampTime)
        : distance - (acceleration * (seconds - time) ** 2) / 2
  return clamp01(travelled / distance)
}

export const gripChanges = (event) =>
  event.kind === 'selector_move' &&
  event.before &&
  (event.settled_state || event.state).mmu_gripped !== event.before.mmu_gripped

// A gate's filament arriving or leaving is read from the gate map, which both views have. An eject is a gate with
// filament going empty with its spool's weight cleared too, as Happy Hare's eject leaves it, and no filament in use
// there; anything else that empties a gate (marked unavailable, found empty, run out) just switches. A preload is
// an empty gate no longer empty. Only the first such gate in an update is animated.
export function gateTransition(before, after) {
  const was = before?.gate_status,
    now = after?.gate_status
  if (!Array.isArray(was) || !Array.isArray(now)) return null
  // The bypass entry fills and empties as it is loaded: no spool is put in or taken out
  for (let gate = 0; gate < (after.num_gates ?? now.length); gate++) {
    const a = was[gate],
      b = now[gate]
    if (a === undefined || b === undefined || a === b) continue
    if (a === 0) return { gate, kind: 'preloaded' }
    if (
      a > 0 &&
      b === 0 &&
      after.spool_percentages?.[gate] == null &&
      (after.gate !== gate || after.filament_pos === 0)
    )
      return { gate, kind: 'ejected' }
  }
  return null
}
// An eject takes whatever filament is drawn at the gate back into its spool, then fades the spool to the empty one
// the gate is left with. A preload is that in reverse. `spoolOnly` leaves the filament to the move that feeds it.
// A preload is brisk: the spool is simply there
export const EJECT_WITHDRAW_MS = 2400,
  EJECT_FADE_MS = 675,
  EJECT_TAIL_MS = EJECT_WITHDRAW_MS + EJECT_FADE_MS
export const PRELOAD_FADE_MS = 250,
  PRELOAD_FEED_MS = 350
export const gateTransitionMs = (transition, spoolOnly = false) =>
  transition.kind === 'ejected' ? EJECT_TAIL_MS : PRELOAD_FADE_MS + (spoolOnly ? 0 : PRELOAD_FEED_MS)
export function gateTransitionFrame({ gate, kind }, before, after, fraction, spoolOnly = false) {
  const t = fraction * gateTransitionMs({ kind }, spoolOnly),
    ease = (x) => x * x * (3 - 2 * x)
  // The filament runs at a steady pace, as a move does. The scene draws both from `gate_eject`
  if (kind === 'ejected')
    return {
      ...before,
      gate_eject: {
        gate,
        withdraw: clamp01(t / EJECT_WITHDRAW_MS),
        fade: ease(clamp01((t - EJECT_WITHDRAW_MS) / EJECT_FADE_MS)),
      },
    }
  return {
    ...after,
    gate_eject: {
      gate,
      withdraw: spoolOnly ? 0 : 1 - clamp01((t - PRELOAD_FADE_MS) / PRELOAD_FEED_MS),
      fade: 1 - ease(clamp01(t / PRELOAD_FADE_MS)),
    },
  }
}
// One gate's contents taken from another state: the rest of the gate map is left as it is
export function withGate(state, from, gate) {
  const entry = (now, then) =>
    Array.isArray(now) && Array.isArray(then) && now.length === then.length
      ? now.map((value, index) => (index === gate ? then[index] : value))
      : now
  const s = { ...state }
  for (const key of ['gate_colors', 'gate_color_alpha', 'gate_status', 'spool_percentages'])
    s[key] = entry(state[key], from[key])
  if (state.gate_map && from.gate_map)
    s.gate_map = Object.fromEntries(
      Object.entries(state.gate_map).map(([key, value]) => [
        key,
        key === 'ttg_map' ? value : entry(value, from.gate_map[key]),
      ]),
    )
  if (state.gate === gate && state.filament && from.filament) {
    s.filament = {
      ...state.filament,
      incoming_color: from.filament.incoming_color,
      incoming_alpha: from.filament.incoming_alpha,
    }
    s.purge_transition = from.purge_transition
  }
  return s
}

// A selected movement describes its motor mode; idle live view describes now.
export function syncForDisplay(event, state, inspectingMovement = false) {
  const mode = event?.telemetry?.start?.motor_mode || event?.motor_mode
  if (inspectingMovement && event?.kind === 'movement' && mode)
    return ['gear+extruder', 'extruder+gear', 'synced'].includes(mode)
  return Boolean(state.synced)
}

export function homingTarget(event) {
  if (event?.kind !== 'movement' || !event.homing) return null
  const sensors = event.state?.sensors || {}
  const target = event.endstop
  const short = (name) => name.split(':').at(-1).replace(/^mmu_/, '').replace(/_\d+$/, '')
  const candidates = Object.keys(sensors).filter(
    (name) =>
      target &&
      (name === target || (!target.includes(':') && short(name) === short(target))) &&
      (!event.state.active_sensors ||
        event.state.active_sensors.includes(name) ||
        name === `${event.state.unit}:mmu_gear_touch`),
  )
  if (candidates.length !== 1) return null
  if (sensors[candidates[0]].position == null && short(candidates[0]) !== 'gear_touch') return null
  return candidates[0]
}

export function homingPulse(event) {
  const sensor = event.homed === true ? homingTarget(event) : null
  return sensor ? { sensor, reverse: (event.requested ?? event.distance ?? 0) < 0 } : null
}

export function bladeStroke(event, fraction, kind) {
  if (event?.cutter === kind && event.kind === 'release') return 1 - clamp01(fraction)
  if (
    event?.cutter === kind &&
    event.kind === 'cut' &&
    event.state?.[kind === 'mmu' ? 'mmu_cutter_pressed' : 'cutter_pressed']
  )
    return Math.min(1, Math.max(0, fraction) / 0.4)
  if (event?.kind !== 'cut' || event.cutter !== kind) return 0
  const t = Math.max(0, Math.min(1, fraction))
  return t < 0.4 ? t / 0.4 : t <= 0.6 ? 1 : (1 - t) / 0.4
}

// How far a cone tip is carried forward as it comes through the melt, 0 to 1. The cone is drawn about the tip, and
// the nozzle is shaped to hold all of it: brought on by half its length, it sits wholly inside once the tip is there
export function coneSeat(tip, nozzle, residual = 0) {
  const span = Math.max(residual, 1)
  return clamp01((tip - (nozzle - span)) / span)
}

// The encoder wheel turns only for the part of a move with filament over it.
export function encoderTurnFraction(from, to, now, encoder, fallback) {
  const past = (tip) => Math.max(0, tip - encoder),
    whole = past(to) - past(from)
  return Number.isFinite(whole) && Math.abs(whole) > 1e-9
    ? Math.max(0, Math.min(1, (past(now) - past(from)) / whole))
    : fallback
}

// Pressed into the melt, a cut fragment's formed tip is gone and it fills the bore.
export function fragmentTipShape(segment, melt) {
  return segment.tip_shape === 'cone' && segment.end < melt - 0.001 ? 'cone' : 'square'
}

// How long the piece cut off at the MMU is drawn, from its length as drawn at the blade: enough to be seen, and inside
// the part of the bowden the cutter bends aside
// Where a position past the gate homing endstop is drawn: on the path's own scale, from where that endstop is drawn.
// An encoder gate fades that offset out by the extruder entry, as its filament does
export function pastHomeDistance(position, home, homeDrawn, pathDistance, fadeEnd = null) {
  const start = pathDistance(home),
    at = pathDistance(position)
  if (fadeEnd === null) return homeDrawn + at - start
  const end = pathDistance(fadeEnd)
  return at + (homeDrawn - start) * (end > start ? Math.max(0, Math.min(1, (end - at) / (end - start))) : 0)
}
// The blade is drawn a fixed distance past the gate homing endstop, wherever it really is: a tip is drawn so that one cut
// at the real blade ends at the drawn one, easing back to its own place further along the bowden
export function bladeDrawnPosition(position, home, cutter, hold = 15) {
  const real = cutter?.blade - home,
    drawn = cutter?.position - home
  if (!(real > 0) || !(drawn > 0) || Math.abs(real - drawn) < 1e-9 || !(position > home)) return position
  if (position <= cutter.blade) return home + ((position - home) * drawn) / real
  const past = position - cutter.blade,
    span = Math.max(40, 2 * Math.abs(real - drawn))
  if (past <= hold) return cutter.position + past
  return past >= hold + span ? position : cutter.position + hold + ((past - hold) * (span + real - drawn)) / span
}
export const offcutSpan = (length, drawn) =>
  length > 0 && Number.isFinite(drawn) ? Math.min(60, Math.max(4, drawn)) : 8
