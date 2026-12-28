/*
 * Happy Hare Console
 * Scene state
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Build the state one drawing of the scene is made from, out of a telemetry step
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { purgeOutletColor, nozzleSize } from './purge.ts'
import { DEFAULT_COLOR, DEFAULT_ALPHA, finite, number, clamp, short, positions } from './util.ts'
import { BYPASS, BYPASS_UNIT } from './bypass.ts'
import { t } from './i18n.ts'
import type {
  BufferDevice,
  BufferSummary,
  Cutter,
  Facts,
  FilamentSegment,
  MachineEncoder,
  MachineUnit,
  MmuStatus,
  Offcut,
  PathLayout,
  PurgePlan,
  SceneState,
  SensorReading,
  TipShape,
} from './types.ts'

// The gates seen unloaded, and those whose filament has been beyond the gate since
interface GateMemory {
  unloaded: Set<number>
  past: Set<number>
}
// What sits in an extruder: how much has gone through it, and the purge under way
interface Hotend {
  extruded: number
  base: number
  front: number
  plan: PurgePlan | null
  nozzle: string
  outlet?: string | null
  seenPos?: number
  seenRemaining?: string
}
interface PendingTimer {
  driver: 'td1' | 'nfc' | null
  td1: string
  nfc: string
}
// What the parking rules read of a scene state
type Parking = Pick<SceneState, 'encoder_reference' | 'preload_reference'> &
  Partial<Pick<SceneState, 'gate_status' | 'unloaded_gates'>>
const copy = <T>(value: T): T => structuredClone(value)
const MMU_BLADE = 35
const color = (value: unknown) => (/^[0-9a-f]{6}$/i.test(String(value)) ? String(value) : DEFAULT_COLOR)
// A filament's alpha as two hex digits, '' where it is opaque: an unknown color is drawn a little translucent
const shadeAlpha = (value: string) =>
  /^[0-9a-f]{8}$/i.test(value)
    ? value.slice(6).toLowerCase()
    : color(value.slice(0, 6)) === DEFAULT_COLOR
      ? DEFAULT_ALPHA
      : ''
const gateAlpha = (m: MmuStatus, gate: number) =>
  /^[0-9a-f]{2}$/i.test(m.gate_color_alpha?.[gate] || '')
    ? m.gate_color_alpha![gate].toLowerCase()
    : color(m.gate_color[gate]) === DEFAULT_COLOR
      ? DEFAULT_ALPHA
      : ''

export function spoolPercentage(initial: unknown, remaining: unknown) {
  return finite(initial) && initial > 0 && finite(remaining) && remaining >= 0
    ? clamp((remaining / initial) * 100, 0, 100)
    : null
}

const endstopName = (name: string | undefined) => short(name || '').replace(/_\d+$/, '')
// UNLOADED is two places: where an unload parks the filament, and where a preload left one that was never loaded.
// Happy Hare marks a gate 'buffered' (2) once it has been unloaded from the toolhead; 'available' (1) is a preload,
// and filament at a gate it has as 'unknown' (-1) has not been unloaded either.
// Notes a gate's filament position changing. One that comes back unloaded from beyond the gate was unloaded there;
// one a preload homed at the gate and parked was not. A position carried onto another gate when the selection
// changes is not that gate's. `memory` holds two sets of gates: `unloaded` and `past`, those whose filament has
// been beyond the gate since it was last unloaded
const BEYOND_GATE = 2
export function noteFilamentPos(memory: GateMemory, gate: number, before: number | undefined, after: number) {
  if (!(gate >= 0)) return
  if (after >= BEYOND_GATE && after !== before) memory.past.add(gate)
  if (after === 0 && memory.past.delete(gate)) memory.unloaded.add(gate)
}
// The toolhead as menuconfig names it. One that is not in its list has no name worth showing
export const toolheadName = (name: unknown) =>
  typeof name === 'string' && name.trim() && name.trim() !== 'Other/Unknown' ? name.trim() : ''
export function parkedAt(s: Parking, gate: number) {
  const a = s.encoder_reference,
    b = s.preload_reference,
    status = s.gate_status?.[gate]
  // Happy Hare marks the gate buffered only after it reports the filament unloaded, so an unload seen here counts first
  return b &&
    (status === 1 || status === -1) &&
    !s.unloaded_gates?.includes(gate) &&
    (endstopName(b.endstop) !== endstopName(a.endstop) || b.parking !== a.parking)
    ? 'preload'
    : 'gate'
}
// Sensor positions at the gate are nominal, so a preload on another sensor is only known to lie before the unloaded park
export function preloadPark(s: Parking, home: number, preloadSensor: number | null | undefined) {
  const a = s.encoder_reference,
    b = s.preload_reference
  return endstopName(b.endstop) === endstopName(a.endstop)
    ? home + b.parking
    : Math.min((preloadSensor ?? 0) + b.parking, home + Math.min(a.parking, 0) - 10)
}

// Where the selected gate's sensor of that name is, if it has a place
const sensorPosition = (s: Pick<SceneState, 'active_sensors' | 'sensors' | 'gate'>, name: string | undefined) =>
  s.sensors[s.active_sensors.find((n) => short(n) === name || short(n) === `${name}_${s.gate}`) ?? '']?.position

// What a sensor says of where a parked filament is: the endstops the gate homes and preloads on have a place it is
// 'held' to; the gate's entry sensor and the toolhead's are only 'passed'; any other is at a nominal place
export function sensorPlace(s: Partial<Pick<SceneState, 'encoder_reference' | 'preload_reference'>>, name: string) {
  const sensor = endstopName(name)
  if (
    [s.encoder_reference?.endstop, s.preload_reference?.endstop].some(
      (endstop) => endstop && endstopName(endstop) === sensor,
    )
  )
    return 'held'
  return ['mmu_entry', 'extruder', 'toolhead'].includes(sensor) ? 'passed' : null
}

// Where a homing move to `target` leaves the tip. A gate's own sensor has only a nominal position, so the one a
// preload homes to is placed from the preload park: a filament parked there is then moved by what it travels.
export function preloadEndstop(
  s: Pick<SceneState, 'encoder_reference' | 'preload_reference' | 'active_sensors' | 'sensors' | 'gate' | 'layout'>,
  target: string,
  position: number,
) {
  const a = s.encoder_reference,
    b = s.preload_reference
  if (!a || !b || endstopName(target) !== endstopName(b.endstop) || endstopName(b.endstop) === endstopName(a.endstop))
    return position
  const home = a.endstop === 'encoder' ? s.layout.mmu_encoder : (sensorPosition(s, a.endstop) ?? 0)
  return preloadPark(s, home, position) - b.parking
}

// Which of a TD-1 reading and a tag or spool ID set the pending timer going: each staging restarts it, so it is the
// one that changed last. Happy Hare does not say; where both are found waiting, the tag or spool
export function pendingDriver(
  previous: PendingTimer | null | undefined,
  m: Pick<MmuStatus, 'pending_td1' | 'pending_nfc_tag' | 'pending_spool_id'>,
): PendingTimer {
  const td1 = JSON.stringify(m.pending_td1 ?? null),
    nfc = JSON.stringify([m.pending_nfc_tag ?? null, (m.pending_spool_id ?? 0) > 0 ? m.pending_spool_id : null])
  const has = { td1: td1 !== 'null', nfc: nfc !== '[null,null]' }
  let driver: PendingTimer['driver'] =
    has.nfc && nfc !== previous?.nfc ? 'nfc' : has.td1 && td1 !== previous?.td1 ? 'td1' : (previous?.driver ?? null)
  if (!driver || !has[driver]) driver = has.nfc ? 'nfc' : has.td1 ? 'td1' : null
  return { driver, td1, nfc }
}

// A unit with an encoder on each gate: the one a gate's filament passes
export const gateEncoder = (unit: MachineUnit, gate: number) =>
  Object.values(unit.encoders ?? {}).find((encoder) => encoder.gates?.includes(gate)) ??
  (unit.encoder as MachineEncoder)
// What an encoder's turns are counted under: the unit, or each of its encoders where there is one on each gate
export const encoderTurnsKey = (name: string, unit: MachineUnit, encoder: MachineEncoder) =>
  unit.encoders ? `${name}/${encoder.name}` : name

export class SceneModel implements GateMemory {
  // Set by whatever reads the source, before the first snapshot
  facts!: Facts
  tips: (number | undefined)[] = []
  shapes: (TipShape | undefined)[] = []
  hairLengths: (number | undefined)[] = []
  motors: Record<string, number> = {}
  fragments: Record<string, FilamentSegment> = {}
  hotends: Record<string, Hotend> = {}
  bufferPositions: Record<number, number> = {}
  // What a gear has drawn back from each gate's buffer since a switch of it closed
  latched: Record<number, number> = {}
  excess: Record<number, number> = {}
  overshoot: Record<number, number> = {}
  cutter = false
  mmuCutter = false
  mmuOffcut: Offcut | null = null
  nozzles: Record<string, number> = {}
  encoderTurns: Record<string, number> | null = null
  moved = new Set<number>() // Gates whose parked filament a move has since taken off its park
  unloaded = new Set<number>() // Gates seen being unloaded: at the unloaded park whatever their status says yet
  inserted = new Set<number>() // Gates fed in at the entry sensor that no preload has yet homed
  past = new Set<number>()
  pendingTimer: PendingTimer | null = null
  // The model's index for a gate: the bypass has the slot after the last gate
  slot(gate: number) {
    return gate === BYPASS ? this.facts.printer.mmu_machine.num_gates : gate
  }
  logicalTip(s: SceneState, pos: number, manual = false) {
    const { extruder_entry: entry, extruder_gears: gears, nozzle } = s.layout
    // The bypass is fed by hand as far as the extruder gears, and once unloaded its filament is taken out again
    if (s.gate === s.bypass_gate) {
      const head = s.sensors
        ? (Object.entries(s.sensors).find(([n]) => short(n) === 'toolhead')?.[1]?.position ?? (gears + nozzle) / 2)
        : (gears + nozzle) / 2
      const exact: Record<number, number> = { 0: -20, 6: gears, 8: head }
      if (manual) Object.assign(exact, { 5: entry, 7: (gears + head) / 2, 9: (head + nozzle) / 2, 10: nozzle })
      return exact[pos] ?? this.tips[s.gate] ?? -20
    }
    const sensor = (name: string | undefined) => sensorPosition(s, name)
    const home =
      s.encoder_reference.endstop === 'encoder' ? s.layout.mmu_encoder : (sensor(s.encoder_reference.endstop) ?? 0)
    const toolhead = sensor('toolhead') ?? (gears + nozzle) / 2
    // Keep physical distances here; schematic parking gaps belong to drawing.
    // UNLOADED is an authoritative parked location, including after recovery.
    const parked =
      parkedAt(s, s.gate) === 'preload'
        ? preloadPark(s, home, sensor(endstopName(s.preload_reference.endstop)))
        : home + s.encoder_reference.parking
    const exact: Record<number, number> = { 0: parked, 5: sensor('extruder') ?? entry, 6: gears, 8: toolhead }
    if (manual)
      Object.assign(exact, {
        '-1': -20,
        1: home,
        2: home,
        3: (home + entry) / 2,
        4: entry,
        7: (gears + toolhead) / 2,
        9: (toolhead + nozzle) / 2,
        10: nozzle,
      })
    return exact[pos] ?? this.tips[s.gate] ?? -20
  }

  snapshot(): SceneState {
    const f = this.facts,
      m = f.printer.mmu,
      machine = f.printer.mmu_machine
    const units = Object.keys(machine.units),
      unit = machine.units[m.unit]
    if (!unit) throw Error(t('Errors.UnknownUnit'))
    // Unknown/legacy grip data cannot establish a constrained Bowden segment.
    // mmu.selector.grip is the printer variable; recordings made before it was captured carry filament_grip_state instead.
    const grip = m.selector?.grip
    const mmuGripped =
      unit.filament_always_gripped === true ||
      (grip !== undefined ? grip === 'Gripped' : [1, 2].includes(m.filament_grip_state ?? -1))
    const selected = this.slot(m.gate)
    if (!mmuGripped) {
      this.excess[selected] = 0
      delete this.bufferPositions[selected]
      delete this.latched[selected]
    }
    for (const g of this.unloaded) if (!((m.gate_status?.[g] ?? 0) >= 1)) this.unloaded.delete(g)
    const p = unit.toolhead.parameters,
      up = unit.parameters
    const bowden = unit.bowden_lengths[m.gate]
    const gateEndstop = short(up.gate_homing_endstop || '').replace(/_\d+$/, '')
    const preloadEndstop = short(up.gate_preload_endstop || '').replace(/_\d+$/, '')
    // An encoder on each gate is on the gate's own path, before the shared exit
    const encoderAt = !unit.encoders
      ? 20
      : gateEndstop === 'mmu_exit' && number(up.gate_endstop_to_encoder) < 0
        ? -5
        : 5
    const gateHome = gateEndstop === 'mmu_shared_exit' ? 10 : gateEndstop === 'encoder' ? encoderAt : 0
    const gears = gateHome + (finite(bowden) && bowden > 0 ? bowden : 700)
    const entry = gears,
      entrySensor = gears - number(p.toolhead_entry_to_extruder)
    const nozzle = gears + number(p.toolhead_extruder_to_nozzle, 50)
    const layout: PathLayout = {
      mmu_entry: -150,
      mmu_exit: 0,
      mmu_shared_exit: 10,
      mmu_encoder: encoderAt,
      extruder_entry: entry,
      extruder_gears: gears,
      nozzle,
      toolhead: nozzle - number(p.toolhead_sensor_to_nozzle, 20),
    }
    const sensors: Record<string, SensorReading> = {}
    for (const [name, value] of Object.entries(m.sensors)) {
      const key = short(name).replace(/_\d+$/, '')
      // With no bowden move Happy Hare reports the extruder sensor under this name as well: there is no such sensor
      if (key === 'mmu_shared_exit' && unit.require_bowden_move === false) continue
      const pos =
        key === 'extruder'
          ? entrySensor
          : key === 'toolhead'
            ? layout.toolhead
            : key === 'mmu_pre_gate'
              ? -150
              : ['filament_compression', 'filament_tension'].includes(key)
                ? entry
                : layout[key as keyof PathLayout]
      // Only the sensors the gate homes or preloads on have a known place; another gate sensor is drawn at a nominal one
      const assumed = ['mmu_exit', 'mmu_shared_exit'].includes(key) && key !== gateEndstop && key !== preloadEndstop
      sensors[name] = { state: value.triggered, enabled: value.enabled, position: finite(pos) ? pos : null, assumed }
    }
    // StallGuard has no persistent filament-presence reading.
    if (up.extruder_homing_endstop === 'mmu_gear_touch')
      sensors[`${m.unit}:mmu_gear_touch`] = { state: null, enabled: true, position: null }
    const macros: Record<string, unknown> = {}
    for (const [name, values] of Object.entries(f.macros || {}))
      for (const [key, value] of Object.entries(values)) macros[`macro:${name}:${key}`] = value
    const configuration: SceneState['configuration'] = {
      parameters: {},
      calibration: {},
      macros,
      sensors: Object.fromEntries(Object.entries(sensors).map(([n, v]) => [n, v.enabled])),
    }
    units.forEach((name, i) => {
      const u = machine.units[name]
      configuration.parameters[i] = {
        ...u.parameters,
        ...u.toolhead.parameters,
        form_tip_macro: machine.form_tip_macro,
        purge_macro: machine.purge_macro,
      }
      configuration.calibration[name] = { bowden_lengths: u.bowden_lengths }
    })
    const extruder = unit.extruder,
      residual = number(p.toolhead_residual_filament)
    const filament = {
      extruder: extruder.name,
      retracted_length: extruder.retracted_length,
      residual_mm: residual,
      fragment_mm: number(extruder.filament_cut_fragment ?? extruder.filament_remaining),
      retained_color: color(extruder.filament_remaining_color),
      incoming_color: color(
        m.gate === BYPASS
          ? String(m.bypass_filament?.color ?? m.active_filament?.color ?? '').slice(0, 6)
          : m.gate_color[m.gate],
      ),
      incoming_alpha:
        m.gate === BYPASS
          ? shadeAlpha(String(m.bypass_filament?.color ?? m.active_filament?.color ?? ''))
          : gateAlpha(m, m.gate),
    }
    // Positions run from the selected gate, whose Bowden length places the nozzle; what sits in the extruder moves with it.
    const shift = this.nozzles[extruder.name] === undefined ? 0 : nozzle - this.nozzles[extruder.name]
    this.nozzles[extruder.name] = nozzle
    if (shift && this.hotends[extruder.name]) {
      this.hotends[extruder.name].front += shift
      const kept = this.fragments[extruder.name]
      if (kept) {
        kept.start += shift
        kept.end += shift
      }
    }
    if (!this.hotends[extruder.name]) {
      this.hotends[extruder.name] = {
        extruded: 0,
        base: 0,
        front: nozzle - residual,
        plan: null,
        nozzle: filament.retained_color,
      }
      if (filament.fragment_mm > 0) {
        // Pushed up to the melt, unless Happy Hare reports where its cut end is
        const position = extruder.filament_cut_fragment_position
        const start = nozzle - (finite(position) ? position : residual + filament.fragment_mm)
        this.fragments[extruder.name] = {
          start,
          end: start + filament.fragment_mm,
          tip_shape: 'cone',
          color: filament.retained_color,
        }
      }
    }
    const hotend = this.hotends[extruder.name]
    if (!hotend.plan || hotend.plan.new_color !== filament.incoming_color) {
      const fragment = this.fragments[extruder.name]
      hotend.outlet = null
      hotend.plan = {
        start_mm: hotend.extruded,
        retained_mm: residual + (fragment ? fragment.end - fragment.start : 0),
        old_color: hotend.nozzle,
        new_color: filament.incoming_color,
        mix_mm: Math.max(0, residual),
      }
    }
    // Happy Hare names the loaded filament as what remains once it has purged it through: the melt is then that
    // colour, however small the purge. The outlet keeps the fade the purge left, which Happy Hare does not model
    if (
      m.filament_pos === 10 &&
      hotend.seenPos === 10 &&
      hotend.extruded > hotend.plan.start_mm &&
      hotend.seenRemaining !== filament.retained_color &&
      filament.retained_color === filament.incoming_color
    ) {
      hotend.nozzle = filament.retained_color
    }
    hotend.seenPos = m.filament_pos
    hotend.seenRemaining = filament.retained_color
    const devices: SceneState['devices'] = {},
      buffers: Record<string, BufferSummary> = {},
      object_status: SceneState['object_status'] = {}
    for (const name of units) {
      const u = machine.units[name]
      if (u.encoder) {
        const device = (encoder: MachineEncoder) => ({
          encoder_pos: encoder.distance,
          ...(this.encoderTurns && { rotation: this.encoderTurns[encoderTurnsKey(name, u, encoder)] || 0 }),
          resolution: encoder.parameters?.resolution,
        })
        // The unit's encoder is the selected gate's, where each gate has its own
        const own = name === m.unit ? gateEncoder(u, m.gate) : u.encoder
        devices[`${name}:encoder`] = device(own)
        for (const encoder of Object.values(u.encoders ?? {}))
          devices[`${name}:gate_encoder:${encoder.name}`] = { ...device(encoder), gates: encoder.gates }
        if (name === m.unit) object_status[`mmu_encoder ${own.name}`] = own.status || { encoder_pos: own.distance }
      }
      if (u.buffer) {
        const b = u.buffer,
          maximum = Math.max(0, number(b.buffer_maxrange)),
          range = clamp(number(b.buffer_range), 0, maximum)
        const rest =
          b.buffer_spring_state === 'tension' ? 0 : b.buffer_spring_state === 'compression' ? maximum : maximum / 2
        const occupied = u.gates.includes(m.gate) && (this.tips[m.gate] ?? -1) >= 0
        let displacement = this.bufferPositions[m.gate] ?? rest
        if (!occupied) displacement = rest
        if (b.proportional && finite(b.value)) {
          // Preserve modeled overtravel only outside the switch interval.
          const low = (maximum - range) / 2,
            high = (maximum + range) / 2
          if (displacement >= low && displacement <= high)
            displacement = maximum / 2 + (clamp(b.value, -1, 1) * range) / 2
        } else {
          const slack = Math.max(0, this.latched[m.gate] || 0)
          if (u.sensors.some((n) => short(n) === 'filament_tension' && sensors[n]?.state === true))
            displacement = Math.min(displacement, (maximum - range) / 2 + slack)
          if (u.sensors.some((n) => short(n) === 'filament_compression' && sensors[n]?.state === true))
            displacement = Math.max(displacement, (maximum + range) / 2 - slack)
        }
        if (occupied && this.bufferPositions[m.gate] == null) this.bufferPositions[m.gate] = displacement
        const modeled = occupied ? this.bufferPositions[m.gate] : rest
        const travel = clamp(displacement, 0, maximum)
        devices[`${name}:buffer`] = {
          maximum,
          range,
          rest,
          spring: b.buffer_spring_state,
          occupied,
          proportional: b.proportional,
          value: b.value,
          travel,
          displacement,
          modeled_displacement: modeled,
          excess: modeled - clamp(modeled, 0, maximum),
          latched: occupied ? this.latched[m.gate] || 0 : 0,
        }
        buffers[b.name] = {
          gates: u.gates,
          maxrange: maximum,
          range,
          spring: b.buffer_spring_state,
          travel: { [m.gate]: travel },
          excess: { [m.gate]: displacement - travel },
          tension_travel: (maximum - range) / 2,
          compression_travel: (maximum + range) / 2,
        }
        if (name === m.unit) object_status[`mmu_buffer ${b.name}`] = null
      }
      const extruderStatus = Object.fromEntries(
        [
          'extruder_name',
          'extruder_filament_remaining',
          'filament_cut_fragment',
          'filament_cut_fragment_position',
          'filament_remaining_color',
          'filament_remaining_material',
          'filament_remaining_temp',
        ]
          .filter((key) => u.extruder[key] !== undefined)
          .map((key) => [key, u.extruder[key]]),
      )
      if (name === m.unit)
        object_status[`mmu_extruder ${u.extruder.name}`] = Object.keys(extruderStatus).length ? extruderStatus : null
    }
    const vars = f.macros?.[machine.form_tip_macro + '_VARS'] || f.macros?.[machine.form_tip_macro] || {}
    const cutters: Cutter[] = finite(vars.blade_pos)
      ? [{ kind: 'toolhead', position: nozzle - vars.blade_pos, before_extruder: vars.cutter_before_extruder }]
      : []
    // The cutter at the MMU is drawn a fixed distance beyond the gate homing endstop; blade is where it cuts
    if (machine.mmu_cutter)
      cutters.push({
        kind: 'mmu',
        position: gateHome + MMU_BLADE,
        blade: gateHome + number(machine.mmu_cutter.blade_pos, MMU_BLADE),
        blade_pos: finite(machine.mmu_cutter.blade_pos) ? machine.mmu_cutter.blade_pos : null,
        cut_length: finite(machine.mmu_cutter.cut_length) ? machine.mmu_cutter.cut_length : null,
      })
    const state: SceneState = {
      unit: m.unit,
      units,
      unit_layouts: units.map((name) => ({
        name,
        gates: machine.units[name].gates,
        selector_type: machine.units[name].selector_type || null,
        buffer: machine.units[name].buffer?.name ?? null,
      })),
      unit_gates: unit.gates,
      selector_type: unit.selector_type || null,
      has_per_gate_heaters: unit.has_per_gate_heaters === true,
      tool: m.tool,
      gate: m.gate,
      filament_pos: m.filament_pos,
      filament_position: finite(m.filament_position) ? m.filament_position : null,
      filament_pos_name: positions[m.filament_pos] || 'UNKNOWN',
      tips: this.tips,
      tails: this.tips.map(() => null),
      tip_shapes: this.shapes,
      hair_lengths: this.hairLengths,
      gate_colors: m.gate_color.map(color),
      gate_color_alpha: m.gate_color.map((_, gate) => gateAlpha(m, gate)),
      gate_status: m.gate_status || [],
      layout,
      sensors,
      active_sensors: m.active_sensors,
      spool_percentages: m.gate_color.map((_, gate) =>
        spoolPercentage(m.gate_initial_weight?.[gate], m.gate_remaining_weight?.[gate]),
      ),
      gate_map: {
        filament_name: m.gate_filament_name,
        material: m.gate_material,
        vendor: m.gate_vendor,
        td: m.gate_td,
        temperature: m.gate_temperature,
        spool_id: m.gate_spool_id,
        speed_override: m.gate_speed_override,
        rfid: m.gate_spool_rfid,
        ttg_map: m.ttg_map,
        endless_spool_groups: m.endless_spool_groups,
        initial_weight: m.gate_initial_weight,
        remaining_weight: m.gate_remaining_weight,
      },
      unit_sensors: unit.sensors,
      devices,
      buffers,
      object_status,
      ...(m.sync_feedback_state !== undefined || m.flowguard !== undefined
        ? {
            flow: {
              print_state: m.print_state,
              sync_mode: m.sync_mode,
              sync_feedback_state: m.sync_feedback_state,
              sync_feedback_flow_rate: m.sync_feedback_flow_rate,
              sync_feedback_flow_rate_calibrated: m.sync_feedback_flow_rate_calibrated,
              sync_feedback_rd_correction: m.sync_feedback_rd_correction,
              flowguard: m.flowguard,
              tangle_prevention: m.tangle_prevention,
            },
          }
        : {}),
      configuration,
      filament,
      cutters,
      cutter_pressed: this.cutter,
      mmu_cutter_pressed: this.mmuCutter,
      mmu_offcut: this.mmuOffcut,
      espoolers: Object.assign({}, ...Object.values(machine.units).map((u) => u.espooler?.operations || {})),
      toolhead_name: toolheadName(unit.toolhead.display_name),
      extruder_target_temperature: finite(extruder.target_temperature) ? extruder.target_temperature : null,
      nozzle_diameter: nozzleSize(extruder.nozzle_diameter),
      no_bowden_move: unit.require_bowden_move === false,
      mmu_gripped: mmuGripped,
      synced: m.sync_mode === 1 || m.sync_mode === 3,
      drive_motors: m.drive_motors,
      motors: this.motors,
      encoder_reference: {
        endstop: up.gate_homing_endstop,
        offset: up.gate_endstop_to_encoder,
        parking: number(up.gate_parking_distance),
        overshoot: this.overshoot[selected] || 0,
      },
      unloaded_gates: [...this.unloaded],
      fed_in_gates: [...this.inserted],
      preload_reference: {
        endstop: up.gate_preload_endstop || up.gate_homing_endstop,
        parking: number(up.gate_preload_parking_distance, number(up.gate_parking_distance)),
      },
      retained_segment: this.fragments[extruder.name] || null,
      extruded_mm: hotend.extruded,
      purge_base_mm: hotend.base,
      purge_transition: hotend.plan,
      td1: {
        devices: units.flatMap((name) =>
          machine.units[name].gates.map((_, index) => machine.units[name].td1_devices?.[index] || ''),
        ),
        colors: m.gate_td1_color || [],
        modes: m.td1 || [],
      },
      nfc: {
        pending: m.pending_nfc_tag,
        spool_id: m.pending_spool_id ?? null,
        deadline: m.pending_spool_id_timeout ?? null,
        td1: m.pending_td1 ?? null,
        driver: (this.pendingTimer = pendingDriver(this.pendingTimer, m)).driver,
        timeout: number(machine.parameters?.spoolman_pending_id_timeout, null),
        readers: m.nfc ?? null,
      },
      nozzle_color: hotend.nozzle,
      nozzle_outlet_color: hotend.outlet ?? purgeOutletColor({ purge_transition: hotend.plan }, hotend.extruded),
      bowden_unabsorbed_mm:
        (devices[`${m.unit}:buffer`] as BufferDevice | undefined)?.excess ?? (this.excess[selected] || 0),
      sensor_conflicts: [],
    }
    return copy(this.withBypass(state))
  }

  // The bypass as the slot after the last gate: in the unit that shows it, else in a unit of its own on the right
  withBypass(state: SceneState): SceneState {
    const f = this.facts,
      m = f.printer.mmu,
      machine = f.printer.mmu_machine,
      slot = machine.num_gates
    const selected = m.gate === BYPASS,
      owner = Object.keys(machine.units).find((name) => machine.units[name].has_bypass) ?? null
    // Happy Hare keeps the bypass filament only while the bypass is selected
    const filament = selected ? (m.bypass_filament ?? m.active_filament ?? {}) : {}
    // Offered up to the extruder gears it is there before anything is loaded
    const tip = selected ? (this.tips[slot] ?? -20) : -20,
      loaded = selected && (m.filament_pos > 0 || tip >= 0)
    const add = <T>(array: T[] | undefined, value: T): T[] => {
      const all = [...(array || [])]
      while (all.length < slot) all.push(undefined as T)
      all[slot] = value
      return all
    }
    const translucent = /^[0-9a-f]{8}$/i.test(filament.color || '')
    const shade = color(String(filament.color || '').slice(0, 6))
    const map = state.gate_map
    // A bypass of its own has none of the selected unit's hardware on its path, only the toolhead's sensors
    if (selected && !owner) {
      const toolhead = (name: string) => ['extruder', 'toolhead'].includes(short(name))
      state = {
        ...state,
        sensors: Object.fromEntries(Object.entries(state.sensors).filter(([name]) => toolhead(name))),
        active_sensors: state.active_sensors?.filter(toolhead),
        unit_sensors: state.unit_sensors?.filter(toolhead),
        devices: {},
        cutters: state.cutters?.filter((cutter) => cutter.kind !== 'mmu'),
        mmu_gripped: false,
        synced: false,
      }
    }
    return {
      ...state,
      num_gates: slot,
      bypass_gate: slot,
      bypass_colored: Boolean(filament.color),
      gate: selected ? slot : state.gate,
      rack_unit: selected && !owner ? BYPASS_UNIT : state.unit,
      unit_layouts: [
        ...state.unit_layouts.map((layout) =>
          layout.name === owner ? { ...layout, gates: [...layout.gates, slot] } : layout,
        ),
        ...(owner
          ? []
          : [{ name: BYPASS_UNIT, gates: [slot], selector_type: 'LinearSelector', buffer: null, bypass: true }]),
      ],
      unit_gates: selected && !owner ? [slot] : state.unit === owner ? [...state.unit_gates, slot] : state.unit_gates,
      selector_type: selected && !owner ? 'LinearSelector' : state.selector_type,
      tips: add(state.tips, tip),
      tails: add(state.tails, null),
      tip_shapes: add(state.tip_shapes, state.tip_shapes[slot] ?? state.tip_shapes[0] ?? 'cone'),
      hair_lengths: add(state.hair_lengths, state.hair_lengths[slot] ?? 15),
      gate_colors: add(state.gate_colors, shade),
      gate_color_alpha: add(
        state.gate_color_alpha,
        translucent ? filament.color!.slice(6).toLowerCase() : shade === DEFAULT_COLOR ? DEFAULT_ALPHA : '',
      ),
      td1: { ...state.td1, devices: add(state.td1.devices, '') },
      gate_status: add(state.gate_status, loaded ? 1 : 0),
      spool_percentages: add(state.spool_percentages, null),
      gate_map: {
        ...map,
        filament_name: add(map.filament_name, filament.filament_name ?? ''),
        material: add(map.material, filament.material ?? ''),
        vendor: add(map.vendor, filament.vendor ?? ''),
        temperature: add(map.temperature, filament.temperature ?? null),
        spool_id: add(map.spool_id, filament.spool_id ?? -1),
      },
    }
  }
}
