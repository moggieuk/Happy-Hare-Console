/*
 * Happy Hare Console
 * Playback timing
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: How long a step plays for and what is drawn at each moment of it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { mergedSelector } from './scene-geometry.ts'
import {
  gateTransitionMs,
  withdrawMs,
  gripChanges,
  motionProfile,
  motionFraction,
  interpolate,
  gateEject,
  PRELOAD_FADE_MS,
  visualTip,
} from './filament-motion.ts'
import { clamp, clamp01 } from './util.ts'
import { isBypass } from './bypass.ts'
import type { ReplayEvent, SceneFrame, SceneState } from './types.ts'

const gateTiming = { retract: 200, fade: 340, slide: 900, advance: 200 }
// Between a virtual selector's own gates nothing retracts or fades, so the selection moves at once. The bypass is
// not one of them: to it and back the MMU side fades as it does between units
const gatePhases = (event: ReplayEvent) =>
  mergedSelector(event.state?.selector_type) &&
  event.before?.unit === event.state.unit &&
  !isBypass(event.before, event.before.gate) &&
  !isBypass(event.state, event.state.gate)
    ? { ...gateTiming, retract: 0, fade: 0, advance: 0 }
    : gateTiming
const gateDuration = (event: ReplayEvent) => {
  const { retract, fade, slide, advance } = gatePhases(event)
  return retract + 2 * fade + slide + advance
}
const TOOLHEAD_MS = [150, 3000]
// A hop of a millimeter is over in less than a tenth of a second: a move that changes height is given long enough
// to be seen rising or falling
const LIFT_MS = 400
const lifts = (event: ReplayEvent) =>
  Number.isFinite(event.toolhead?.from?.[2]) && event.toolhead?.from[2] !== event.toolhead?.to?.[2]
// How many times faster than its usual pace a fast Bowden move (`bowdenSpeed`: 1, 2 or 4) and a purge (`purgeSpeed`:
// 1, 4 or 8) are played
// How long a step that is called out over the scene is held: its box fades in, is read, and fades out
export const CALLOUT_MS = 2600
export function duration(event: ReplayEvent, bowdenSpeed = 1, purgeSpeed = 1) {
  if (event.callout) return CALLOUT_MS
  if (event.gate_transition) return gateTransitionMs(event.gate_transition)
  if (event.kind === 'gate_changed') return gateDuration(event)
  if (event.kind === 'cut' || event.kind === 'release') return 650
  // A toolhead move takes its own time, within what can be followed by eye
  if (event.kind === 'toolhead')
    return clamp((event.duration || 0) * 1000, lifts(event) ? LIFT_MS : TOOLHEAD_MS[0], TOOLHEAD_MS[1])
  if (gripChanges(event)) return 650 // Long enough to see the gears grip or release
  if (event.kind !== 'movement') return 0
  const travel = Math.abs(event.distance ?? Math.max(0, ...Object.values(event.motors || {}).map(Math.abs)))
  // Use resolved feed speed, not console pacing or time spent waiting for sensors.
  let seconds =
    motionProfile(event)?.seconds ??
    (event.speed !== undefined && event.speed > 0 && travel > 0 ? travel / event.speed : event.duration || travel / 100)
  if (bowdenSpeed > 1 && event.fast_bowden && !event.homing && event.before && travel > 0) {
    // Only travel inside the Bowden runs faster; any end sections keep their pace.
    const a = event.before,
      b = event.state,
      entry = a.layout.extruder_entry ?? 700
    const start = a.tips[a.gate] ?? NaN,
      end = b.tips[a.gate] ?? NaN
    const overlap = Math.max(0, Math.min(entry, Math.max(start, end)) - Math.max(0, Math.min(start, end)))
    seconds *= (travel - Math.min(travel, overlap) * (1 - 1 / bowdenSpeed)) / travel
  }
  // Half-speed visual playback for moves that deposit filament at the nozzle, or that many times faster.
  // Recorded feed rates and the running simulator remain unchanged.
  if ((event.state?.extruded_mm || 0) > (event.before?.extruded_mm || 0)) seconds *= 2 / Math.max(1, purgeSpeed)
  // Let the detached purge fall visibly even when the releasing retract is brief.
  const releasingPurge = (event.state?.purge_base_mm || 0) > (event.before?.purge_base_mm || 0)
  return Math.max(releasingPurge ? 0.65 : lifts(event) ? LIFT_MS / 1000 : 0.12, seconds) * 1000
}

// A short pause after a homing move that found its sensor, before the next step starts.
export const homingHold = (event: ReplayEvent) =>
  event.kind === 'movement' && event.homing && event.homed === true ? 200 : 0

// An emptied gate's filament is withdrawn at a steady pace over what is left of it, as the scene last drew it
export function paceEject(event: ReplayEvent, reach: (gate: number) => number | null) {
  const transition = event.gate_transition
  if (transition?.kind !== 'ejected') return
  const px = reach(transition.gate)
  event.gate_transition = {
    gate: transition.gate,
    kind: 'ejected',
    ...(px === null ? {} : { withdraw_ms: withdrawMs(px) }),
  }
}

// Time when the true incoming end reaches zero, including acceleration.
export function nozzleArrivalTime(event: ReplayEvent, movementMs: number) {
  // A tip not recorded arrives nowhere, as its arithmetic gives
  const tip = (state: SceneState | undefined) => state?.tips[gate] ?? NaN
  const gate = event.state.gate,
    start = tip(event.before),
    nozzle = event.state.layout?.nozzle
  if (event.kind !== 'movement' || !(start < nozzle) || !(tip(event.state) >= nozzle - 0.001)) return null
  const travel =
    event.raw_before && event.raw_state && !event.homing_anchor
      ? (event.filament_travel_mm ?? tip(event.raw_state) - tip(event.raw_before))
      : tip(event.state) - start
  const arrival = Math.min(1, (nozzle - start) / travel)
  let low = 0,
    high = 1
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2
    if (motionFraction(event, mid) < arrival) low = mid
    else high = mid
  }
  return high * movementMs
}

// Fill the schematic nozzle after arrival without adding filament travel.
export function playbackFrame(
  event: ReplayEvent,
  elapsed: number,
  movementMs: number,
  selectionGrip = event.before?.mmu_gripped,
) {
  let fraction: number,
    fullOpacity = 1
  if (event.kind === 'gate_changed') {
    const { retract, fade, slide, advance } = gatePhases(event)
    const t = elapsed,
      slideStart = retract + fade,
      slideEnd = slideStart + slide
    if (t < retract) fraction = (0.25 * t) / retract
    else if (t < slideStart) {
      fraction = 0.25
      fullOpacity = 1 - (t - retract) / fade
    } else if (t < slideEnd) {
      fraction = 0.25 + (0.5 * (t - slideStart)) / slide
      fullOpacity = 0
    } else if (t < slideEnd + fade) {
      fraction = 0.75
      fullOpacity = (t - slideEnd) / fade
    } else fraction = advance ? 0.75 + (0.25 * (t - slideEnd - fade)) / advance : 1
    fraction = clamp01(fraction)
  } else fraction = motionFraction(event, movementMs ? Math.min(1, elapsed / movementMs) : 1)
  let state: SceneFrame = interpolate(event, fraction)
  if (event.gate_preloading !== undefined && elapsed < movementMs)
    state = {
      ...state,
      gate_eject: gateEject(
        { gate: event.gate_preloading, kind: 'preloaded' },
        Math.min(1, Math.max(0, elapsed) / PRELOAD_FADE_MS),
        true,
      ),
    } // The spool appears as the filament comes in
  if (event.kind === 'gate_changed' && elapsed < movementMs) {
    // Keep the gears released through retreat, both fades, the slide, and advance.
    const { retract, fade, slide } = gatePhases(event)
    // How far through the time to the rack's arrival: retreat, fade and slide
    state = {
      ...state,
      gate_full_opacity: fullOpacity,
      gate_progress: clamp01(elapsed / (retract + fade + slide)),
      mmu_gripped: elapsed > 0 && elapsed < movementMs ? false : Boolean(selectionGrip),
    }
    if (event.before?.unit !== event.state.unit) {
      // Virtual feeds retract into their spools first, and rise again only once the new unit is in place and the Bowden has faded in.
      const { advance } = gatePhases(event),
        slideEnd = retract + fade + slide
      state.gate_feed = clamp01(
        elapsed < retract
          ? 1 - elapsed / retract
          : elapsed < slideEnd + fade
            ? 0
            : (elapsed - slideEnd - fade) / advance,
      )
    }
  }
  const gate = event.state.gate
  const arrivalTime = nozzleArrivalTime(event, movementMs),
    start = event.before
  if (arrivalTime !== null && start) {
    const flood = clamp01((elapsed - arrivalTime) / 500)
    // The fill comes down over what the outlet holds by then, which a purge under way may already have flushed
    state = {
      ...state,
      nozzle_fill_fraction: flood,
      nozzle_fill_from:
        start.filament?.residual_mm > 0
          ? state.nozzle_outlet_color || start.nozzle_outlet_color || start.filament.retained_color
          : null,
    }
    if (start.tip_shapes?.[gate] === 'cone') state.cone_edge_opacity = 1 - flood
  }
  if (event.kind === 'movement' && event.before) {
    // A tip not recorded is nowhere, as its arithmetic gives
    const held = (s: SceneState) => (visualTip(s, gate) ?? NaN) - (s.tips[gate] ?? NaN)
    // Blend display corrections over the same accelerated travel as the move.
    // Recorded/model positions remain untouched for subsequent accounting.
    const before = event.before,
      after = event.settled_state || event.state
    const from = held(before)
    const to = held(after)
    const tips = [...state.tips]
    tips[gate] = (tips[gate] ?? NaN) + from + (to - from) * fraction
    state = { ...state, visual_tips: tips }
  }
  return { state, fraction }
}
// Whether playback stops on the step it has just played. One played alone onto the latest event of a stream
// carries on following it; only a pause holds it there. A recording has nothing after its end.
// The arrow keys step through the recording: left and up go back, right and down go on
export const ARROWS_BACK = ['ArrowLeft', 'ArrowUp'],
  ARROWS = [...ARROWS_BACK, 'ArrowRight', 'ArrowDown']
// Following the latest state there is nothing ahead to step to, but the arrow keys still step back from it
export const arrowKeySteps = (following: boolean, key: string) => !following || ARROWS_BACK.includes(key)
export const holdsAfterStep = ({
  stepping,
  held,
  offline,
  atEnd,
}: {
  stepping: boolean
  held: boolean
  offline: boolean
  atEnd: boolean
}) => (offline ? stepping || atEnd : stepping && (held || !atEnd))
