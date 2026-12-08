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

import { clamp01, short as sensorName } from './util.js'
import { td1Scanner } from '../scene/td1.js'

export function toolheadReferences(state) {
  const { nozzle, extruder_gears: gears } = state.layout || {}
  if (!Number.isFinite(nozzle)) return []
  const refs = [{ label: 'Nozzle', position: nozzle }]
  if (Number.isFinite(gears)) refs.push({ label: 'Extruder entry', position: gears })
  for (const cutter of state.cutters || []) {
    if (cutter.kind === 'toolhead') refs.push({ label: 'Blade', position: cutter.position })
  }
  for (const [name, sensor] of Object.entries(state.sensors || {})) {
    if (state.active_sensors && !state.active_sensors.includes(name)) continue
    const short = name.split(':').at(-1)
    if (!['extruder', 'toolhead'].includes(short)) continue
    if (Number.isFinite(sensor.position))
      refs.push({
        label: short === 'extruder' ? 'Extruder sensor' : 'Toolhead sensor',
        position: sensor.position,
        gap: short === 'extruder' && Number.isFinite(gears) ? gears - sensor.position : null,
      })
  }
  return refs.filter((r) => Number.isFinite(r.position)).map((r) => ({ ...r, distance: nozzle - r.position }))
}

export function coolingTubeMeasurements(state) {
  const unit = state.units?.indexOf(state.unit) ?? 0
  const params = state.configuration?.parameters?.[unit]
  const macro = params?.form_tip_macro?.trim().split(/\s+/)[0]
  const vars = state.configuration?.macros || {}
  if (!macro || !Number.isFinite(state.layout?.nozzle)) return null
  const get = (name) => vars[`macro:${macro}_VARS:${name}`] ?? vars[`macro:${macro}:${name}`]
  const position = get('cooling_tube_position'),
    length = get('cooling_tube_length')
  if (!Number.isFinite(position) || !Number.isFinite(length) || position < 0 || length <= 0) return null
  return { position, length, start: state.layout.nozzle - position, end: state.layout.nozzle - position - length }
}

export function dimensionParameter(state, label) {
  const parameters = {
    Bowden: 'calibrated_bowden_length',
    'Extruder entry': 'toolhead_extruder_to_nozzle',
    'Extruder sensor': 'toolhead_entry_to_extruder',
    'Extruder to entry': 'toolhead_entry_to_extruder',
    'Toolhead sensor': 'toolhead_sensor_to_nozzle',
    'Encoder offset': 'gate_endstop_to_encoder',
    'Gate parking': 'gate_parking_distance',
    'Preload parking': 'gate_preload_parking_distance',
    Residual: 'toolhead_residual_filament',
  }
  if (parameters[label]) return parameters[label]
  if (label === 'Blade position')
    return (
      ['macro:_MMU_SERVO_CUTTER_VARS:blade_pos'].find((key) => Object.hasOwn(state.configuration?.macros || {}, key)) ||
      null
    )
  const variable = {
    Blade: 'blade_pos',
    'Cooling tube': 'cooling_tube_position',
    'Cooling tube length': 'cooling_tube_length',
  }[label]
  if (!variable) return null
  const unit = state.units?.indexOf(state.unit) ?? 0
  const macro = state.configuration?.parameters?.[unit]?.form_tip_macro?.trim().split(/\s+/)[0]
  const vars = state.configuration?.macros || {}
  return (
    [`macro:${macro}_VARS:${variable}`, `macro:${macro}:${variable}`].find((key) => Object.hasOwn(vars, key)) || null
  )
}

