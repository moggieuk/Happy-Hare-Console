/*
 * Happy Hare Console
 * Parking and dimensions
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where filament parks and how the scene's dimensions are placed: gate and encoder references, parking
 *       spans and the devices along a gate
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { clamp01, finite, short as sensorName } from './util.ts'
import { t } from './i18n.ts'
import { td1Scanner } from '../scene/td1.ts'
import type { ScannerState } from '../scene/td1.ts'
import type { Cutter, GateReference, Parameters, PathLayout } from './types.ts'

// What these read of a scene state
interface Configured {
  units?: string[]
  unit?: string
  configuration?: { parameters?: Record<number, Parameters>; macros?: Record<string, unknown> }
  layout?: Partial<PathLayout>
  filament?: { retracted_length?: number }
}
interface References {
  encoder_reference?: GateReference | null
  preload_reference?: GateReference | null
}
type Sensors = [string, { position: number | null }][]
// A place on the path: a filament position, and how far along the drawn path it is
interface Place {
  position: number
  distance: number
}
// What a dimension of the scene measures
export type Dimension =
  | 'nozzle'
  | 'bowden'
  | 'bowden-max'
  | 'extruder-entry'
  | 'extruder-sensor'
  | 'extruder-to-entry'
  | 'toolhead-sensor'
  | 'encoder-offset'
  | 'gate-parking'
  | 'preload-parking'
  | 'residual'
  | 'blade'
  | 'blade-position'
  | 'cut-length'
  | 'cooling-tube'
  | 'cooling-tube-length'
  | 'cut-fragment'
  | 'pushback'
interface Reference {
  kind: Dimension
  label: string
  position: number
  gap?: number | null
}
// The state a parked filament is measured from
interface Anchor {
  filament_pos: number
  tips: (number | undefined)[]
  encoder_reference?: GateReference
}
interface ParkEvent {
  seq: number
  kind?: string
  state?: Anchor & { gate?: number; unit?: string }
  encoder_rehome?: boolean
  telemetry?: { source?: string }
}

const unitIndex = (state: Configured) => state.units?.indexOf(state.unit ?? '') ?? 0
const endstopName = (endstop?: string | null) => sensorName(String(endstop || '')).replace(/_\d+$/, '')

export function toolheadReferences(state: {
  layout?: Partial<PathLayout>
  cutters?: Cutter[]
  sensors?: Record<string, { position: number | null }>
  active_sensors?: string[]
}) {
  const { nozzle, extruder_gears: gears } = state.layout || {}
  if (!finite(nozzle)) return []
  const refs: Reference[] = [{ kind: 'nozzle', label: t('Scene.Dimensions.Nozzle'), position: nozzle }]
  if (finite(gears)) refs.push({ kind: 'extruder-entry', label: t('Scene.Dimensions.ExtruderEntry'), position: gears })
  for (const cutter of state.cutters || []) {
    if (cutter.kind === 'toolhead')
      refs.push({ kind: 'blade', label: t('Scene.Dimensions.Blade'), position: cutter.position })
  }
  for (const [name, sensor] of Object.entries(state.sensors || {})) {
    if (state.active_sensors && !state.active_sensors.includes(name)) continue
    const short = sensorName(name)
    if (!['extruder', 'toolhead'].includes(short)) continue
    if (finite(sensor.position))
      refs.push({
        kind: short === 'extruder' ? 'extruder-sensor' : 'toolhead-sensor',
        label: short === 'extruder' ? t('Scene.Dimensions.ExtruderSensor') : t('Scene.Dimensions.ToolheadSensor'),
        position: sensor.position,
        gap: short === 'extruder' && finite(gears) ? gears - sensor.position : null,
      })
  }
  return refs.filter((r) => Number.isFinite(r.position)).map((r) => ({ ...r, distance: nozzle - r.position }))
}

// The tip macro's name and a reader of its variables, where it is the one named: what is measured from a macro's
// variables follows how Happy Hare's own macro moves the filament
function tipMacro(state: Configured, named: string) {
  const macro = state.configuration?.parameters?.[unitIndex(state)]?.form_tip_macro?.trim().split(/\s+/)[0]
  if (macro?.toUpperCase() !== named) return null
  const vars = state.configuration?.macros || {}
  return (name: string) => vars[`macro:${macro}_VARS:${name}`] ?? vars[`macro:${macro}:${name}`]
}

export function coolingTubeMeasurements(state: Configured) {
  const nozzle = state.layout?.nozzle
  const get = tipMacro(state, '_MMU_FORM_TIP')
  if (!get || !finite(nozzle)) return null
  const position = get('cooling_tube_position'),
    length = get('cooling_tube_length')
  if (!finite(position) || !finite(length) || position < 0 || length <= 0) return null
  return { position, length, start: nozzle - position, end: nozzle - position - length }
}

// How far the cut macro pushes the fragment on: no further than the filament was drawn back for the cut
export const cutPushback = (pushback: number, retract: number, drawnBack: number) =>
  Math.max(0, Math.min(pushback, retract - drawnBack))

// How a cut by the toolhead's blade moves the filament: how far it is drawn back from the nozzle, the fragment that
// leaves, and how far that is pushed on from the blade. As Happy Hare works it out, from the cut macro's variables
export function cutMeasurements(state: Configured) {
  const nozzle = state.layout?.nozzle
  const get = tipMacro(state, '_MMU_CUT_TIP')
  if (!get || !finite(nozzle)) return null
  const params = state.configuration?.parameters?.[unitIndex(state)] || {}
  const blade = get('blade_pos'),
    retract = get('retract_length'),
    push = get('pushback_length'),
    rip = get('rip_length'),
    gears = params.toolhead_extruder_to_nozzle
  if (!finite(blade) || !finite(retract) || !finite(push)) return null
  const before = Boolean(get('cutter_before_extruder')),
    ripped = finite(rip) ? rip : 0,
    residual = finite(params.toolhead_residual_filament) ? params.toolhead_residual_filament : 0,
    drawnBack = residual + (state.filament?.retracted_length || 0)
  // A blade past the gears that is set beyond them cuts nothing Happy Hare counts
  if (!before && finite(gears) && blade + ripped > gears) return null
  const fragment = blade - Math.max(retract, drawnBack)
  if (!(fragment > 0)) return null
  const pushback = cutPushback(push, retract, drawnBack)
  // The rip of a blade past the gears draws the filament back first, so that much of the push moves nothing
  const top = blade - (before ? pushback : Math.max(0, pushback - ripped))
  return {
    fragment,
    pushback,
    retract,
    nozzle,
    blade: nozzle - blade,
    // Where the retract that sets the fragment's length draws the filament's end back to
    drawn: nozzle - retract,
    // Where what is cut off comes to rest: its upper end, pushed on from the blade, and its lower end
    pushed: nozzle - top,
    rest: nozzle - top + fragment,
  }
}

export function dimensionParameter(state: Configured, dimension: Dimension) {
  const parameters: Partial<Record<Dimension, string>> = {
    bowden: 'calibrated_bowden_length',
    'bowden-max': 'bowden_homing_max',
    'extruder-entry': 'toolhead_extruder_to_nozzle',
    'extruder-sensor': 'toolhead_entry_to_extruder',
    'extruder-to-entry': 'toolhead_entry_to_extruder',
    'toolhead-sensor': 'toolhead_sensor_to_nozzle',
    'encoder-offset': 'gate_endstop_to_encoder',
    'gate-parking': 'gate_parking_distance',
    'preload-parking': 'gate_preload_parking_distance',
    residual: 'toolhead_residual_filament',
  }
  if (parameters[dimension]) return parameters[dimension]
  if (dimension === 'blade-position' || dimension === 'cut-length') {
    const key = `macro:_MMU_SERVO_CUTTER_VARS:${dimension === 'cut-length' ? 'cut_length' : 'blade_pos'}`
    return Object.hasOwn(state.configuration?.macros || {}, key) ? key : null
  }
  const variables: Partial<Record<Dimension, string>> = {
    blade: 'blade_pos',
    'cooling-tube': 'cooling_tube_position',
    'cooling-tube-length': 'cooling_tube_length',
    'cut-fragment': 'retract_length',
    pushback: 'pushback_length',
  }
  const variable = variables[dimension]
  if (!variable) return null
  const macro = state.configuration?.parameters?.[unitIndex(state)]?.form_tip_macro?.trim().split(/\s+/)[0]
  const vars = state.configuration?.macros || {}
  return (
    [`macro:${macro}_VARS:${variable}`, `macro:${macro}:${variable}`].find((key) => Object.hasOwn(vars, key)) || null
  )
}

// Keep the encoder parking reference through bookkeeping state changes. Fade
// its schematic offset along the Bowden so the toolhead landmarks stay exact.
export function encoderFilamentDistance(
  events: ParkEvent[],
  event: { seq: number },
  state: { gate: number; unit: string; layout: Partial<PathLayout>; encoder_reference?: GateReference },
  tip: number,
  pathDistance: (position: number) => number,
  encoderDistance: number,
  fallback: Anchor | null = null,
  parkOffset: (distance: number) => number = () => 18,
) {
  let anchor: Anchor | null = null,
    encoderHome = false
  for (const item of events) {
    if (item.seq > event.seq) break
    const value = item.state
    if (!value || value.gate !== state.gate || value.unit !== state.unit) continue
    if (item.encoder_rehome) {
      anchor = value
      encoderHome = true
      continue
    }
    if (item.kind === 'movement') continue
    const pos = value.filament_pos
    const manual = item.telemetry?.source === '_MMU_TEST'
    if (manual || item.kind === 'session' || item.kind === 'gate_changed' || (!anchor && [0, 1].includes(pos))) {
      anchor = [0, 1, 2].includes(pos) ? value : null
      encoderHome = false
    } else if (!anchor && pos === 2) anchor = value
  }
  anchor ??= fallback
  if (!anchor) return pathDistance(tip)
  // One not recorded draws nowhere, as its arithmetic gives
  const anchorTip = anchor.tips[state.gate] ?? NaN
  const encoder = state.layout.mmu_encoder ?? 20
  const overshoot = Math.max(0, anchor.encoder_reference?.overshoot || 0)
  // Homed back at the encoder, or parked its parking distance before it, the encoder is where it is drawn: what is
  // short of it is on the way to the park, drawn on the scale that puts the park where its dimension ends
  const parking = state.encoder_reference?.parking ?? NaN
  const parkedHome =
    !encoderHome && anchor.filament_pos === 0 && parking < 0 && Math.abs(anchorTip - (encoder + parking)) < 1e-6
  const homeTip = parkedHome ? encoder : anchorTip
  if (parkedHome) encoderHome = true
  if (encoderHome && parking < 0 && tip < encoder) {
    const reach = parkOffset(parking),
      short = (encoder - tip) / -parking
    return encoderDistance - (short <= 1 ? reach * short : reach + pathDistance(encoder + parking) - pathDistance(tip))
  }
  const origin =
    encoderDistance +
    (encoderHome
      ? pathDistance(homeTip) - pathDistance(encoder)
      : anchor.filament_pos === 0
        ? -parkOffset(anchorTip - encoder)
        : pathDistance(encoder + overshoot) - pathDistance(encoder))
  const start = pathDistance(homeTip),
    end = pathDistance(state.layout.extruder_entry ?? NaN)
  const position = pathDistance(tip)
  const remaining = end > start ? Math.max(0, Math.min(1, (end - position) / (end - start))) : 0
  return position + (origin - start) * remaining
}

// The anchor a view with no events draws an encoder gate from: its filament unloaded and parked
export function parkedAnchor(
  state: { gate: number; layout?: Partial<PathLayout>; encoder_reference?: GateReference },
  parking = state.encoder_reference?.parking || 0,
): Anchor {
  const tips: number[] = []
  tips[state.gate] = (state.layout?.mmu_encoder ?? 20) + parking
  return { filament_pos: 0, tips, encoder_reference: state.encoder_reference }
}

// The parking distances to dimension, each from its own endstop: where an unload parks the filament, and where a
// preload leaves it if that is another place
export function parkingDimensions(state: Configured & References) {
  const a = state.encoder_reference,
    b = state.preload_reference
  const parameters = state.configuration?.parameters?.[unitIndex(state)] || {}
  const name = endstopName
  const dimensions = []
  if (a && Object.hasOwn(parameters, 'gate_parking_distance'))
    dimensions.push({
      label: t('Scene.Dimensions.GateParking'),
      endstop: name(a.endstop),
      distance: a.parking,
      preload: false,
    })
  if (
    a &&
    b &&
    Object.hasOwn(parameters, 'gate_preload_parking_distance') &&
    (name(b.endstop) !== name(a.endstop) || b.parking !== a.parking)
  )
    dimensions.push({
      label: t('Scene.Dimensions.PreloadParking'),
      endstop: name(b.endstop),
      distance: b.parking,
      preload: true,
    })
  return dimensions
}

// How far before the encoder a park is drawn: a nominal step for a short parking distance, more for a longer one,
// and never beyond `room`, the space the scene has between the encoder and the gears
export function encoderParkOffset(distance: number, room: number, nominal = 18) {
  return Math.max(0, Math.min(room, nominal + Math.max(0, room - nominal) * gateSpacingScale(distance)))
}

// Two parks measured from the encoder are drawn apart even where their distances would put them together: the
// shorter one is brought that much nearer the encoder. Offsets are how far before the encoder each is drawn
export function separatedPark(
  offset: number,
  distance: number,
  other: number | null | undefined,
  otherOffset: number,
  gap = 5,
) {
  if (!finite(other) || other === distance || Math.abs(offset - otherOffset) >= gap) return offset
  return Math.abs(distance) < Math.abs(other) ? Math.max(0, otherOffset - gap) : offset
}

// Where a parking dimension ends, given the endstop's height and where the scene's scale puts the park. The gate is
// drawn schematically and can put a park on its endstop or on the wrong side of it: the dimension is then given a
// nominal length on the side its sign says, towards the Bowden (up) for a park past the endstop
export function parkingSpanEnd(endstopY: number, scaledY: number, distance: number, nominal = 8) {
  const way = Math.sign(distance),
    past = endstopY - scaledY
  if (!way) return endstopY
  return Math.sign(past) === way && Math.abs(past) >= 2 ? scaledY : endstopY - way * nominal
}

// A playing replay redraws the scene under the pointer, so nothing in it can be clicked: no link is offered then
// They select a runtime parameter, which a printer has as the simulator does
export const sceneLinksActive = ({
  offline,
  connected,
  running,
}: {
  offline?: boolean
  connected?: unknown
  running?: boolean
}) => !offline && Boolean(connected) && !running

// Where along the path a parking dimension ends: where the scene's scale puts the park, or where the tip parked at that
// distance is drawn if sensor readings hold it somewhere else
export const parkedSpan = (position: number, tip: number, scaled: number, drawn: number | null | undefined) =>
  finite(drawn) && Math.abs(tip - position) < 1e-6 ? drawn : scaled
// Where a dimension's label goes when its own place is too near the label before it: clear of that one, on
// the side its dimension is on
export const clearLabelY = (labelY: number, previous: number, room = 12, step = 13) =>
  Math.abs(labelY - previous) < room ? previous + (labelY < previous ? -step : step) : labelY
// Whether a dimension ends at the gate's tip: the filament is parked at that dimension's place. An empty gate has no
// filament, and its tip is drawn withdrawn to the spool, as is any gate's while the rack slides to it
export const dimensionFollowsTip = ({
  parked,
  preload,
  empty = false,
  absent = false,
  feeding = false,
  withdrawn = false,
}: {
  parked?: string | null
  preload?: boolean
  empty?: boolean
  absent?: boolean
  feeding?: boolean
  withdrawn?: boolean
}) => !feeding && !withdrawn && !empty && !absent && parked === (preload ? 'preload' : 'gate')
// Whether the gate's own sensors show there is no filament where its status says it is parked: an entry or exit
// sensor reading clear, other than the endstop the dimension is measured from, which a park before it leaves clear
export function filamentAbsent(
  sensors: { name: string; enabled?: boolean; assumed?: boolean; state?: boolean | null }[],
  endstop: string,
  gate: number,
) {
  return sensors.some((sensor) => {
    const name = sensorName(String(sensor.name))
    return (
      /^mmu_(?:entry|exit)(?:_\d+)?$/.test(name) &&
      ![endstop, `${endstop}_${gate}`].includes(name) &&
      (!/_\d+$/.test(name) || name.endsWith(`_${gate}`)) &&
      sensor.enabled !== false &&
      !sensor.assumed &&
      sensor.state === false
    )
  })
}

// How far from a gate sensor a park is drawn, past it for a positive parking distance and before it for a negative one
export const sensorParkReach = (parking: number) => Math.sign(parking) * (8 + 24 * gateSpacingScale(parking))
// The same for a preload that homes on that sensor too but parks at its own distance: on the unload's side it is
// kept apart from the unload's park, nearer the sensor if it is the shorter. `unload` is how far that park is drawn
export function preloadReach(
  preloadParking: number,
  parking: number,
  unload = Math.abs(sensorParkReach(parking)),
  gap = 5,
) {
  const way = Math.sign(preloadParking)
  let reach = Math.abs(sensorParkReach(preloadParking))
  if (way === Math.sign(parking))
    reach =
      Math.abs(preloadParking) < Math.abs(parking)
        ? Math.max(0, Math.min(reach, unload - gap))
        : Math.max(reach, unload + gap)
  return way * reach
}

// The least room two parks on one side of a sensor share, however short they are
export const SHARED_PARK_ROOM = 24
// How far from the sensor they both home on an unload and a preload park on the same side of it, where `room` is
// as far as a park is drawn: the longer is at that place and the shorter in proportion, the two kept `gap` apart.
// `preload` is null without a preload parking on that side at its own distance
export function sharedParkReach(parking: number, preloadParking: number | null | undefined, room: number, gap = 5) {
  const other =
    finite(preloadParking) &&
    preloadParking !== parking &&
    parking !== 0 &&
    Math.sign(preloadParking) === Math.sign(parking)
      ? Math.abs(preloadParking)
      : null
  const longest = Math.max(Math.abs(parking), other ?? 0)
  let unload = (room * Math.abs(parking)) / longest,
    preload = other === null ? null : (room * other) / longest
  if (preload !== null && Math.abs(unload - preload) < gap) {
    if (unload < preload) unload = Math.max(0, preload - gap)
    else preload = Math.max(0, unload - gap)
  }
  return { unload, preload }
}

// Keep schematic parking and switch homing on the same continuous path.
export function switchFilamentDistance(
  tip: number,
  home: number,
  parking: number | null | undefined,
  entry: number,
  sensorDistance: number,
  pathDistance: (position: number) => number,
  encoder: Place | null = null,
  parkedDistance: number | null = null,
  preload: (Place & { sensor?: Place | null }) | null = null,
  gateEntry: Place | null = null,
  preloadParking: number | null = null,
  preloadDistance: number | null = null,
) {
  const knots: [number, number][] = [
    [home, sensorDistance],
    [entry, pathDistance(entry)],
  ]
  if (encoder && encoder.position !== home && encoder.position < entry) knots.push([encoder.position, encoder.distance])
  if (parking && home + parking < entry) {
    const parked = home + parking
    const other = preloadParking && preloadParking !== parking && home + preloadParking < entry ? preloadParking : null
    // Left to place both on one side of the sensor, the longer is where it would be alone and the shorter in proportion
    const shared =
      other !== null && parkedDistance === null && preloadDistance === null
        ? sharedParkReach(
            parking,
            other,
            Math.max(
              SHARED_PARK_ROOM,
              Math.abs(sensorParkReach(Math.abs(other) > Math.abs(parking) ? other : parking)),
            ),
          )
        : null
    let distance =
      parkedDistance ?? sensorDistance + Math.sign(parking) * (shared?.unload ?? 8 + 24 * gateSpacingScale(parking))
    for (const [position, landmark] of knots) {
      if (parked < position) distance = Math.min(distance, landmark - 8)
      else if (parked > position) distance = Math.max(distance, landmark + 8)
      else distance = landmark
    }
    knots.push([parked, distance])
    // A preload that homes here too but parks at its own distance has its own place, apart from the unload's
    if (other !== null) {
      knots.push([
        home + other,
        preloadDistance ??
          sensorDistance +
            (shared && shared.preload !== null
              ? Math.sign(other) * shared.preload
              : preloadReach(other, parking, Math.abs(distance - sensorDistance))),
      ])
    }
  }
  // A preload on another sensor: known only to lie before every other place
  if (preload && knots.every(([position, landmark]) => preload.position < position && preload.distance < landmark)) {
    knots.push([preload.position, preload.distance])
    // The sensor it parked beyond is behind it, where that sensor is drawn: homing back off it ends there
    if (preload.sensor && preload.sensor.position < preload.position)
      knots.push([preload.sensor.position, Math.min(preload.sensor.distance, preload.distance - 8)])
  }
  // The gate's entry sensor, where it lies behind everything else: an eject homes back to it and ends there
  if (
    gateEntry &&
    knots.every(([position, landmark]) => gateEntry.position < position && gateEntry.distance < landmark)
  )
    knots.push([gateEntry.position, gateEntry.distance])
  // A parked tip can coincide with the encoder.
  for (let i = knots.length - 1; i > 0; i--) if (knots.slice(0, i).some((k) => k[0] === knots[i][0])) knots.splice(i, 1)
  knots.sort((a, b) => a[0] - b[0])
  if (tip >= entry) return pathDistance(tip)
  let index = knots.findIndex(([position]) => position >= tip)
  if (index <= 0) index = 1
  const [a, b] = [knots[index - 1], knots[index]]
  // The path map ends a way behind its zero: a position further back carries on at the rate it has there
  const rate = pathDistance(0) - pathDistance(-1)
  const along = (position: number) => (position < 0 ? pathDistance(0) + rate * position : pathDistance(position))
  return Math.max(0, a[1] + ((b[1] - a[1]) * (along(tip) - along(a[0]))) / (along(b[0]) - along(a[0])))
}

// A unit that makes no bowden move homes its gates on the extruder sensor and parks back from it, in the gate's own
// branch: the park is drawn there, the sensor where it is, and the feed between them runs evenly along the path. A
// preload parked at another distance has its own place in the branch
export function directFeedDistance(
  tip: number,
  home: number,
  parking: number,
  entry: number,
  homeDistance: number,
  parkDistance: number,
  pathDistance: (position: number) => number,
  preloadParking: number | null = null,
  preloadDistance: number | null = null,
) {
  if (tip >= entry) return pathDistance(tip)
  const knots: [number, number][] = [
    [home + parking, parkDistance],
    [home, homeDistance],
    [entry, pathDistance(entry)],
  ]
  if (finite(preloadParking) && preloadParking !== parking && preloadParking < 0 && finite(preloadDistance))
    knots.push([home + preloadParking, preloadDistance])
  knots.sort((a, b) => a[0] - b[0])
  if (tip <= knots[0][0]) return Math.max(0, knots[0][1] - (knots[0][0] - tip))
  const index = knots.findIndex(([position]) => position >= tip),
    [a, b] = [knots[index - 1], knots[index]]
  return a[1] + ((b[1] - a[1]) * (tip - a[0])) / (b[0] - a[0])
}

// Resolve the recorded endstop, never an arbitrary nearby exit sensor.
export function encoderReference(state: Configured & References & { gate: number }, sensors: Sensors) {
  const params = state.configuration?.parameters?.[unitIndex(state)] || {}
  const endstop = state.encoder_reference?.endstop ?? params.gate_homing_endstop
  const offset = state.encoder_reference?.offset ?? params.gate_endstop_to_encoder ?? 0
  const short = (name: string) => sensorName(name).replace(/^mmu_/, '')
  const target = short(endstop || '')
  if (!['exit', 'shared_exit', `exit_${state.gate}`].includes(target)) return null
  const sensor = sensors.find(
    ([name, value]) =>
      finite(value.position) && (short(name) === target || (target === 'exit' && short(name) === `exit_${state.gate}`)),
  )
  return sensor && finite(offset) ? { name: sensor[0], offset } : null
}

function gateSpacingScale(distance: number | null | undefined) {
  return finite(distance) ? clamp01((Math.abs(distance) - 25) / 75) : 0
}

// A merged selector's exit sensors are at A, and at B where a park measured back from them is long enough to need
// the room: an unload's or a preload's
const LONG_PARK = -25,
  APART = 10
export const exitReference = (state: References) =>
  [state.encoder_reference, state.preload_reference].some(
    (reference) => !!reference && endstopName(reference.endstop) === 'mmu_exit' && reference.parking <= LONG_PARK,
  )
    ? 'B'
    : 'A'
// Which reference each device on a merged selector's path takes (`bowdenDescent`'s `refs`), for those it has. The
// shared exit and the encoder take C then D in the order the filament meets them where they are known to be `APART`
// or more; closer, or how far not known, they are the `near` pair; one alone is at C. A shared scanner is at T.
type GateState = Configured & References & { gate: number; unit: string; devices?: Record<string, unknown> }
// The gates of a unit that each have an encoder of their own
export const gateEncoders = (state: Pick<GateState, 'unit' | 'devices'>) =>
  Object.entries(state.devices ?? {}).flatMap(([name, device]) =>
    name.startsWith(`${state.unit}:gate_encoder:`) ? ((device as { gates?: number[] }).gates ?? []) : [],
  )
export function mergedDevicePositions(state: GateState & ScannerState, sensors: Sensors) {
  const has = (names: string[]) => sensors.some(([name, d]) => finite(d.position) && names.includes(sensorName(name)))
  const places: Partial<Record<'exit' | 'sharedExit' | 'encoder' | 'td1', string>> = {}
  if (has(['mmu_exit', `mmu_exit_${state.gate}`])) places.exit = exitReference(state)
  // An encoder on each gate is on its gate's branch, not among the devices past the merge
  const shared = has(['mmu_shared_exit']),
    encoder = Boolean(state.devices?.[`${state.unit}:encoder`]) && !gateEncoders(state).length
  if (shared && encoder) {
    const reference = state.encoder_reference,
      recorded = reference?.offset,
      offset = sensorName(String(reference?.endstop || '')) === 'mmu_shared_exit' && finite(recorded) ? recorded : null
    const encoderFirst = offset !== null && offset < 0
    const [first, second] = offset !== null && Math.abs(offset) >= APART ? ['C', 'D'] : ['near0', 'near1']
    places.sharedExit = encoderFirst ? second : first
    places.encoder = encoderFirst ? first : second
  } else if (shared) places.sharedExit = 'C'
  else if (encoder) places.encoder = 'C'
  if (td1Scanner(state, state.gate >= 0 ? state.gate : 0)?.shared) places.td1 = 'T'
  return places
}

// A linear selector: expand the ordered stack for long offsets, keeping every device below the curve. A scanner is
// not in it: it is at the top of the Bowden's straight run.
export function gateDevicePositions(state: GateState, sensors: Sensors) {
  const hasExit = sensors.some(
    ([name, d]) => finite(d.position) && ['mmu_exit', `mmu_exit_${state.gate}`].includes(sensorName(name)),
  )
  const hasShared = sensors.some(([name, d]) => finite(d.position) && sensorName(name) === 'mmu_shared_exit')
  const devices = [...(hasExit ? ['exit'] : []), ...(hasShared ? ['sharedExit'] : [])]
  if (state.devices?.[`${state.unit}:encoder`]) {
    const reference = encoderReference(state, sensors)
    const target = reference && sensorName(reference.name) === 'mmu_shared_exit' ? 'sharedExit' : 'exit'
    const index = reference ? devices.indexOf(target) + (reference.offset < 0 ? 0 : 1) : 0
    devices.splice(index, 0, 'encoder')
  }
  // Allocate the unused straight section, rather than a fixed expansion per gap.
  const available = 100 - Math.max(0, devices.length - 1) * 32
  const extra = devices.map(() => 0)
  const reference = encoderReference(state, sensors)
  const params = state.configuration?.parameters?.[unitIndex(state)] || {}
  const endstop = state.encoder_reference?.endstop ?? params.gate_homing_endstop ?? ''
  const target = endstop.includes('shared_exit') ? 'sharedExit' : endstop.includes('exit') ? 'exit' : 'encoder'
  const homeIndex = devices.indexOf(target)
  // The home rises to make room for the longest park measured from it, a preload's included
  const name = endstopName,
    preload = state.preload_reference
  const parks = [
    state.encoder_reference?.parking ?? params.gate_parking_distance,
    ...(preload && name(preload.endstop) === name(endstop) ? [preload.parking] : []),
  ]
  if (homeIndex >= 0) extra[homeIndex] += available * Math.max(...parks.map(gateSpacingScale))
  if (reference && devices.includes('encoder')) {
    const refDevice = reference.name.includes('shared_exit') ? 'sharedExit' : 'exit'
    extra[Math.max(devices.indexOf(refDevice), devices.indexOf('encoder'))] +=
      available * gateSpacingScale(reference.offset)
  }
  const total = extra.reduce((sum, value) => sum + value, 0)
  const scale = total ? Math.min(1, available / total) : 1
  let y = 260
  return Object.fromEntries(
    devices.map((device, index) => {
      y -= (index ? 32 : 0) + extra[index] * scale
      return [device, y]
    }),
  )
}

// A status subscription has no events to look back through: `live` is its current state, which holds the reading
interface Measured {
  unit?: string
  devices?: Record<string, object | undefined>
}
function encoderPosition(state: Measured | null | undefined, unit: string) {
  const device = state?.devices?.[`${unit}:encoder`]
  const value = device && 'encoder_pos' in device ? device.encoder_pos : undefined
  return finite(value) ? value : null
}
export function lastEncoderReading(
  events: { seq?: number; state?: Measured; settled_state?: Measured }[],
  current: { seq?: number } | null | undefined,
  unit: string,
  live: Measured | null = null,
) {
  if (live) return encoderPosition(live, unit)
  const index = events.findIndex((event) => event === current || (current?.seq != null && event.seq === current.seq))
  for (let i = index; i >= 0; --i) {
    const event = events[i]
    const state = event.settled_state || event.state
    const value = encoderPosition(state, unit)
    if (state?.unit === unit && value !== null) return value
  }
  return null
}
