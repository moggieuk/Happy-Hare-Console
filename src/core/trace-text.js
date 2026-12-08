/*
 * Happy Hare Console
 * Trace text
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The words for a step and for the scene's labels: trace rows, headings, changes and tooltips
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { isBypass } from './bypass.ts'
import { round1 } from './util.ts'

// The complete gate map entry for one spool, one "label: value" line each. Unset values are left out.
const gateStatusNames = { '-1': 'Unknown', 0: 'Empty', 1: 'Available', 2: 'Available from buffer' }
const gateValue = (value) => value !== undefined && value !== null && value !== '' && value !== -1
export function spoolTooltip(state, index) {
  const map = state.gate_map || {},
    at = (name) => map[name]?.[index]
  const lines = [
    isBypass(state, index)
      ? `Bypass · ${state.gate !== index ? 'Not selected' : state.filament_pos > 0 ? 'Loaded' : 'Selected'}`
      : `Gate ${index} · ${gateStatusNames[state.gate_status?.[index]] ?? 'Unknown'}`,
  ]
  const add = (label, value, unit = '') => {
    if (gateValue(value)) lines.push(`${label}: ${value}${unit}`)
  }
  add('Material', at('material'))
  add('Filament', at('filament_name'))
  add('Vendor', at('vendor'))
  const bypass = isBypass(state, index)
  if (!bypass || state.bypass_colored)
    add('Color', state.gate_colors?.[index] && `#${state.gate_colors[index]}${state.gate_color_alpha?.[index] || ''}`)
  add('Temperature', at('temperature'), ' °C')
  if (at('speed_override') !== 100) add('Speed override', at('speed_override'), '%')
  add('Spool ID', at('spool_id'))
  add('TD', at('td'))
  add('RFID', at('rfid'))
  const initial = at('initial_weight'),
    remaining = at('remaining_weight'),
    percent = state.spool_percentages?.[index]
  if (!bypass)
    lines.push(
      Number.isFinite(percent) && initial > 0 && remaining >= 0
        ? `Weight: ${remaining} of ${initial} g (${Math.round(percent)}%)`
        : 'Weight: unavailable',
    )
  const tools = (map.ttg_map || []).flatMap((gate, tool) => (gate === index ? [`T${tool}`] : []))
  if (tools.length) lines.push(`Tool: ${tools.join(', ')}`)
  add('Endless spool group', at('endless_spool_groups'))
  return lines.join('\n')
}

// "Positioning selector 4.2 → 46.2 mm (0.19s)", "Move selector servo 140 → 30°"
export function selectorSummary(event) {
  const { start = {}, outcome = {} } = event.telemetry || {}
  const value = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
  const range = (from, to, unit) =>
    Number.isFinite(from) && Number.isFinite(to) ? ` ${value(from)} → ${value(to)}${unit}` : ''
  const text =
    (event.label || 'Selector movement') +
    (start.actuator === 'servo'
      ? range(start.position_angle_deg, outcome.position_angle_deg ?? start.target_angle_deg, '°')
      : range(start.position_mm, outcome.position_mm ?? start.target_position_mm, ' mm'))
  return outcome.elapsed_s > 0 ? `${text} (${outcome.elapsed_s.toFixed(2)}s)` : text
}

// The notice for a selector move: up from the move through the gate-selection slide that follows a
// stepper move, and until the console leaves that gate change. Following the stream at rest, a selector
// move that is not about to slide (a lone servo move) does not leave it behind.
export function selectorNotice(events, event, playing, following) {
  const index = events.indexOf(event)
  if (event.kind === 'selector_move')
    return playing || !following || events[index + 1]?.kind === 'gate_changed'
      ? `Selector: ${selectorSummary(event)}`
      : null
  const previous = events[index - 1]
  return event.kind === 'gate_changed' && previous?.kind === 'selector_move' && previous.actuator === 'stepper'
    ? `Selector: ${selectorSummary(previous)} · Gate ${event.before?.gate} → ${event.state?.gate}`
    : null
}

// A state update as the status subscription would list it: [object heading, [[field, value as JSON], ...]] for each
// object changed, in the order first met. The recording keeps the full path/value records.
export function changeRows(changes) {
  const rows = new Map()
  for (const { path, value, remove } of changes) {
    const heading = path.length > 2 ? `${path[0]}['${path[1]}']` : path[0]
    if (!rows.has(heading)) rows.set(heading, [])
    rows
      .get(heading)
      .push([path.slice(path.length > 2 ? 2 : 1).join('.'), remove ? '(removed)' : JSON.stringify(value)])
  }
  return [...rows]
}

// Where a move took the toolhead, as the trace lists it
export function toolheadText(path) {
  const at = (point) => point.map((value) => Number(value.toFixed(2))).join(', ')
  return (
    `TOOLHEAD: (${at(path.from)}) → (${at(path.to)})` +
    (Number.isFinite(path.speed_mm_s) ? ` · speed=${path.speed_mm_s.toFixed(1)}` : '') +
    (Number.isFinite(path.acceleration_mm_s2) ? ` · accel=${Math.round(path.acceleration_mm_s2)}` : '')
  )
}

// What a step is called in the header. A G0 or G1 is named by what it moved: the trace has the line itself.
// `step` is a replayed event, or the start record of a move still under way
export function stepHeading(step) {
  const label = step.label || step.telemetry?.start?.label || '',
    start = step.telemetry?.start || step
  const command = /^G[01]\b/i.test(label) ? label.slice(0, 2).toUpperCase() : null
  if (step.kind === 'toolhead')
    return /^G[01]$/i.test(step.command || '') ? `${step.command.toUpperCase()} · TOOLHEAD` : label
  if ((step.source || start.source) !== 'mmu_gcode' || !command) return label
  const mode = start.motor_mode || 'extruder'
  const motors = mode === 'synced' ? 'GEAR+EXTRUDER' : mode.toUpperCase()
  return `${command} · ${motors}${step.toolhead ? '+TOOLHEAD' : ''}`
}

export function traceText(event) {
  let type =
    {
      state: 'state changed',
      gate_changed: 'gate changed',
      gate_emptied: 'gate emptied',
      move_completed: 'move completed',
      selector_move: 'selector',
      selector_completed: 'selector',
    }[event.kind] || event.kind
  if (event.kind === 'movement') {
    const source = event.source || event.telemetry?.start?.source
    type = event.homing ? 'homing move' : source === 'mmu_gcode' ? 'G1' : 'move'
  }
  if (event.kind === 'toolhead') type = event.command
  const prefix = `${event.seq} · ${event.time.toFixed(2)}s · ${type} · `
  if (event.kind === 'config') return prefix + configurationObjects(event.changes).join(' · ')
  if (event.kind === 'selector_move') return prefix + selectorSummary(event)
  if (event.kind === 'toolhead') return prefix + toolheadText(event.toolhead)
  if (event.kind !== 'movement') return prefix + event.label
  const start = event.telemetry?.start
  let motor = start?.motor_mode || event.motor_mode
  if (!motor) {
    const names = Object.keys(event.motors || {}).filter((n) => event.motors[n] !== 0)
    const gear = names.some((n) => /gear/i.test(n))
    const extruder = names.some((n) => /extruder/i.test(n))
    motor = gear && extruder ? 'gear+extruder' : gear ? 'gear' : extruder ? 'extruder' : 'move'
  }
  const name = motor === 'synced' ? 'SYNCED GEAR+EXTRUDER' : motor.toUpperCase()
  const number = (v) => (Number.isFinite(v) ? v.toFixed(1) : '?')
  const distance = event.distance ?? event.requested
  let text
  if (event.homing) {
    const result = event.homed === true ? 'Homed' : event.homed === false ? 'Did not home' : 'Homing result unknown'
    text = `${name}: ${result} after ${number(event.distance)}mm`
    if (event.requested != null) text += ` | requested: dist=${number(event.requested)}`
  } else text = `${name}: dist=${number(distance)}mm`
  if (Number.isFinite(event.speed)) text += ` · speed=${number(event.speed)}`
  if (Number.isFinite(event.acceleration)) text += ` · accel=${number(event.acceleration)}`
  if (event.homing && event.endstop) text += ` · endstop=${event.endstop}`
  if (event.error) text += ` · error: ${event.error}`
  return prefix + text
}

export function configurationLabel(name) {
  if (name.startsWith('macros.macro:')) return name.slice(13).replace(':', '.')
  if (name.startsWith('parameters.')) return name.replace(/^parameters\.(\d+)\./, 'Unit $1 · ')
  if (name.startsWith('sensors.')) return name.slice(8) + ' enabled'
  return name
}

// The Klipper objects a config step changed, each once: the variables are in the telemetry details
function configurationObjects(changes) {
  return [
    ...new Set(
      (changes || []).map(({ name }) => {
        const [root, next] = name.split('.')
        if (root === 'printer' && next) return next
        if (root === 'macros' && next) return `gcode_macro ${next.replace(/^macro:/, '').split(':')[0]}`
        return root
      }),
    ),
  ]
}

export function bowdenLengthLabel(state) {
  if (isBypass(state, state.gate)) return 'Bowden · Bypass'
  if (state.no_bowden_move) return 'Bowden · No fast bowden move'
  const length = state.configuration?.calibration?.[state.unit]?.bowden_lengths?.[state.gate]
  return state.gate >= 0 && Number.isFinite(length) && length > 0
    ? `Bowden · ${round1(length)}mm`
    : 'Bowden · Uncalibrated length'
}
// Only a status subscription reports how far a Bowden move has got
export const bowdenProgressLabel = (state) =>
  Number.isFinite(state.bowden_progress) && state.bowden_progress >= 0
    ? `${Math.round(state.bowden_progress)}% travelled`
    : ''

// The park retraction Happy Hare recorded for the extruder, or nothing when there is none
export function retractionLabel(state) {
  const retracted = Number(state.filament?.retracted_length)
  return retracted > 0 ? `(Retraction · ${Math.round(retracted * 10) / 10}mm)` : ''
}

export function excessFilamentLabel(excess) {
  return `${excess > 0 ? 'compression' : 'tension'} · ${excess > 0 ? '+' : ''}${excess.toFixed(1)}mm`
}
