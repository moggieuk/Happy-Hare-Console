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

import { SceneModel, noteFilamentPos } from './scene-state.ts'
import { BYPASS } from './bypass.ts'
import { liveMachine, qualifySensors } from './live-config.ts'
import { short as sensorName, DEFAULT_COLOR, clamp, finite } from './util.ts'
import { duration, playbackFrame } from './playback-timing.ts'
import { purgeColor, purgeOutletColor } from './purge.ts'
import { bufferDevice, gateTransition, gateTransitionMs, gateTransitionFrame, withGate } from './filament-motion.ts'
import { bypassTip, resolveTip } from './live-tip.ts'
import { cutPushback } from './parking.ts'
import type {
  BufferDevice,
  EncoderDevice,
  GateTransition,
  LiveMmu,
  LiveScene,
  Machine,
  MachineBuffer,
  MachineExtruder,
  MmuStatus,
  PrinterObjects,
  ReplayEvent,
  TipMemory,
} from './types.ts'

// What has come out of the nozzle, and what was in it, as the updates have shown so far
interface PurgeMemory {
  extruded: number
  base: number
  start: number
  active: boolean
  from: number
  amount: number
  position: number | null
  commanded: number | null
  origin: number | null
  old: string | null
  loaded: number | null
  fragment: number
  flushed?: boolean
  seenPos?: number
  seenRemaining?: string | null
  outletFor?: string | null
  outletAt?: number
  outletOld?: string
  // What the outlet held when the filament was last loaded, and which filament that was
  left?: string
  leftFor?: string | null
  // Where a purge that ended with the filament drawn back was commanded to, and the park retraction known then
  ended?: number | null
  endedRetracted?: number
}
export interface LiveMemory {
  tip: TipMemory | null
  left?: TipMemory[]
  unloaded: number[]
  past: number[]
  formed: number[]
  purge: PurgeMemory
  cutLeft?: number
  buffered?: { gate: number; at: number }
  parks?: { unit: string; tips: number[] }
  leftBypass?: boolean
}
type Last = LiveScene | null | undefined
const clone = <T>(value: T): T => structuredClone(value)
const travelOf = (device: BufferDevice | EncoderDevice | undefined) =>
  device && 'travel' in device ? device.travel : undefined
