/*
 * Happy Hare Console
 * Live machine description
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Live mode builds the machine description from state Klipper already exposes: configfile.settings
 *       (startup values), mmu.config_changes (later MMU_TEST_CONFIG edits) and save_variables (calibration)
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// No Happy Hare specific configuration object is needed.
import type { Machine, MachineBuffer, MachineEncoder, MachineUnit, Parameters, PrinterObjects } from './types.ts'

// A unit as it is made here: its encoder's reading comes with the status
type LiveEncoder = Omit<MachineEncoder, 'distance'> & { distance?: number }
interface LiveUnit extends Omit<MachineUnit, 'toolhead' | 'encoder' | 'encoders' | 'buffer'> {
  heaters: unknown[]
  toolhead: { name: string; display_name?: string; parameters: Parameters }
  encoder: LiveEncoder | null
  encoders?: Record<string, LiveEncoder>
  buffer: MachineBuffer | null
}
interface LiveMachine extends Omit<Machine, 'units'> {
  units: Record<string, LiveUnit>
  park_macro: string
}

const GATE_SENSOR = /^mmu_(entry|exit)$/
const SHARED_SENSOR = /^(extruder|toolhead)$/
const BUFFER_SENSOR = /^filament_(compression|tension|proportional)$/
const UNREGISTERED = /^mmu_(pre_gate|gate|gear)$/ // Reported as active but never part of the sensor map
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value ? [value] : [])
// A list option as Klipper reports it, or as it was written
const listed = (value: unknown) =>
  (Array.isArray(value) ? value : String(value ?? '').split(',')).map((name) => String(name).trim())
// A setting that is text where it is set
const text = (value: unknown) => value as string | undefined
const first = (name: unknown) =>
  String(name || '')
    .trim()
    .split(/\s+/)[0]

export function effective(objects: Pick<PrinterObjects, 'configfile' | 'mmu'>, section: string): Parameters {
  const key = section.toLowerCase() // Klipper keys settings by lower-case section name
  return { ...objects.configfile?.settings?.[key], ...objects.mmu?.config_changes?.[key] }
}

export function liveMachine(objects: PrinterObjects): LiveMachine | null {
  const settings = objects.configfile?.settings,
    names = list(settings?.mmu_machine?.units)
  if (!settings || !names.length) return null
  const variables = objects.save_variables?.variables || {}
  const machineParameters = effective(objects, 'mmu_parameters')
  const units: Record<string, LiveUnit> = {}
  let gate = 0
  for (const name of names.map(String)) {
    const unit = effective(objects, `mmu_unit ${name}`),
      count = Number(unit.num_gates) || 0
    const gates = Array.from({ length: count }, (_, i) => gate + i)
    const heaters = list(unit.filament_heaters).filter(Boolean)
    const toolhead = text(unit.toolhead) || 'default',
      bufferName = text(unit.buffer) || (unit.filament_buffer ? name : ''),
      encoderNames = listed(unit.encoder).filter(Boolean),
      encoderName = encoderNames[0] || name,
      configured = (encoder: string) => effective(objects, `mmu_encoder ${encoder}`).encoder_resolution
    // An encoder on each gate: one name per gate, the same name where gates share a wheel
    const perGate = [...new Set(encoderNames)].filter((encoder) => settings[`mmu_encoder ${encoder}`.toLowerCase()])
    const buffer = settings[`mmu_buffer ${bufferName}`.toLowerCase()]
      ? effective(objects, `mmu_buffer ${bufferName}`)
      : null
    const lengths = list(variables[`mmu_${name}_bowden_lengths`])
    units[name] = {
      gates,
      selector_type: text(unit.selector_type),
      has_bypass: !!Number(unit.show_bypass),
      td1_devices: listed(unit.td1_devices),
      filament_always_gripped: !!Number(unit.filament_always_gripped),
      require_bowden_move: unit.require_bowden_move === undefined ? undefined : !!Number(unit.require_bowden_move),
      has_per_gate_heaters: heaters.length > 0,
      heaters: heaters.length ? heaters : [unit.filament_heater || ''],
      parameters: { ...unit, ...effective(objects, `mmu_unit_parameters ${name}`) },
      toolhead: {
        name: toolhead,
        display_name: text(effective(objects, `mmu_toolhead ${toolhead}`).display_name),
        parameters: effective(objects, `mmu_toolhead ${toolhead}`),
      },
      extruder: { name: text(unit.extruder_name) || 'extruder' },
      bowden_lengths: Object.fromEntries(gates.map((g, i) => [String(g), (lengths[i] as number | undefined) ?? -1])),
      sensors: [],
      encoder: settings[`mmu_encoder ${encoderName}`.toLowerCase()]
        ? {
            name: encoderName,
            // The calibrated resolution is saved; the configured one is only the starting point
            parameters: {
              resolution: (variables[`mmu_${name}_encoder_resolution`] ?? configured(encoderName)) as
                number | undefined,
            },
          }
        : null,
      ...(perGate.length > 1 && {
        encoders: Object.fromEntries(
          perGate.map((encoder) => [
            encoder,
            {
              name: encoder,
              parameters: { resolution: configured(encoder) as number | undefined },
              gates: gates.filter((_, i) => encoderNames[i] === encoder),
            },
          ]),
        ),
      }),
      buffer: buffer && {
        name: bufferName,
        proportional: 'analog_pin' in buffer,
        buffer_range: buffer.buffer_range as number | undefined,
        buffer_maxrange: buffer.buffer_maxrange as number | undefined,
        buffer_spring_state: text(buffer.buffer_spring_state),
      },
    }
    gate += count
  }
  // As Klipper decides it: a post-unload extension that names a cutter
  const extension = settings['gcode_macro _mmu_sequence_vars']?.variable_user_post_unload_extension
  // The variable as it is now, where it is subscribed to; else as configured
  const cutter = (name: string) => {
    const value = Number(
      objects['gcode_macro _MMU_SERVO_CUTTER_VARS']?.[name] ??
        settings['gcode_macro _mmu_servo_cutter_vars']?.[`variable_${name}`],
    )
    return Number.isFinite(value) ? value : null
  }
  const mmu_cutter = String(extension || '')
    .toLowerCase()
    .includes('cut')
    ? { blade_pos: cutter('blade_pos'), cut_length: cutter('cut_length') }
    : null
  return {
    num_gates: gate,
    units,
    parameters: machineParameters,
    mmu_cutter,
    form_tip_macro: first(machineParameters.form_tip_macro),
    purge_macro: first(machineParameters.purge_macro),
    park_macro: first(machineParameters.park_macro),
  }
}

// The active sensor map is keyed by short names for the selected gate. Rebuild the
// qualified names the scene uses: shared toolhead sensors, per-gate switches, buffer sensors
// (named for the buffer, which units may share) and per-unit devices.
export function qualifySensors(
  sensors: Record<string, boolean | null> | null | undefined,
  unit: string,
  gate: number,
  buffer?: string,
  toolhead = 'default',
) {
  const result: Record<string, { triggered: boolean | null; enabled: boolean }> = {}
  for (const [name, value] of Object.entries(sensors || {})) {
    if (UNREGISTERED.test(name)) continue
    const key = SHARED_SENSOR.test(name)
      ? `${toolhead}:${name}`
      : GATE_SENSOR.test(name)
        ? `${name}_${gate}`
        : BUFFER_SENSOR.test(name)
          ? `${buffer || unit}:${name}`
          : `${unit}:${name}`
    result[key] = { triggered: value, enabled: value !== null }
  }
  return result
}
