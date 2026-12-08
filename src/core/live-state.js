/*
 * Happy Hare Console
 * Live scene state
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Turn the status a subscription reports into the state the scene draws
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { SceneModel, noteFilamentPos } from './scene-state.js'
import { BYPASS } from './bypass.js'
import { liveMachine, qualifySensors } from './live-config.js'
import { short as sensorName, DEFAULT_COLOR, clamp } from './util.js'
import { duration, playbackFrame } from './playback-timing.js'
import { purgeColor, purgeOutletColor } from './purge.js'
import { gateTransition, gateTransitionMs, gateTransitionFrame, withGate } from './filament-motion.js'
import { resolveTip } from './live-tip.js'
const clone = (value) => structuredClone(value)
const rgb = (value) =>
  Array.isArray(value)
    ? value
        .slice(0, 3)
        .map((v) =>
          Math.round(v * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : String(value || DEFAULT_COLOR)
        .replace(/^#/, '')
        .slice(0, 6)

// Moonraker replaces individual status fields, including dictionary-valued fields.
// Keep one current snapshot, never a history of subscription messages.
// Where a sync-feedback buffer is, from its tension end (-1) to its compression end (1)
const bufferReading = (buffer, sensors) =>
  buffer.proportional && Number.isFinite(buffer.value)
    ? Math.max(-1, Math.min(1, buffer.value))
    : sensors[`${buffer.name}:filament_compression`]?.triggered
      ? 1
      : sensors[`${buffer.name}:filament_tension`]?.triggered
        ? -1
        : 0
export class LiveState {
  constructor() {
    this.objects = {}
    this.eventtime = -Infinity
    this.tip = null
    this.unloaded = new Set()
    this.past = new Set()
    this.formed = new Set()
    this.purge = newPurge()
  }
  accept(delta, eventtime = 0) {
    if (eventtime < this.eventtime) return null
    this.eventtime = eventtime
    for (const [name, fields] of Object.entries(delta)) this.objects[name] = { ...this.objects[name], ...clone(fields) }
    return this.snapshot()
  }
  // What a tip is resolved against: where it was last put, the gates seen unloading, and those cut square at the MMU
  memory() {
    return {
      tip: this.tip && { ...this.tip },
      unloaded: [...this.unloaded],
      past: [...this.past],
      formed: [...this.formed],
      purge: { ...this.purge },
    }
  }
  restore(memory) {
    this.tip = memory?.tip || null
    this.unloaded = new Set(memory?.unloaded || [])
    this.past = new Set(memory?.past || [])
    this.formed = new Set(memory?.formed || [])
    this.purge = { ...newPurge(), ...memory?.purge }
  }
  // Startup facts carry no time of their own, so they must not be ordered against status updates
  seed(objects) {
    Object.assign(this.objects, clone(objects))
  }
  snapshot() {
    const status = this.objects.mmu,
      machine = liveMachine(this.objects)
    if (!status || !machine) return null
    // The gate is reported before the unit it belongs to, so the unit is taken from the gate
    const names = Object.keys(machine.units),
      unitName =
        names.find((name) => machine.units[name].gates?.includes(status.gate)) || names[status.unit] || names[0]
    if (!unitName) return null
    const sensors = qualifySensors(
      status.sensors,
      unitName,
      status.gate,
      machine.units[unitName].buffer?.name,
      machine.units[unitName].toolhead.name,
    )
    machine.units[unitName].sensors = Object.keys(sensors)
    const m = {
      ...clone(status),
      unit: unitName,
      sensors,
      active_sensors: Object.keys(sensors),
      // A gate with no colour is the default grey, not the black its RGB triple says
      gate_color: (status.gate_color_rgb || status.gate_color || []).map((value, gate) =>
        status.gate_color?.[gate] === '' ? DEFAULT_COLOR : rgb(value),
      ),
      // The colour as text carries a translucent filament's alpha; the RGB triple does not
      gate_color_alpha: (status.gate_color || []).map(
        (value) => /^#?[0-9a-f]{8}$/i.exec(String(value))?.[0].slice(-2) || '',
      ),
      drive_motors: { gear: ['gear'], extruder: ['extruder'] },
      sync_mode: Number.isFinite(status.sync_mode) ? status.sync_mode : status.sync_drive ? 3 : 0,
    }
    while (m.gate_color.length < machine.num_gates) m.gate_color.push(DEFAULT_COLOR)
    const macros = {}
    for (const [name, object] of Object.entries(this.objects))
      if (name.startsWith('gcode_macro ')) macros[name.slice(12)] = clone(object)
    // As Happy Hare finds it: the park macro's own retraction, else _MMU_PARK's
    const retracted =
      [machine.park_macro, '_MMU_PARK']
        .map(
          (name) =>
            Object.entries(macros).find(([macro]) => macro.toLowerCase() === String(name).toLowerCase())?.[1]
              ?.retracted_length,
        )
        .find(Number.isFinite) || 0
    // Happy Hare forgets a cut fragment once the filament is loaded, before the purge that pushes it out
    let kept = 0
    for (const u of Object.values(machine.units)) {
      const ext = this.objects[`mmu_extruder ${u.extruder.name}`] || (u === machine.units[unitName] ? status : {})
      Object.assign(
        u.extruder,
        ext,
        {
          filament_remaining_color: rgb(ext.filament_remaining_color),
          target_temperature: this.objects[u.extruder.name]?.target,
        },
        u === machine.units[unitName] ? { retracted_length: retracted } : {},
      )
      if (
        u === machine.units[unitName] &&
        status.filament_pos === 10 &&
        !(ext.filament_cut_fragment > 0) &&
        this.purge.fragment > 0
      )
        u.extruder.filament_cut_fragment = kept = this.purge.fragment
      if (u.encoder) {
        u.encoder.status = this.objects[`mmu_encoder ${u.encoder.name}`] || {}
        u.encoder.distance = u.encoder.status.encoder_pos ?? 0
      }
      if (u.buffer) u.buffer.value = this.objects[`${u.buffer.name}:filament_proportional`]?.value ?? null
      u.espooler = {
        operations: Object.fromEntries(
          u.gates.map((g) => [
            g,
            {
              direction: status.espooler?.[g] || 'stopped',
              output_power: ['assist', 'rewind'].includes(status.espooler?.[g]) ? 1 : 0,
            },
          ]),
        ),
      }
    }
    const model = new SceneModel()
    if (!this.tip || (this.tip.unit === unitName && this.tip.gate === m.gate))
      noteFilamentPos(this, m.gate, this.tip?.pos, m.filament_pos)
    model.unloaded = this.unloaded
    model.facts = { printer: { mmu: m, mmu_machine: machine }, macros }
    model.tips = Array(machine.num_gates).fill(-20)
    // A unit with a cutter leaves every filament cut square: only one that has been to the nozzle since has a formed
    // tip, once it leaves
    if (m.gate >= 0 && m.filament_pos === 10) this.formed.add(m.gate)
    const formsTip = !machine.form_tip_macro?.toLowerCase().includes('cut')
    model.shapes = model.tips.map((_, g) =>
      formsTip && (!machine.mmu_cutter || (this.formed.has(g) && !(g === m.gate && m.filament_pos === 10)))
        ? 'cone'
        : 'square',
    )
    model.hairLengths = model.tips.map(() => 15)
    let s = model.snapshot()
    for (const g of s.unit_gates) model.tips[g] = model.logicalTip({ ...s, gate: g }, 0, true)
    let warnings = [],
      followed = false
    if (m.gate >= 0) {
      // A loaded filament parked with a retraction has left its melt in the nozzle, as a replayed retract shows it
      const parked = retracted > 0 ? s.layout.nozzle - s.filament.residual_mm - retracted : null
      if (parked !== null && m.filament_pos === 10) model.shapes[m.gate] = 'cone'
      // A cut leaves the filament's end at the blade
      const blade = s.cutters.find((cutter) => cutter.kind === 'toolhead' && !cutter.before_extruder)?.position
      this.purge = purged(
        this.purge,
        status,
        retracted,
        s.filament.retained_color,
        s.filament.fragment_mm,
        s.filament.incoming_color,
      )
      // A load stops short of the melt left in the nozzle, and of a fragment behind it: the purge is what pushes
      // the filament through them
      const pushed = this.purge.loaded === null ? Infinity : this.purge.extruded - this.purge.loaded
      const melt = Math.max(0, s.filament.residual_mm + kept - pushed)
      const fragment = kept && model.fragments[s.filament.extruder]
      if (fragment) {
        Object.assign(fragment, {
          start: Math.min(s.layout.nozzle, fragment.start + pushed),
          end: Math.min(s.layout.nozzle, fragment.end + pushed),
          color: this.purge.old,
        })
        if (fragment.start >= fragment.end) delete model.fragments[s.filament.extruder]
      }
      // An uncalibrated Bowden is drawn at a nominal length, which the position cannot be placed along
      const calibrated = machine.units[unitName].bowden_lengths[m.gate] > 0
      // With no bowden move the park is a known distance back from the extruder sensor, which places it as well
      const directFeed = Boolean(s.no_bowden_move)
      // An encoder that has turned since the last update has the filament in it
      const reading = this.objects[`mmu_encoder ${machine.units[unitName].encoder?.name}`]?.encoder_pos
      const turning = Number.isFinite(reading) && Number.isFinite(this.encoderPos) && reading !== this.encoderPos
      this.encoderPos = reading
      // What a sync-feedback buffer holds beyond its tension end
      const sprung = machine.units[unitName].buffer
      const bufferSlack = sprung
        ? ((bufferReading(sprung, m.sensors) + 1) * Math.min(sprung.buffer_range, sprung.buffer_maxrange)) / 2
        : 0
      const resolved = resolveTip(
        this.tip,
        status,
        s,
        (pos) =>
          pos === 10
            ? (parked ?? s.layout.nozzle - melt)
            : pos === 9 && Number.isFinite(blade)
              ? blade
              : model.logicalTip(s, pos, true),
        s.layout.extruder_gears - (calibrated ? machine.units[unitName].bowden_lengths[m.gate] : 700),
        {
          calibrated: calibrated || directFeed,
          directFeed,
          bufferSlack,
          encoder: turning ? s.layout.mmu_encoder : undefined,
          nozzle: s.layout.nozzle,
          mmuBlade: s.cutters.find((cutter) => cutter.kind === 'mmu')?.blade,
        },
      )
      this.tip = resolved.memory
      if (resolved.trimmed) {
        this.formed.delete(m.gate)
        model.shapes[m.gate] = 'square'
      }
      model.tips[m.gate] = resolved.tip
      // A cut leaves its fragment at the blade and pushes it on by the pushback: there it stays until the next
      // filament pushes it up to the melt
      const left = !kept && model.fragments[s.filament.extruder]
      const cutVars = macros[machine.form_tip_macro + '_VARS'] || macros[machine.form_tip_macro] || {}
      if (
        left &&
        Number.isFinite(blade) &&
        Number.isFinite(cutVars.pushback_length) &&
        Number.isFinite(cutVars.retract_length)
      ) {
        const pushback = Math.max(
          0,
          Math.min(cutVars.pushback_length, cutVars.retract_length - s.filament.residual_mm - retracted),
        )
        const start = Math.min(left.start, Math.max(blade + pushback, resolved.tip)),
          length = left.end - left.start
        Object.assign(left, { start, end: start + length })
      }
      warnings = resolved.warnings
      followed = Boolean(resolved.memory.frame)
      const hotend = model.hotends[s.filament.extruder]
      hotend.extruded = this.purge.extruded
      hotend.base = this.purge.base
      if (hotend.plan) {
        // A filament that is not loaded has purged nothing: the nozzle holds what was left in it
        Object.assign(hotend.plan, {
          start_mm: Math.max(this.purge.start, this.purge.loaded ?? -Infinity),
          old_color: this.purge.old,
        })
        // Purged through, as Happy Hare reports it: the melt is the new colour, and the outlet fades from where the count got to
        if (this.purge.flushed)
          hotend.plan.start_mm = Math.min(hotend.plan.start_mm, hotend.extruded - hotend.plan.retained_mm)
        hotend.nozzle = purgeColor({ purge_transition: hotend.plan }, hotend.extruded)
        // Pushed right through, the filament has reached the nozzle's outlet. That keeps the fade to what was there
        // until it is flushed or another filament is chosen, through an unload and a load of the same one
        const incoming = s.filament.incoming_color,
          reached = this.purge.loaded + hotend.plan.retained_mm
        if (
          this.purge.loaded !== null &&
          hotend.extruded >= reached &&
          (this.purge.outletFor !== incoming || this.purge.outletAt !== reached)
        )
          Object.assign(this.purge, { outletFor: incoming, outletAt: reached, outletOld: hotend.plan.old_color })
        if (this.purge.outletFor !== incoming) this.purge.outletFor = null
        else
          Object.assign(hotend.plan, {
            nozzle_arrival_mm: this.purge.outletAt,
            old_color: this.purge.outletOld,
            start_mm: Math.min(hotend.plan.start_mm, this.purge.outletAt - hotend.plan.retained_mm),
          })
      }
    } else {
      this.tip = null
      // No position is followed for the bypass: its filament is placed by the state Happy Hare reports
      if (m.gate === BYPASS) {
        const slot = machine.num_gates
        model.tips[slot] = model.logicalTip({ ...s, gate: slot, bypass_gate: slot }, m.filament_pos, true)
      }
    }
    // Buffer position is reported state, never a result of integrating motor travel.
    model.bufferPositions = {}
    const buffer = machine.units[unitName].buffer
    if (buffer && m.gate >= 0 && model.tips[m.gate] >= 0) {
      const center = buffer.buffer_maxrange / 2,
        half = Math.min(buffer.buffer_range, buffer.buffer_maxrange) / 2
      model.bufferPositions[m.gate] = center + bufferReading(buffer, m.sensors) * half
    }
    s = model.snapshot()
    // A released MMU grip does not invalidate a directly reported buffer position.
    if (buffer?.proportional && Number.isFinite(buffer.value)) {
      const d = s.devices[`${unitName}:buffer`]
      d.travel =
        d.displacement =
        d.modeled_displacement =
          buffer.buffer_maxrange / 2 +
          (Math.max(-1, Math.min(1, buffer.value)) * Math.min(buffer.buffer_range, buffer.buffer_maxrange)) / 2
      d.excess = 0
    }
    s.homing = clone(status.homing || null)
    const touch = Object.keys(s.sensors).find((n) => n.endsWith(':mmu_gear_touch'))
    if (touch && s.homing)
      s.homing.endstops = s.homing.endstops.map((n) => (sensorName(n).startsWith('mmu_gear_touch') ? touch : n))
    s.bowden_progress = status.bowden_progress
    s.action = status.action
    s.num_toolchanges = status.num_toolchanges
    s.next_tool = status.next_tool
    s.filament_position = status.filament_position
    s.filament_position_live = status.filament_position_live
    s.tip_resolved = true
    s.tip_followed = followed
    s.live_warnings = warnings
    return s
  }
}

// What has come out of the nozzle, in mm of filament: Happy Hare reports that it is purging and the volume it
// suggests, not the extrusion itself. The live position counts it; a status without one is taken to be purging the
// suggested volume from the second update of a purge. The pile falls when the
// filament is retracted to park, or leaves. Happy Hare reports the loaded filament as what remains in the nozzle before
// it has purged, so the colour that was there is kept until the filament leaves, or a print carries on without a purge.
// Status is sampled, so a purge's first and last movement fall between updates: it is measured from where the load
// was commanded to end, and a park retraction already made by the update that ends it is added back.
const round = (mm) => Math.round(mm * 1e4) / 1e4
const FILAMENT_AREA = Math.PI * (1.75 / 2) ** 2
const newPurge = () => ({
  extruded: 0,
  base: 0,
  start: 0,
  active: false,
  from: 0,
  amount: 0,
  position: null,
  commanded: null,
  origin: null,
  old: null,
  loaded: null,
  fragment: 0,
})
const START_MM = 10
const RESET_MM = 25
export function purged(memory, status, retracted = 0, remaining = null, fragment = 0, incoming = null) {
  const p = { ...memory },
    purging = status.action === 'Purging'
  const position = Number.isFinite(status.filament_position_live) ? status.filament_position_live : null
  const commanded = Number.isFinite(status.filament_position) ? status.filament_position : null
  if (purging && !p.active) {
    const before =
      position !== null && Number.isFinite(p.commanded) && p.commanded <= position && position - p.commanded < START_MM
        ? p.commanded
        : position
    Object.assign(p, { active: true, from: p.extruded, start: p.extruded, base: p.extruded, amount: 0, origin: before })
  }
  // Only the furthest the filament has been fed counts: a purge retracts and primes again as it goes
  let reached = position
  if (p.active && !purging && position !== null && position < p.position) reached = (commanded ?? position) + retracted
  if (p.active && reached !== null && p.origin !== null)
    p.extruded = Math.max(p.extruded, round(p.from + reached - p.origin))
  if (purging) p.amount = Math.max(p.amount, (Number(status.toolchange_purge_volume) || 0) / FILAMENT_AREA)
  if (p.active && p.origin === null && (!purging || memory.active) && p.extruded === p.from)
    p.extruded = p.from + p.amount
  if (!purging) {
    p.active = false
    if (status.filament_pos !== 10 || retracted > 0) p.base = p.extruded
  }
  const printed = !purging && p.extruded === p.base && status.print_state === 'printing' && status.action === 'Idle'
  // Happy Hare names the loaded filament as what remains once it has purged it through: the melt is then that
  // colour, however much of the purge was counted
  if (status.filament_pos !== 10) p.flushed = false
  else if (
    memory.seenPos === 10 &&
    memory.seenRemaining &&
    memory.seenRemaining !== remaining &&
    remaining === incoming
  )
    p.flushed = true
  p.seenPos = status.filament_pos
  p.seenRemaining = remaining
  if (status.filament_pos !== 10 || printed || !p.old) p.old = remaining
  if (status.filament_pos !== 10) {
    p.loaded = p.extruded
    p.fragment = fragment
  } else if (printed) {
    p.loaded = null
    p.fragment = 0
  }
  p.position = position
  if (!purging) p.commanded = commanded
  return p
}

// The sensor a homing move that has just ended was found at, and which way it was homing
export function homedSensor(previous, next) {
  if (!previous?.homing || next.homing) return null
  const sensor = previous.homing.endstops.find((n) => next.sensors[n]?.state === previous.homing.triggered)
  return sensor ? { sensor, reverse: !previous.homing.triggered } : null
}
// Klipper resends a whole dictionary field when one value in it changes; the encoder's own object sends just that value
export const liveMmuFields = (mmu) => Object.keys(mmu || {}).filter((field) => field !== 'encoder')
export const gateChanged = (from, to) => Boolean(from) && from.gate >= 0 && to.gate >= 0 && from.gate !== to.gate
// What has come out between two states: a count that starts again, as after a reconnect, has put nothing back
const emitted = (from, to) => Math.max(0, (to.extruded_mm || 0) - (from.extruded_mm || 0))
const dropped = (from, to) => (to.purge_base_mm || 0) > (from.purge_base_mm || 0)
const DROP_MS = 650,
  purgeMs = (from, to) => Math.min(4000, emitted(from, to) * 400)
const sameGate = (from, to) => Boolean(from) && from.unit === to.unit && from.gate === to.gate && to.gate >= 0
// How long a purge takes to come out and its pile to fall
export const purgeDuration = (from, to) =>
  sameGate(from, to) ? purgeMs(from, to) + (dropped(from, to) ? DROP_MS : 0) : 0
// Status has no eject or preload to report, only the gate map they leave. One edited by hand leaves the same, so
// only a change that comes with the filament being worked on plays: a homing move or an action under way, or the tip moved
const working = (from, to, gate) =>
  Boolean(from.homing) || (Boolean(from.action) && from.action !== 'Idle') || from.tips?.[gate] !== to.tips?.[gate]
export function liveTransition(from, to) {
  const transition = gateTransition(from, to)
  return transition && working(from, to, transition.gate) ? transition : null
}
const PARK_MS = 300
// A gate is only left with its filament parked: the update that would have shown it arrive is the one that changes gate
function leftParked(from, to) {
  const park = to.tips?.[from.gate],
    tip = from.tips?.[from.gate]
  if (
    from.unit !== to.unit ||
    ![0, 1, 2].includes(from.filament_pos) ||
    !Number.isFinite(park) ||
    !Number.isFinite(tip) ||
    Math.abs(park - tip) < 0.05
  )
    return null
  return { ...from, tips: from.tips.map((t, g) => (g === from.gate ? park : t)) }
}
const gateChangeMs = (from, to) =>
  duration({ kind: 'gate_changed', before: from, state: to }) + (leftParked(from, to) ? PARK_MS : 0)
function gateChangeFrame(from, to, fraction) {
  const parked = leftParked(from, to),
    event = { kind: 'gate_changed', before: parked || from, state: to },
    ms = duration(event)
  const at = fraction * (ms + (parked ? PARK_MS : 0)) - (parked ? PARK_MS : 0)
  if (at < 0)
    return {
      ...from,
      tips: from.tips.map((t, g) => (g === from.gate ? parked.tips[g] + ((t - parked.tips[g]) * -at) / PARK_MS : t)),
    }
  // Played as telemetry plays it: retract, fade out, slide, fade in, advance
  return playbackFrame(event, at, ms).state
}
// A gate ejected or preloaded and a gate change in one: each plays in full, the transition at the gate it
// happened at. One at the gate arrived at follows the change; any other is over before the gate is left.
function gateChangeWithTransition(from, to, transition, fraction) {
  const change = gateChangeMs(from, to),
    tail = gateTransitionMs(transition),
    at = fraction * (change + tail)
  if (transition.gate === to.gate) {
    const arrived = withGate(to, from, transition.gate)
    return at < change
      ? gateChangeFrame(from, arrived, at / change)
      : gateTransitionFrame(transition, arrived, to, (at - change) / tail)
  }
  const leaving = withGate(from, to, transition.gate)
  return at < tail
    ? gateTransitionFrame(transition, from, leaving, at / tail)
    : gateChangeFrame(leaving, to, (at - tail) / change)
}
// As long as the updates are apart, so a steady stream reads as one movement; a long step is a quick sweep
export function liveDuration(from, to, interval = 0) {
  if (gateChanged(from, to))
    return gateChangeMs(from, to) + (liveTransition(from, to) ? gateTransitionMs(liveTransition(from, to)) : 0)
  // A filament ejected or preloaded, as the gate map shows it, plays as it does from telemetry
  if (liveTransition(from, to)) return gateTransitionMs(liveTransition(from, to))
  const distance = sameGate(from, to) ? Math.abs(to.tips[to.gate] - from.tips[to.gate]) || 0 : 0
  // A purge reported only once it is over is drawn coming out, and a pile is given time to fall
  const purge = purgeDuration(from, to)
  return Math.max(clamp(interval * 1.2, 300, 1200), Math.min(1500, distance * 3), purge)
}
// An update that moves nothing must not restart the movement under way
export const liveSteady = (target, next) =>
  sameGate(target, next) &&
  target.tips[next.gate] === next.tips[next.gate] &&
  !liveTransition(target, next) &&
  emitted(target, next) === 0 &&
  !dropped(target, next) &&
  Object.entries(next.devices).every(([name, d]) => target.devices[name]?.travel === d.travel)
// The frame that reaches the target is drawn once, however late it comes
export function liveProgress(elapsed, total, settled) {
  const fraction = Math.min(1, elapsed / total)
  return { fraction, draw: !settled, settled: fraction >= 1 }
}

// Cosmetic smoothing only: the target always comes from subscribed state.
export function liveFrame(from, to, fraction) {
  if (!from || fraction >= 1) return to
  const transition = liveTransition(from, to)
  if (gateChanged(from, to))
    return transition
      ? gateChangeWithTransition(from, to, transition, Math.max(0, fraction))
      : gateChangeFrame(from, to, fraction)
  if (transition) return gateTransitionFrame(transition, from, to, Math.max(0, fraction))
  const f = Math.max(0, fraction),
    s = { ...to, tips: [...to.tips], devices: clone(to.devices) }
  // The reported position gets there as the frame does, so it rests while nothing moves. A step far beyond what
  // the tip moved is Happy Hare re-setting the position, which is not travel
  const reported = to.filament_position_live - from.filament_position_live,
    drawn = to.gate >= 0 ? to.tips[to.gate] - from.tips?.[to.gate] || 0 : 0
  if (Number.isFinite(reported) && Math.abs(reported) <= Math.abs(drawn) + RESET_MM)
    s.filament_position_live = from.filament_position_live + reported * f
  if (from.unit === to.unit && from.gate === to.gate && to.gate >= 0) {
    // Before anything moves the tip is still the shape it was
    if (!f && from.tip_shapes) s.tip_shapes = from.tip_shapes
    // What is still coming out is drawn before the retraction that lets the pile fall
    const out = dropped(from, to) ? purgeMs(from, to) / (purgeMs(from, to) + DROP_MS) : 1,
      fall = out < 1 ? Math.max(0, (f - out) / (1 - out)) : 0
    s.tips[to.gate] = from.tips[to.gate] + (to.tips[to.gate] - from.tips[to.gate]) * (dropped(from, to) ? fall : f)
    s.motors = Object.fromEntries(
      Object.entries(to.motors).map(([n, v]) => [n, (from.motors[n] || 0) + (v - (from.motors[n] || 0)) * f]),
    )
    if (emitted(from, to) || dropped(from, to)) {
      // A tip still on its way to what the nozzle holds pushes nothing out until it gets there
      const travel = to.tips[to.gate] - from.tips[to.gate]
      const lead =
        !dropped(from, to) && !from.retained_segment && travel > emitted(from, to) ? 1 - emitted(from, to) / travel : 0
      s.extruded_mm =
        (from.extruded_mm || 0) +
        emitted(from, to) * (lead ? Math.max(0, (f - lead) / (1 - lead)) : out ? Math.min(1, f / out) : 1)
      if (dropped(from, to)) {
        s.purge_base_mm = from.purge_base_mm || 0
        s.purge_drop = fall
      }
      const segment = from.retained_segment
      if (segment && emitted(from, to)) {
        // A fragment ahead of the filament is pushed out by it, as a replayed purge shows
        const push = Math.max(0, s.tips[to.gate] - Math.max(from.tips[to.gate], segment.start)),
          nozzle = to.layout.nozzle
        const start = Math.min(nozzle, segment.start + push),
          end = Math.min(nozzle, segment.end + push)
        s.retained_segment = start < end ? { ...segment, start, end } : null
      }
      if (emitted(from, to)) {
        s.nozzle_color = purgeColor(s, s.extruded_mm)
        s.nozzle_outlet_color = purgeOutletColor(s, s.extruded_mm)
        // The outlet is reached only once that much has been pushed through
        if (s.extruded_mm < s.purge_transition?.nozzle_arrival_mm - 1e-6)
          s.purge_transition = { ...s.purge_transition, nozzle_arrival_mm: undefined }
      }
    }
  }
  if (from.unit === to.unit) {
    s.gate_focus = (from.gate_focus ?? from.gate) + (to.gate - (from.gate_focus ?? from.gate)) * f
    // The bypass is not beside its unit's last gate by number: the rack goes to it by distance
    if (from.gate !== to.gate && [from.gate, to.gate].includes(to.bypass_gate) && f < 1)
      Object.assign(s, { gate_slide: f, gate_from: from.gate, gate_to: to.gate })
  }
  for (const [name, d] of Object.entries(s.devices)) {
    const a = from.devices[name]
    if (a && Number.isFinite(d.travel)) d.travel = a.travel + (d.travel - a.travel) * f
  }
  return s
}