const tipOf = (state: Partial<Pick<LiveScene, 'tips'>>, gate: number) => state.tips?.[gate] ?? NaN
const rgb = (value: unknown) =>
  Array.isArray(value)
    ? value
        .slice(0, 3)
        .map((v: number) =>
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
const bufferReading = (buffer: MachineBuffer, sensors: MmuStatus['sensors']) =>
  buffer.proportional && finite(buffer.value)
    ? Math.max(-1, Math.min(1, buffer.value))
    : sensors[`${buffer.name}:filament_compression`]?.triggered
      ? 1
      : sensors[`${buffer.name}:filament_tension`]?.triggered
        ? -1
        : 0
export class LiveState {
  objects: PrinterObjects = {}
  eventtime = -Infinity
  tip: TipMemory | null = null
  // Where each parked filament moved by hand was when its gate was left, by gate
  left = new Map<number, TipMemory>()
  unloaded = new Set<number>()
  past = new Set<number>()
  formed = new Set<number>()
  purge = newPurge()
  // How far back from the nozzle a cut left its fragment, where the cut was followed
  cutLeft: number | null = null
  encoderPos: unknown
  // Where the selected gate's buffer was last put
  buffered: { gate: number; at: number } | null = null
  // Where the unit's filaments were parked when one of its gates was last selected
  parks: { unit: string; tips: number[] } | null = null
  // That a gate is being selected after the bypass
  leftBypass = false
  accept(delta: PrinterObjects, eventtime = 0) {
    if (eventtime < this.eventtime) return null
    this.eventtime = eventtime
    for (const [name, changed] of Object.entries(delta))
      (this.objects as Record<string, unknown>)[name] = { ...this.objects[name], ...clone(changed) }
    return this.snapshot()
  }
  // What a tip is resolved against: where it was last put, the gates seen unloading, and those cut square at the MMU
  memory(): LiveMemory {
    return {
      tip: this.tip && { ...this.tip },
      ...(this.left.size ? { left: [...this.left.values()] } : {}),
      unloaded: [...this.unloaded],
      past: [...this.past],
      formed: [...this.formed],
      purge: { ...this.purge },
      ...(this.cutLeft === null ? {} : { cutLeft: this.cutLeft }),
      ...(this.buffered ? { buffered: { ...this.buffered } } : {}),
      ...(this.parks ? { parks: this.parks } : {}),
      ...(this.leftBypass ? { leftBypass: true } : {}),
    }
  }
  restore(memory: Partial<LiveMemory> | null | undefined) {
    this.tip = memory?.tip || null
    this.left = new Map((memory?.left || []).map((tip) => [tip.gate, tip]))
    this.unloaded = new Set(memory?.unloaded || [])
    this.past = new Set(memory?.past || [])
    this.formed = new Set(memory?.formed || [])
    this.purge = { ...newPurge(), ...memory?.purge }
    this.cutLeft = memory?.cutLeft ?? null
    this.buffered = memory?.buffered ?? null
    this.parks = memory?.parks ?? null
    this.leftBypass = memory?.leftBypass ?? false
  }
  // A parked filament moved by hand stays where it was left while another gate is selected, for as long as its
  // gate holds what it did
  private recall(unit: string, m: LiveMmu) {
    for (const [gate, tip] of this.left) if (m.gate_status?.[gate] !== tip.contents) this.left.delete(gate)
    const tip = this.tip
    if (tip && tip.unit === unit && tip.gate === m.gate) return
    if (tip?.byHand && tip.pos === 0) this.left.set(tip.gate, tip)
    const was = this.left.get(m.gate)
    if (!was || was.unit !== unit) return
    this.left.delete(m.gate)
    this.tip = { ...was, commanded: m.filament_position, filamentPosition: m.filament_position }
  }
  // Startup facts carry no time of their own, so they must not be ordered against status updates
  seed(objects: PrinterObjects) {
    Object.assign(this.objects, clone(objects))
  }
  snapshot(): LiveScene | null {
    const status = this.objects.mmu,
      machine = liveMachine(this.objects)
    if (!status || !machine) return null
    // The gate is reported before the unit it belongs to, so the unit is taken from the gate
    const names = Object.keys(machine.units),
      unitName =
        names.find((name) => machine.units[name].gates?.includes(status.gate)) || names[status.unit ?? NaN] || names[0]
    if (!unitName) return null
    const sensors = qualifySensors(
      status.sensors,
      unitName,
      status.gate,
      machine.units[unitName].buffer?.name,
      machine.units[unitName].toolhead.name,
    )
    // The bypass's filament is out before another gate is selected. Happy Hare reports the toolhead's sensors as
    // they were until the selection is done: they are shown clear meanwhile
    this.leftBypass =
      status.action === 'Selecting' &&
      status.gate !== BYPASS &&
      (this.leftBypass || this.tip?.gate === machine.num_gates)
    if (this.leftBypass)
      for (const [name, sensor] of Object.entries(sensors))
        if (['extruder', 'toolhead'].includes(sensorName(name)) && sensor.triggered) sensor.triggered = false
    machine.units[unitName].sensors = Object.keys(sensors)
    const selected = machine.units[unitName]
    const m = {
      ...clone(status),
      unit: unitName,
      sensors,
      active_sensors: Object.keys(sensors),
      // A gate with no colour is the default grey, not the black its RGB triple says
      gate_color: (status.gate_color_rgb || status.gate_color || []).map((value: unknown, gate: number) =>
        status.gate_color?.[gate] === '' ? DEFAULT_COLOR : rgb(value),
      ),
      // The colour as text carries a translucent filament's alpha; the RGB triple does not
      gate_color_alpha: (status.gate_color || []).map(
        (value) => /^#?[0-9a-f]{8}$/i.exec(String(value))?.[0].slice(-2) || '',
      ),
      drive_motors: { gear: ['gear'], extruder: ['extruder'] },
      sync_mode: finite(status.sync_mode) ? status.sync_mode : status.sync_drive ? 3 : 0,
    } as MmuStatus & LiveMmu
    while (m.gate_color.length < machine.num_gates) m.gate_color.push(DEFAULT_COLOR)
    const macros: Record<string, Record<string, unknown>> = {}
    for (const [name, object] of Object.entries(this.objects))
      if (name.startsWith('gcode_macro ')) macros[name.slice(12)] = clone(object) as Record<string, unknown>
    // As Happy Hare finds it: the park macro's own retraction, else _MMU_PARK's
    const retracted =
      [machine.park_macro, '_MMU_PARK']
        .map(
          (name) =>
            Object.entries(macros).find(([macro]) => macro.toLowerCase() === String(name).toLowerCase())?.[1]
              ?.retracted_length,
        )
        .find(finite) || 0
    // Happy Hare forgets a cut fragment as the next filament reaches it, before the purge that pushes it out
    const reached = status.filament_pos === 10 || (status.filament_pos >= 6 && status.filament_direction === 1)
    let kept = 0
    for (const u of Object.values(machine.units)) {
      const ext: Partial<MachineExtruder> =
        this.objects[`mmu_extruder ${u.extruder.name}`] || (u === selected ? status : {})
      Object.assign(
        u.extruder,
        ext,
        {
          filament_remaining_color: rgb(ext.filament_remaining_color),
          target_temperature: this.objects[u.extruder.name]?.target,
          nozzle_diameter: this.objects.configfile?.settings?.[u.extruder.name]?.nozzle_diameter,
        },
        u === selected ? { retracted_length: retracted } : {},
      )
      if (u === selected && reached && !((ext.filament_cut_fragment ?? NaN) > 0) && this.purge.fragment > 0)
        u.extruder.filament_cut_fragment = kept = this.purge.fragment
      // With an encoder on each gate, the unit's own is the selected gate's
      u.encoder = Object.values(u.encoders ?? {}).find((encoder) => encoder.gates?.includes(status.gate)) ?? u.encoder
      for (const encoder of [u.encoder, ...Object.values(u.encoders ?? {})]) {
        if (!encoder) continue
        encoder.status = this.objects[`mmu_encoder ${encoder.name}`] || {}
        encoder.distance = (encoder.status.encoder_pos as number | undefined) ?? 0
      }
      if (u.buffer)
        u.buffer.value = (this.objects[`${u.buffer.name}:filament_proportional`]?.value as number | undefined) ?? null
      u.espooler = {
        operations: Object.fromEntries(
          u.gates.map((g) => [
            g,
            {
              direction: status.espooler?.[g] || 'stopped',
              output_power: ['assist', 'rewind'].includes(status.espooler?.[g] ?? '') ? 1 : 0,
            },
          ]),
        ),
      }
    }
    const model = new SceneModel()
    this.recall(unitName, m)
    if (!this.tip || (this.tip.unit === unitName && this.tip.gate === m.gate))
      noteFilamentPos(this, m.gate, this.tip?.pos, m.filament_pos)
    model.unloaded = this.unloaded
    model.facts = { printer: { mmu: m, mmu_machine: machine as Machine }, macros }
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
    let s: LiveScene = model.snapshot()
    for (const g of s.unit_gates) model.tips[g] = model.logicalTip({ ...s, gate: g }, 0, true)
    // Happy Hare reports only the toolhead's sensors with a bypass of its own selected: the unit's filaments stay
    // parked where its sensors last placed them
    if (m.gate !== BYPASS) this.parks = { unit: unitName, tips: selected.gates.map((g) => model.tips[g] ?? -20) }
    else if (this.parks?.unit === unitName && !s.unit_gates.includes(selected.gates[0]))
      selected.gates.forEach((g, i) => (model.tips[g] = this.parks?.tips[i] ?? model.tips[g]))
    let warnings: string[] = [],
      followed = false,
      turned: number | undefined
    // The bypass is the slot after the last gate
    const gate = m.gate === BYPASS ? machine.num_gates : m.gate
    if (gate >= 0) {
      // A loaded filament parked with a retraction has left its melt in the nozzle, as a replayed retract shows it
      const parked = retracted > 0 ? s.layout.nozzle - s.filament.residual_mm - retracted : null
      // A cut leaves the filament's end at the blade
      const toolheadCutter = s.cutters.find((cutter) => cutter.kind === 'toolhead'),
        blade = toolheadCutter?.before_extruder ? undefined : toolheadCutter?.position
      // Happy Hare has a bypass filament in the extruder as soon as its unload begins, where a gate's is still
      // loaded until it is cut: the cut is followed as a loaded filament's is
      const cut = m.gate === BYPASS && !!toolheadCutter && m.filament_pos === 9 && status.action === 'Cutting Tip'
      if (parked !== null && (m.filament_pos === 10 || cut)) model.shapes[gate] = 'cone'
      const cutVars = macros[machine.form_tip_macro + '_VARS'] || macros[machine.form_tip_macro] || {}
      // The toolhead presses the cutter at the place the macro names
      const head = this.objects.toolhead?.position,
        pin = cutVars.pin_loc_compressed_xy
      const pressed =
        Array.isArray(head) && Array.isArray(pin) ? Math.hypot(head[0] - pin[0], head[1] - pin[1]) < 0.5 : undefined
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
      const bowden = selected.bowden_lengths[gate],
        calibrated = bowden > 0
      // With no bowden move the park is a known distance back from the extruder sensor, which places it as well
      const directFeed = Boolean(s.no_bowden_move)
      // An encoder that has turned since the last update has the filament in it
      const reading = this.objects[`mmu_encoder ${selected.encoder?.name}`]?.encoder_pos
      const turning = finite(reading) && finite(this.encoderPos) && reading !== this.encoderPos
      this.encoderPos = reading
      // What a sync-feedback buffer holds beyond its tension end
      const sprung = selected.buffer
      const bufferSlack = sprung ? ((bufferReading(sprung, m.sensors) + 1) * reach(sprung)) / 2 : 0
      const place = (pos: number) =>
        pos === 10
          ? (parked ?? s.layout.nozzle - melt)
          : pos === 9 && finite(blade)
            ? blade
            : model.logicalTip(s, pos, true)
      const frame = {
        calibrated: calibrated || directFeed,
        directFeed,
        bufferSlack,
        encoder: turning ? s.layout.mmu_encoder : undefined,
        nozzle: s.layout.nozzle,
        mmuBlade: s.cutters.find((cutter) => cutter.kind === 'mmu')?.blade,
        extruded: Array.isArray(head) && finite(head[3]) ? head[3] : undefined,
        cut:
          toolheadCutter && finite(toolheadCutter.position)
            ? {
                blade: toolheadCutter.position,
                before: Boolean(toolheadCutter.before_extruder),
                extruded: Array.isArray(head) && finite(head[3]) ? head[3] : undefined,
                pressed,
                retract: finite(cutVars.retract_length) ? cutVars.retract_length : undefined,
              }
            : undefined,
      }
      // A cut in the toolhead is followed as a gate's is, from loaded until the filament has left the extruder
      const unloading = status.filament_direction === -1 && m.filament_pos >= 7
      const cutting = m.gate === BYPASS && Boolean(frame.cut) && (m.filament_pos === 10 || unloading)
      if (cutting) frame.calibrated = true
      const bypassed =
        m.gate === BYPASS && !cutting
          ? bypassTip(this.tip, status, s, place, Array.isArray(head) && finite(head[3]) ? head[3] : undefined)
          : null
      turned = bypassed?.via
      // The sensors reported while a gate is being selected are still the last one's: they say nothing of this one
      const sensing =
        status.action === 'Selecting'
          ? { ...s, sensors: Object.fromEntries(Object.entries(s.sensors).map(([n, d]) => [n, { ...d, state: null }])) }
          : s
      const resolved: ReturnType<typeof resolveTip> =
        bypassed ??
        resolveTip(
          this.tip,
          cut ? { ...status, filament_pos: 10 } : status,
          sensing,
          place,
          s.layout.extruder_gears - (calibrated ? bowden : 700),
          frame,
        )
      this.tip = resolved.memory
      if ('via' in resolved) turned = resolved.via
      if (resolved.trimmed || resolved.memory.severed) {
        this.formed.delete(gate)
        model.shapes[gate] = 'square'
      }
      model.tips[gate] = resolved.tip
      // As the toolhead cuts: the tension the gear holds, and what was cut off until Happy Hare reports it
      if (resolved.memory.tension) model.excess[gate] = -resolved.memory.tension
      const cutOff = resolved.memory.fragment
      if (cutOff && !model.fragments[s.filament.extruder])
        model.fragments[s.filament.extruder] = { ...cutOff, tip_shape: 'cone', color: s.filament.retained_color }
      // Where it was left is kept for as long as there is a fragment
      if (cutOff) this.cutLeft = s.layout.nozzle - cutOff.start
      else if (!(s.filament.fragment_mm > 0)) this.cutLeft = null
      // A cut leaves its fragment at the blade and pushes it on by the pushback: there it stays until the next
      // filament pushes it up to the melt
      const left = !kept && model.fragments[s.filament.extruder]
      if (left && finite(blade) && finite(cutVars.pushback_length) && finite(cutVars.retract_length)) {
        const pushback = cutPushback(
          cutVars.pushback_length,
          cutVars.retract_length,
          s.filament.residual_mm + retracted,
        )
        const pushed = this.cutLeft === null ? blade + pushback : s.layout.nozzle - this.cutLeft
        const start = Math.min(left.start, Math.max(pushed, resolved.tip)),
          length = left.end - left.start
        Object.assign(left, { start, end: start + length })
      }
      // The next filament pushes it on ahead of its end
      const ahead = model.fragments[s.filament.extruder]
      if (ahead && resolved.tip > ahead.start) {
        const length = ahead.end - ahead.start
        ahead.start = Math.min(s.layout.nozzle, resolved.tip)
        ahead.end = Math.min(s.layout.nozzle, resolved.tip + length)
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
        // Reported purged through, it has got there however much of the purge was counted
        const incoming = s.filament.incoming_color,
          through = (this.purge.loaded ?? 0) + hotend.plan.retained_mm,
          reached = this.purge.flushed ? Math.min(through, hotend.extruded) : through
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
            start_mm: Math.min(hotend.plan.start_mm, (this.purge.outletAt ?? NaN) - hotend.plan.retained_mm),
          })
        // What the outlet holds is as it was left when the filament leaves, until another is chosen
        if (m.filament_pos === 10)
          Object.assign(this.purge, {
            leftFor: incoming,
            left: purgeOutletColor({ purge_transition: hotend.plan }, hotend.extruded),
          })
        else if (this.purge.leftFor === incoming && this.purge.left) hotend.outlet = this.purge.left
      }
    } else this.tip = null
    // Buffer position is reported state, never a result of integrating motor travel. A switch says only that the
    // buffer is at or past it: one sprung to an end stays there while its switch is set, and goes back there when
    // the extruder lets go of the filament
    model.bufferPositions = {}
    const buffer = selected.buffer,
      tip = model.tips[m.gate] ?? NaN
    if (buffer && m.gate >= 0 && tip >= 0) {
      const reading = bufferReading(buffer, m.sensors),
        low = center(buffer) - reach(buffer) / 2,
        high = center(buffer) + reach(buffer) / 2
      const rest =
        buffer.buffer_spring_state === 'tension'
          ? 0
          : buffer.buffer_spring_state === 'compression'
            ? (buffer.buffer_maxrange ?? NaN)
            : center(buffer)
      const gripped = tip >= s.layout.extruder_gears,
        held = this.buffered?.gate === m.gate && gripped
      const was = held ? (this.buffered?.at ?? rest) : rest
      // Free of the extruder it is at its sprung end, which only a switch fitted there can report
      const end = rest < low ? 'tension' : rest > high ? 'compression' : null
      const unseen = !gripped && end && !m.sensors[`${buffer.name}:filament_${end}`]?.enabled
      // Homed off a switch it is still at it, until the move that centers it
      const off =
        !reading && status.homing?.endstops.map(sensorName).find((n) => /^filament_(tension|compression)$/.test(n))
      const at = buffer.proportional
        ? center(buffer) + (reading * reach(buffer)) / 2
        : reading < 0
          ? Math.min(was, low)
          : reading > 0
            ? Math.max(was, high)
            : off
              ? off.endsWith('tension')
                ? low
                : high
              : unseen
                ? rest
                : center(buffer)
      this.buffered = { gate: m.gate, at }
      model.bufferPositions[m.gate] = at
    } else this.buffered = null
    s = model.snapshot()
    // A released MMU grip does not invalidate a directly reported buffer position.
    const d = bufferDevice(s, unitName)
    if (d && buffer?.proportional && finite(buffer.value)) {
      d.travel =
        d.displacement =
        d.modeled_displacement =
          center(buffer) + (Math.max(-1, Math.min(1, buffer.value)) * reach(buffer)) / 2
      d.excess = 0
    }
    const homing = (s.homing = clone(status.homing || null))
    const touch = Object.keys(s.sensors).find((n) => n.endsWith(':mmu_gear_touch'))
    if (touch && homing)
      homing.endstops = homing.endstops.map((n) => (sensorName(n).startsWith('mmu_gear_touch') ? touch : n))
    s.bowden_progress = status.bowden_progress
    s.action = status.action
    s.num_toolchanges = status.num_toolchanges
    s.next_tool = status.next_tool
    s.filament_position = status.filament_position
    s.filament_position_live = status.filament_position_live
    s.tip_resolved = true
    if (finite(turned)) s.tip_via = turned
    s.tip_followed = followed
    if (this.tip?.taken) s.gear_taken_mm = this.tip.taken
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
const round = (mm: number) => Math.round(mm * 1e4) / 1e4
const FILAMENT_AREA = Math.PI * (1.75 / 2) ** 2
// A sync-feedback buffer's middle, and how far it moves end to end
const center = (buffer: MachineBuffer) => (buffer.buffer_maxrange ?? NaN) / 2
const reach = (buffer: MachineBuffer) => Math.min(buffer.buffer_range ?? NaN, buffer.buffer_maxrange ?? NaN)
const newPurge = (): PurgeMemory => ({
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
export function purged(
  memory: PurgeMemory,
  status: Pick<
    LiveMmu,
    | 'action'
    | 'filament_position_live'
    | 'filament_position'
    | 'toolchange_purge_volume'
    | 'filament_pos'
    | 'print_state'
  >,
  retracted = 0,
  remaining: string | null = null,
  fragment = 0,
  incoming: string | null = null,
) {
  const p = { ...memory },
    purging = status.action === 'Purging'
  const position = finite(status.filament_position_live) ? status.filament_position_live : null
  const commanded = finite(status.filament_position) ? status.filament_position : null
  if (purging && !p.active) {
    const before =
      position !== null && finite(p.commanded) && p.commanded <= position && position - p.commanded < START_MM
        ? p.commanded
        : position
    Object.assign(p, { active: true, from: p.extruded, start: p.extruded, base: p.extruded, amount: 0, origin: before })
  }
  // Only the furthest the filament has been fed counts: a purge retracts and primes again as it goes
  let reached = position
  if (p.active && !purging && position !== null && position < (p.position ?? 0)) {
    reached = (commanded ?? position) + retracted
    Object.assign(p, { ended: commanded ?? position, endedRetracted: retracted })
  }
  // The park macro may report its retraction an update after the purge it ended
  if (!purging && !p.active && finite(p.ended) && p.origin !== null && retracted > (p.endedRetracted ?? 0)) {
    p.extruded = Math.max(p.extruded, round(p.from + p.ended + retracted - p.origin))
    p.endedRetracted = retracted
  }
  if (purging || status.filament_pos !== 10) p.ended = null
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
export function homedSensor(previous: Last, next: LiveScene) {
  const homing = previous?.homing
  if (!homing || next.homing) return null
  const sensor = homing.endstops.find((n) => next.sensors[n]?.state === homing.triggered)
  return sensor ? { sensor, reverse: !homing.triggered } : null
}
// Klipper resends a whole dictionary field when one value in it changes; the encoder's own object sends just that value
export const liveMmuFields = (mmu: object | null | undefined) =>
  Object.keys(mmu || {}).filter((field) => field !== 'encoder')
export const gateChanged = (from: Last, to: LiveScene) =>
  !!from && from.gate >= 0 && to.gate >= 0 && from.gate !== to.gate
// What has come out between two states: a count that starts again, as after a reconnect, has put nothing back
const emitted = (from: LiveScene, to: LiveScene) => Math.max(0, (to.extruded_mm || 0) - (from.extruded_mm || 0))
const dropped = (from: LiveScene, to: LiveScene) => (to.purge_base_mm || 0) > (from.purge_base_mm || 0)
// How near its fragment an end is to be pushing it
const CONTACT_MM = 2
const DROP_MS = 650,
  purgeMs = (from: LiveScene, to: LiveScene) => Math.min(4000, emitted(from, to) * 400)
const sameGate = (from: Last, to: LiveScene) => !!from && from.unit === to.unit && from.gate === to.gate && to.gate >= 0
// The way the selected tip goes between two updates: out to where it turned, where that is known, and on to its end.
// A bypass filament offered up to the gears by hand is there at once: the scene draws it coming from its spool
function tipPath(from: NonNullable<Last>, to: LiveScene) {
  const gears = to.layout?.extruder_gears ?? NaN,
    stop = tipOf(to, to.gate)
  const fed = to.gate === to.bypass_gate && tipOf(from, to.gate) < gears && stop >= gears
  const start = fed ? gears : tipOf(from, to.gate)
  const via = finite(to.tip_via) ? to.tip_via : stop
  const out = Math.abs(via - start),
    length = out + Math.abs(stop - via) || 0
  // Where it is a fraction of the way along
  const at = (f: number) => {
    const d = f * length
    return d < out ? start + Math.sign(via - start) * d : via + Math.sign(stop - via) * (d - out)
  }
  return { start, stop, length, at }
}
// How long a purge takes to come out and its pile to fall
export const purgeDuration = (from: Last, to: LiveScene) =>
  from && sameGate(from, to) ? purgeMs(from, to) + (dropped(from, to) ? DROP_MS : 0) : 0
// Status has no eject or preload to report, only the gate map they leave. One edited by hand leaves the same, so
// only a change that comes with the filament being worked on plays: a homing move or an action under way, or the tip moved
const working = (from: LiveScene, to: LiveScene, gate: number) =>
  Boolean(from.homing) || (Boolean(from.action) && from.action !== 'Idle') || from.tips?.[gate] !== to.tips?.[gate]
export function liveTransition(from: Last, to: LiveScene) {
  const transition = gateTransition(from, to)
  return from && transition && working(from, to, transition.gate) ? transition : null
}
const PARK_MS = 300
// A gate is only left with its filament parked: the update that would have shown it arrive is the one that changes gate
function leftParked(from: LiveScene, to: LiveScene) {
  const park = to.tips?.[from.gate],
    tip = from.tips?.[from.gate]
  if (
    from.unit !== to.unit ||
    ![0, 1, 2].includes(from.filament_pos) ||
    !finite(park) ||
    !finite(tip) ||
    Math.abs(park - tip) < 0.05
  )
    return null
  return { ...from, tips: from.tips.map((t, g) => (g === from.gate ? park : t)) }
}
// A gate change as a replay's step, which is how it is timed and drawn
const gateChange = (before: LiveScene, state: LiveScene): ReplayEvent => ({
  seq: 0,
  time: 0,
  kind: 'gate_changed',
  before,
  state,
})
const gateChangeMs = (from: LiveScene, to: LiveScene) =>
  duration(gateChange(from, to)) + (leftParked(from, to) ? PARK_MS : 0)
function gateChangeFrame(left: LiveScene, to: LiveScene, fraction: number): LiveScene {
  // The bypass's filament is out before another gate is selected: its sensors are clear before the rack moves
  const from =
    left.gate === left.bypass_gate
      ? {
          ...left,
          sensors: Object.fromEntries(
            Object.entries(left.sensors).map(([name, d]) => [name, d.state ? { ...d, state: false } : d]),
          ),
        }
      : left
  const parked = leftParked(from, to),
    event = gateChange(parked || from, to),
    ms = duration(event)
  const at = fraction * (ms + (parked ? PARK_MS : 0)) - (parked ? PARK_MS : 0)
  if (parked && at < 0) {
    const park = tipOf(parked, from.gate)
    return {
      ...from,
      tips: from.tips.map((t, g) => (g === from.gate ? park + (((t ?? NaN) - park) * -at) / PARK_MS : t)),
    }
  }
  // Played as telemetry plays it: retract, fade out, slide, fade in, advance
  return playbackFrame(event, at, ms).state
}
// A gate ejected or preloaded and a gate change in one: each plays in full, the transition at the gate it
// happened at. One at the gate arrived at follows the change; any other is over before the gate is left.
function gateChangeWithTransition(
  from: LiveScene,
  to: LiveScene,
  transition: GateTransition,
  fraction: number,
): LiveScene {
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
export function liveDuration(from: Last, to: LiveScene, interval = 0) {
  const transition = liveTransition(from, to)
  if (from && gateChanged(from, to)) return gateChangeMs(from, to) + (transition ? gateTransitionMs(transition) : 0)
  // A filament ejected or preloaded, as the gate map shows it, plays as it does from telemetry
  if (transition) return gateTransitionMs(transition)
  const distance = from && sameGate(from, to) ? tipPath(from, to).length : 0
  // A purge reported only once it is over is drawn coming out, and a pile is given time to fall
  const purge = purgeDuration(from, to)
  return Math.max(clamp(interval * 1.2, 300, 1200), Math.min(1500, distance * 3), purge)
}
// An update that moves nothing must not restart the movement under way
export const liveSteady = (target: Last, next: LiveScene) =>
  !!target &&
  sameGate(target, next) &&
  target.tips[next.gate] === next.tips[next.gate] &&
  !liveTransition(target, next) &&
  emitted(target, next) === 0 &&
  !dropped(target, next) &&
  Object.entries(next.devices).every(([name, d]) => travelOf(target.devices[name]) === travelOf(d))
// The frame that reaches the target is drawn once, however late it comes
export function liveProgress(elapsed: number, total: number, settled: boolean) {
  const fraction = Math.min(1, elapsed / total)
  return { fraction, draw: !settled, settled: fraction >= 1 }
}

// Cosmetic smoothing only: the target always comes from subscribed state.
// `cut` is whether the blade has come down, for a step that ends with the filament cut
export function liveFrame(from: Last, to: LiveScene, fraction: number, cut = true): LiveScene {
  if (!from || fraction >= 1) return to
  const transition = liveTransition(from, to)
  if (gateChanged(from, to))
    return transition
      ? gateChangeWithTransition(from, to, transition, Math.max(0, fraction))
      : gateChangeFrame(from, to, fraction)
  if (transition) return gateTransitionFrame(transition, from, to, Math.max(0, fraction))
  const f = Math.max(0, fraction),
    s: LiveScene = { ...to, tips: [...to.tips], devices: clone(to.devices) }
  // The reported position gets there as the frame does, so it rests while nothing moves. A step far beyond what
  // the tip moved is Happy Hare re-setting the position, which is not travel
  const reported = (to.filament_position_live ?? NaN) - (from.filament_position_live ?? NaN),
    drawn = to.gate >= 0 ? tipOf(to, to.gate) - tipOf(from, to.gate) || 0 : 0
  if (finite(reported) && Math.abs(reported) <= Math.abs(drawn) + RESET_MM)
    s.filament_position_live = (from.filament_position_live ?? NaN) + reported * f
  if (from.unit === to.unit && from.gate === to.gate && to.gate >= 0) {
    // Before anything moves the tip is still the shape it was
    if (!f && from.tip_shapes) s.tip_shapes = from.tip_shapes
    // What is still coming out is drawn before the retraction that lets the pile fall
    const out = dropped(from, to) ? purgeMs(from, to) / (purgeMs(from, to) + DROP_MS) : 1,
      fall = out < 1 ? Math.max(0, (f - out) / (1 - out)) : 0
    const path = tipPath(from, to),
      start = path.start,
      travel = path.stop - start
    s.tips[to.gate] = path.at(dropped(from, to) ? fall : f)
    s.motors = Object.fromEntries(
      Object.entries(to.motors).map(([n, v]) => [n, (from.motors[n] || 0) + (v - (from.motors[n] || 0)) * f]),
    )
    const was = from.retained_segment,
      now = to.retained_segment
    // A cut takes its piece off at once: the end is square and at the blade from then, and moves only from there.
    // Until the blade is down the filament is as it was
    const stop = start + travel
    if (!was && now && start > now.start + 1e-6 && stop <= now.start + 1e-6) {
      if (cut) {
        s.tips[to.gate] = now.start + (stop - now.start) * f
        s.tip_shapes = to.tip_shapes
      } else {
        s.tips[to.gate] = start
        s.retained_segment = null
        s.tip_shapes = from.tip_shapes ?? to.tip_shapes
      }
    }
    // What was cut off gets to where the end pushed it as the end does
    if (was && now && !emitted(from, to)) {
      // An end that finishes at or behind where the fragment was pushed to went that far, and back: it began to
      // push only where it met the fragment
      const push = now.start - was.start,
        out = now.start - start,
        back = now.start - stop
      const pushing = push > 0 && back > -1e-6 && (back < 1e-6 ? start < was.start : was.start - start < CONTACT_MM)
      const at = f * (out + back),
        tip = at < out ? start + at : now.start - (at - out)
      if (pushing) s.tips[to.gate] = tip
      const g = pushing ? Math.max(0, ((at < out ? tip : now.start) - was.start) / push) : f
      s.retained_segment = {
        ...now,
        start: was.start + push * g,
        end: was.end + (now.end - was.end) * g,
      }
    }
    if (emitted(from, to) || dropped(from, to)) {
      // A tip still on its way to what the nozzle holds pushes nothing out until it gets there
      const lead = !dropped(from, to) && travel > emitted(from, to) ? 1 - emitted(from, to) / travel : 0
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
        // The tip ends drawn back where a retraction follows, so what has come out is what pushed
        const push = dropped(from, to)
            ? s.extruded_mm - (from.extruded_mm || 0)
            : Math.max(0, tipOf(s, to.gate) - Math.max(start, segment.start)),
          nozzle = to.layout.nozzle
        const head = Math.min(nozzle, segment.start + push),
          end = Math.min(nozzle, segment.end + push)
        s.retained_segment = head < end ? { ...segment, start: head, end } : null
      }
      if (emitted(from, to)) {
        s.nozzle_color = purgeColor(s, s.extruded_mm)
        s.nozzle_outlet_color = purgeOutletColor(s, s.extruded_mm)
        // The outlet is reached only once that much has been pushed through
        const plan = s.purge_transition
        if (plan && s.extruded_mm < (plan.nozzle_arrival_mm ?? NaN) - 1e-6)
          s.purge_transition = { ...plan, nozzle_arrival_mm: undefined }
      }
    }
  }
  if (from.unit === to.unit) {
    s.gate_focus = (from.gate_focus ?? from.gate) + (to.gate - (from.gate_focus ?? from.gate)) * f
    // The bypass is not beside its unit's last gate by number: the rack goes to it by distance
    if (from.gate !== to.gate && [from.gate, to.gate].includes(to.bypass_gate ?? NaN) && f < 1)
      Object.assign(s, { gate_slide: f, gate_from: from.gate, gate_to: to.gate })
  }
  for (const [name, d] of Object.entries(s.devices)) {
    const a = from.devices[name],
      was = travelOf(a) ?? NaN
    if (a && 'travel' in d && finite(d.travel)) d.travel = was + (d.travel - was) * f
  }
  return s
}