// Keep the encoder parking reference through bookkeeping state changes. Fade
// its schematic offset along the Bowden so the toolhead landmarks stay exact.
export function encoderFilamentDistance(
  events,
  event,
  state,
  tip,
  pathDistance,
  encoderDistance,
  fallback = null,
  parkOffset = () => 18,
) {
  let anchor = null,
    encoderHome = false
  for (const item of events) {
    if (item.seq > event.seq) break
    const value = item.state
    if (value?.gate !== state.gate || value.unit !== state.unit) continue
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
  const anchorTip = anchor.tips[state.gate]
  const encoder = state.layout.mmu_encoder ?? 20
  const overshoot = Math.max(0, anchor.encoder_reference?.overshoot || 0)
  // Homed back at the encoder, or parked its parking distance before it, the encoder is where it is drawn: what is
  // short of it is on the way to the park, drawn on the scale that puts the park where its dimension ends
  const parking = state.encoder_reference?.parking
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
    end = pathDistance(state.layout.extruder_entry)
  const position = pathDistance(tip)
  const remaining = end > start ? Math.max(0, Math.min(1, (end - position) / (end - start))) : 0
  return position + (origin - start) * remaining
}

// The anchor a view with no events draws an encoder gate from: its filament unloaded and parked
export function parkedAnchor(state, parking = state.encoder_reference?.parking || 0) {
  const tips = []
  tips[state.gate] = (state.layout?.mmu_encoder ?? 20) + parking
  return { filament_pos: 0, tips, encoder_reference: state.encoder_reference }
}

// The parking distances to dimension, each from its own endstop: where an unload parks the filament, and where a
// preload leaves it if that is another place
export function parkingDimensions(state) {
  const a = state.encoder_reference,
    b = state.preload_reference
  const parameters = state.configuration?.parameters?.[state.units?.indexOf(state.unit) ?? 0] || {}
  const name = (endstop) =>
    String(endstop || '')
      .split(':')
      .at(-1)
      .replace(/_\d+$/, '')
  const dimensions = []
  if (a && Object.hasOwn(parameters, 'gate_parking_distance'))
    dimensions.push({ label: 'Gate parking', endstop: name(a.endstop), distance: a.parking, preload: false })
  if (
    a &&
    b &&
    Object.hasOwn(parameters, 'gate_preload_parking_distance') &&
    (name(b.endstop) !== name(a.endstop) || b.parking !== a.parking)
  )
    dimensions.push({ label: 'Preload parking', endstop: name(b.endstop), distance: b.parking, preload: true })
  return dimensions
}

// How far before the encoder a park is drawn: a nominal step for a short parking distance, more for a longer one,
// and never beyond `room`, the space the scene has between the encoder and the gears
export function encoderParkOffset(distance, room, nominal = 18) {
  return Math.max(0, Math.min(room, nominal + Math.max(0, room - nominal) * gateSpacingScale(distance)))
}

// Two parks measured from the encoder are drawn apart even where their distances would put them together: the
// shorter one is brought that much nearer the encoder. Offsets are how far before the encoder each is drawn
export function separatedPark(offset, distance, other, otherOffset, gap = 5) {
  if (!Number.isFinite(other) || other === distance || Math.abs(offset - otherOffset) >= gap) return offset
  return Math.abs(distance) < Math.abs(other) ? Math.max(0, otherOffset - gap) : offset
}

// Where a parking dimension ends, given the endstop's height and where the scene's scale puts the park. The gate is
// drawn schematically and can put a park on its endstop or on the wrong side of it: the dimension is then given a
// nominal length on the side its sign says, towards the Bowden (up) for a park past the endstop
export function parkingSpanEnd(endstopY, scaledY, distance, nominal = 8) {
  const way = Math.sign(distance),
    past = endstopY - scaledY
  if (!way) return endstopY
  return Math.sign(past) === way && Math.abs(past) >= 2 ? scaledY : endstopY - way * nominal
}

// A playing replay redraws the scene under the pointer, so nothing in it can be clicked: no link is offered then
// They select a runtime parameter, which a printer has as the simulator does
export const sceneLinksActive = ({ offline, connected, running }) => !offline && Boolean(connected) && !running

// Where along the path a parking dimension ends: where the scene's scale puts the park, or where the tip parked at that
// distance is drawn if sensor readings hold it somewhere else
export const parkedSpan = (position, tip, scaled, drawn) =>
  Number.isFinite(drawn) && Math.abs(tip - position) < 1e-6 ? drawn : scaled
// Where a dimension's two-line label goes when its own place is too near the label before it: clear of that one, on
// the side its dimension is on
export const clearLabelY = (labelY, previous, room = 26, step = 28) =>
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
}) => !feeding && !withdrawn && !empty && !absent && parked === (preload ? 'preload' : 'gate')
// Whether the gate's own sensors show there is no filament where its status says it is parked: an entry or exit
// sensor reading clear, other than the endstop the dimension is measured from, which a park before it leaves clear
export function filamentAbsent(sensors, endstop, gate) {
  return sensors.some((sensor) => {
    const name = String(sensor.name).split(':').at(-1)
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
export const sensorParkReach = (parking) => Math.sign(parking) * (8 + 24 * gateSpacingScale(parking))
// The same for a preload that homes on that sensor too but parks at its own distance: on the unload's side it is
// kept apart from the unload's park, nearer the sensor if it is the shorter. `unload` is how far that park is drawn
export function preloadReach(preloadParking, parking, unload = Math.abs(sensorParkReach(parking)), gap = 5) {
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
export function sharedParkReach(parking, preloadParking, room, gap = 5) {
  const both =
    Number.isFinite(preloadParking) &&
    preloadParking !== parking &&
    parking !== 0 &&
    Math.sign(preloadParking) === Math.sign(parking)
  const longest = Math.max(Math.abs(parking), both ? Math.abs(preloadParking) : 0)
  let unload = (room * Math.abs(parking)) / longest,
    preload = both ? (room * Math.abs(preloadParking)) / longest : null
  if (both && Math.abs(unload - preload) < gap) {
    if (unload < preload) unload = Math.max(0, preload - gap)
    else preload = Math.max(0, unload - gap)
  }
  return { unload, preload }
}

// Keep schematic parking and switch homing on the same continuous path.
export function switchFilamentDistance(
  tip,
  home,
  parking,
  entry,
  sensorDistance,
  pathDistance,
  encoder = null,
  parkedDistance = null,
  preload = null,
  gateEntry = null,
  preloadParking = null,
  preloadDistance = null,
) {
  const knots = [
    [home, sensorDistance],
    [entry, pathDistance(entry)],
  ]
  if (encoder && encoder.position !== home && encoder.position < entry) knots.push([encoder.position, encoder.distance])
  if (parking && home + parking < entry) {
    const parked = home + parking
    const both = Boolean(preloadParking) && preloadParking !== parking && home + preloadParking < entry
    // Left to place both on one side of the sensor, the longer is where it would be alone and the shorter in proportion
    const longer = Math.abs(preloadParking) > Math.abs(parking) ? preloadParking : parking
    const shared =
      both && parkedDistance === null && preloadDistance === null
        ? sharedParkReach(parking, preloadParking, Math.max(SHARED_PARK_ROOM, Math.abs(sensorParkReach(longer))))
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
    if (both) {
      knots.push([
        home + preloadParking,
        preloadDistance ??
          sensorDistance +
            (shared?.preload !== null && shared
              ? Math.sign(preloadParking) * shared.preload
              : preloadReach(preloadParking, parking, Math.abs(distance - sensorDistance))),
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
  return a[1] + ((b[1] - a[1]) * (pathDistance(tip) - pathDistance(a[0]))) / (pathDistance(b[0]) - pathDistance(a[0]))
}

// A unit that makes no bowden move homes its gates on the extruder sensor and parks back from it, in the gate's own
// branch: the park is drawn there, the sensor where it is, and the feed between them runs evenly along the path. A
// preload parked at another distance has its own place in the branch
export function directFeedDistance(
  tip,
  home,
  parking,
  entry,
  homeDistance,
  parkDistance,
  pathDistance,
  preloadParking = null,
  preloadDistance = null,
) {
  if (tip >= entry) return pathDistance(tip)
  const knots = [
    [home + parking, parkDistance],
    [home, homeDistance],
    [entry, pathDistance(entry)],
  ]
  if (
    Number.isFinite(preloadParking) &&
    preloadParking !== parking &&
    preloadParking < 0 &&
    Number.isFinite(preloadDistance)
  )
    knots.push([home + preloadParking, preloadDistance])
  knots.sort((a, b) => a[0] - b[0])
  if (tip <= knots[0][0]) return Math.max(0, knots[0][1] - (knots[0][0] - tip))
  const index = knots.findIndex(([position]) => position >= tip),
    [a, b] = [knots[index - 1], knots[index]]
  return a[1] + ((b[1] - a[1]) * (tip - a[0])) / (b[0] - a[0])
}

// Resolve the recorded endstop, never an arbitrary nearby exit sensor.
export function encoderReference(state, sensors) {
  const unit = state.units?.indexOf(state.unit) ?? 0
  const params = state.configuration?.parameters?.[unit] || {}
  const endstop = state.encoder_reference?.endstop ?? params.gate_homing_endstop
  const offset = state.encoder_reference?.offset ?? params.gate_endstop_to_encoder ?? 0
  const short = (name) => name.split(':').at(-1).replace(/^mmu_/, '')
  const target = short(endstop || '')
  if (!['exit', 'shared_exit', `exit_${state.gate}`].includes(target)) return null
  const sensor = sensors.find(
    ([name, value]) =>
      Number.isFinite(value.position) &&
      (short(name) === target || (target === 'exit' && short(name) === `exit_${state.gate}`)),
  )
  return sensor && Number.isFinite(offset) ? { name: sensor[0], offset } : null
}

function gateSpacingScale(distance) {
  return Number.isFinite(distance) ? clamp01((Math.abs(distance) - 25) / 75) : 0
}

// A merged selector's exit sensors are at A, and at B where a park measured back from them is long enough to need
// the room: an unload's or a preload's
const LONG_PARK = -25,
  APART = 10
const onGateExit = (reference) =>
  String(reference?.endstop || '')
    .split(':')
    .at(-1)
    .replace(/_\d+$/, '') === 'mmu_exit'
export const exitReference = (state) =>
  [state.encoder_reference, state.preload_reference].some(
    (reference) => onGateExit(reference) && reference.parking <= LONG_PARK,
  )
    ? 'B'
    : 'A'
// Which reference each device on a merged selector's path takes (`bowdenDescent`'s `refs`), for those it has. The
// shared exit and the encoder take C then D in the order the filament meets them where they are known to be `APART`
// or more; closer, or how far not known, they are the `near` pair; one alone is at C. A shared scanner is at T.
export function mergedDevicePositions(state, sensors) {
  const has = (names) => sensors.some(([name, d]) => Number.isFinite(d.position) && names.includes(sensorName(name)))
  const places = {}
  if (has(['mmu_exit', `mmu_exit_${state.gate}`])) places.exit = exitReference(state)
  const shared = has(['mmu_shared_exit']),
    encoder = Boolean(state.devices?.[`${state.unit}:encoder`])
  if (shared && encoder) {
    const reference = state.encoder_reference,
      known =
        String(reference?.endstop || '')
          .split(':')
          .at(-1) === 'mmu_shared_exit' && Number.isFinite(reference.offset)
    const encoderFirst = known && reference.offset < 0
    const [first, second] = known && Math.abs(reference.offset) >= APART ? ['C', 'D'] : ['near0', 'near1']
    places.sharedExit = encoderFirst ? second : first
    places.encoder = encoderFirst ? first : second
  } else if (shared) places.sharedExit = 'C'
  else if (encoder) places.encoder = 'C'
  if (td1Scanner(state, state.gate >= 0 ? state.gate : 0)?.shared) places.td1 = 'T'
  return places
}

// A linear selector: expand the ordered stack for long offsets, keeping every device below the curve. A scanner is
// not in it: it is at the top of the Bowden's straight run.
export function gateDevicePositions(state, sensors) {
  const hasExit = sensors.some(
    ([name, d]) => Number.isFinite(d.position) && ['mmu_exit', `mmu_exit_${state.gate}`].includes(sensorName(name)),
  )
  const hasShared = sensors.some(([name, d]) => Number.isFinite(d.position) && sensorName(name) === 'mmu_shared_exit')
  const devices = [...(hasExit ? ['exit'] : []), ...(hasShared ? ['sharedExit'] : [])]
  if (state.devices?.[`${state.unit}:encoder`]) {
    const reference = encoderReference(state, sensors)
    const target = reference?.name.split(':').at(-1) === 'mmu_shared_exit' ? 'sharedExit' : 'exit'
    const index = reference ? devices.indexOf(target) + (reference.offset < 0 ? 0 : 1) : 0
    devices.splice(index, 0, 'encoder')
  }
  // Allocate the unused straight section, rather than a fixed expansion per gap.
  const available = 100 - Math.max(0, devices.length - 1) * 32
  const extra = devices.map(() => 0)
  const reference = encoderReference(state, sensors)
  const params = state.configuration?.parameters?.[state.units?.indexOf(state.unit) ?? 0] || {}
  const endstop = state.encoder_reference?.endstop ?? params.gate_homing_endstop ?? ''
  const target = endstop.includes('shared_exit') ? 'sharedExit' : endstop.includes('exit') ? 'exit' : 'encoder'
  const homeIndex = devices.indexOf(target)
  // The home rises to make room for the longest park measured from it, a preload's included
  const name = (value) =>
      String(value || '')
        .split(':')
        .at(-1)
        .replace(/_\d+$/, ''),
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
export function lastEncoderReading(events, current, unit, live = null) {
  if (live) {
    const value = live.devices?.[`${unit}:encoder`]?.encoder_pos
    return Number.isFinite(value) ? value : null
  }
  const index = events.findIndex((event) => event === current || (current?.seq != null && event.seq === current.seq))
  for (let i = index; i >= 0; --i) {
    const event = events[i]
    const state = event.settled_state || event.state
    const value = state?.devices?.[`${unit}:encoder`]?.encoder_pos
    if (state?.unit === unit && Number.isFinite(value)) return value
  }
  return null
}
