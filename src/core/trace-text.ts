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
import { finite, round1 } from './util.ts'
import { key, t } from './i18n.ts'
import type { MessageKey } from './i18n.ts'
import type { ConfigChange, ReplayEvent, SceneState, StateChange, ToolheadPath } from './types.ts'

// A step, or the start record of a move still under way
type Step = Pick<ReplayEvent, 'kind' | 'label' | 'telemetry' | 'command' | 'source' | 'toolhead' | 'motor_mode'>

// The complete gate map entry for one spool, one "label: value" line each. Unset values are left out.
const gateStatusNames: Record<string, MessageKey> = {
  '-1': key('Scene.Gates.Unknown'),
  0: key('Scene.Gates.Empty'),
  1: key('Scene.Gates.Available'),
  2: key('Scene.Gates.Buffered'),
}
const gateValue = (value: unknown) => value !== undefined && value !== null && value !== '' && value !== -1
export function spoolTooltip(
  state: Partial<
    Pick<
      SceneState,
      | 'gate_map'
      | 'gate'
      | 'filament_pos'
      | 'gate_status'
      | 'bypass_gate'
      | 'bypass_colored'
      | 'gate_colors'
      | 'gate_color_alpha'
      | 'spool_percentages'
    >
  >,
  index: number,
) {
  const map = state.gate_map || {},
    at = (name: keyof typeof map) => map[name]?.[index]
  const lines = [
    isBypass(state, index)
      ? state.gate !== index
        ? t('Scene.Gates.BypassNotSelected')
        : (state.filament_pos ?? 0) > 0
          ? t('Scene.Gates.BypassLoaded')
          : t('Scene.Gates.BypassSelected')
      : t(gateStatusNames[String(state.gate_status?.[index])] ?? 'Scene.Gates.Unknown', { gate: index }),
  ]
  // i18n: every message of Spool
  const add = (label: MessageKey, value: unknown) => {
    if (gateValue(value)) lines.push(t(label, { value: String(value) }))
  }
  add('Spool.Material', at('material'))
  add('Spool.Filament', at('filament_name'))
  add('Spool.Vendor', at('vendor'))
  const bypass = isBypass(state, index)
  if (!bypass || state.bypass_colored)
    add(
      'Spool.Color',
      state.gate_colors?.[index] && `#${state.gate_colors[index]}${state.gate_color_alpha?.[index] || ''}`,
    )
  add('Spool.Temperature', at('temperature'))
  if (at('speed_override') !== 100) add('Spool.SpeedOverride', at('speed_override'))
  add('Spool.SpoolId', at('spool_id'))
  add('Spool.Td', at('td'))
  add('Spool.Rfid', at('rfid'))
  const initial = at('initial_weight'),
    remaining = at('remaining_weight'),
    percent = state.spool_percentages?.[index]
  if (!bypass)
    lines.push(
      finite(percent) && finite(initial) && finite(remaining) && initial > 0 && remaining >= 0
        ? t('Spool.Weight', { remaining, initial, percent: Math.round(percent) })
        : t('Spool.WeightUnavailable'),
    )
  const tools = (map.ttg_map || []).flatMap((gate, tool) => (gate === index ? [`T${tool}`] : []))
  if (tools.length) lines.push(t('Spool.Tool', { tools: tools.join(', ') }))
  // A group of one has no other spool to go on to
  const group = at('endless_spool_groups')
  if (gateValue(group) && (map.endless_spool_groups || []).filter((other) => other === group).length < 2)
    lines.push(t('Spool.EndlessSpoolAlone'))
  else add('Spool.EndlessSpoolGroup', group)
  return lines.join('\n')
}

// "Positioning selector 4.2 → 46.2 mm (0.19s)", "Move selector servo 140 → 30°"
export function selectorSummary(event: Pick<ReplayEvent, 'telemetry' | 'label'>) {
  const { start, outcome } = event.telemetry || {}
  const value = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
  const range = (from: number | undefined, to: number | undefined, unit: MessageKey) =>
    finite(from) && finite(to) ? ' ' + t(unit, { from: value(from), to: value(to) }) : ''
  const text =
    (event.label || t('Trace.Selector.Movement')) +
    (start?.actuator === 'servo'
      ? range(
          start.position_angle_deg,
          outcome?.position_angle_deg ?? start.target_angle_deg,
          key('Trace.Selector.Angle'),
        )
      : range(start?.position_mm, outcome?.position_mm ?? start?.target_position_mm, key('Trace.Selector.Distance')))
  const elapsed = outcome?.elapsed_s ?? 0
  return elapsed > 0 ? t('Trace.Selector.Elapsed', { text, seconds: elapsed.toFixed(2) }) : text
}

// The notice for a selector move: up from the move through the gate-selection slide that follows a
// stepper move, and until the console leaves that gate change. Following the stream at rest, a selector
// move that is not about to slide (a lone servo move) does not leave it behind.
export function selectorNotice(events: ReplayEvent[], event: ReplayEvent, playing: boolean, following: boolean) {
  const index = events.indexOf(event)
  if (event.kind === 'selector_move')
    return playing || !following || events[index + 1]?.kind === 'gate_changed'
      ? t('Scene.Selector', { summary: selectorSummary(event) })
      : null
  const previous = events[index - 1]
  return event.kind === 'gate_changed' && previous?.kind === 'selector_move' && previous.actuator === 'stepper'
    ? [
        t('Scene.Selector', { summary: selectorSummary(previous) }),
        t('Common.GateChange', { from: String(event.before?.gate), to: String(event.state?.gate) }),
      ].join(' · ')
    : null
}

// A state update as the status subscription would list it: [object heading, [[field, value as JSON], ...]] for each
// object changed, in the order first met. The recording keeps the full path/value records.
export function changeRows(changes: StateChange[]) {
  const rows = new Map<string, [string, string][]>()
  for (const { path, value, remove } of changes) {
    const heading = path.length > 2 ? `${path[0]}['${path[1]}']` : path[0]
    const fields = rows.get(heading) ?? []
    rows.set(heading, fields)
    fields.push([path.slice(path.length > 2 ? 2 : 1).join('.'), remove ? t('Trace.Removed') : JSON.stringify(value)])
  }
  return [...rows]
}

// Where a move took the toolhead, as the trace lists it
export function toolheadText(path: ToolheadPath) {
  const at = (point: number[]) => point.map((value) => Number(value.toFixed(2))).join(', ')
  return (
    t('Trace.Toolhead', { from: at(path.from), to: at(path.to) }) +
    (finite(path.speed_mm_s) ? ' · ' + t('Trace.Speed', { speed: path.speed_mm_s.toFixed(1) }) : '') +
    (finite(path.acceleration_mm_s2)
      ? ' · ' + t('Trace.Acceleration', { acceleration: Math.round(path.acceleration_mm_s2) })
      : '')
  )
}

// What a step is called in the header. A G0 or G1 is named by what it moved: the trace has the line itself.
// `step` is a replayed event, or the start record of a move still under way
export function stepHeading(step: Omit<Step, 'kind'> & Partial<Pick<Step, 'kind'>>) {
  const label = step.label || step.telemetry?.start?.label || '',
    start: Pick<Step, 'source' | 'motor_mode'> = step.telemetry?.start || step
  const command = /^G[01]\b/i.test(label) ? label.slice(0, 2).toUpperCase() : null
  if (step.kind === 'toolhead')
    return /^G[01]$/i.test(step.command || '') ? `${(step.command || '').toUpperCase()} · TOOLHEAD` : label
  if ((step.source || start.source) !== 'mmu_gcode' || !command) return label
  const mode = start.motor_mode || 'extruder'
  const motors = mode === 'synced' ? 'GEAR+EXTRUDER' : mode.toUpperCase()
  return `${command} · ${motors}${step.toolhead ? '+TOOLHEAD' : ''}`
}

// The kinds of step the trace names in its own words, each with the kind it is styled as
const KINDS: Record<string, [kind: string, name: MessageKey]> = {
  state: ['state', key('Trace.Kinds.State')],
  gate_changed: ['gate_changed', key('Trace.Kinds.GateChanged')],
  gate_emptied: ['gate_emptied', key('Trace.Kinds.GateEmptied')],
  move_completed: ['move_completed', key('Trace.Kinds.MoveCompleted')],
  selector_move: ['selector', key('Trace.Kinds.Selector')],
  selector_completed: ['selector', key('Trace.Kinds.Selector')],
  homing: ['homing', key('Trace.Kinds.Homing')],
  move: ['move', key('Trace.Kinds.Move')],
}
// A step's line in the trace, in its parts: the sequence, the time, the kind of step, its name and what it did
export function traceParts(event: ReplayEvent) {
  let kind = event.kind,
    type = event.kind
  if (event.kind === 'movement') {
    const source = event.source || event.telemetry?.start?.source
    kind = type = event.homing ? 'homing' : source === 'mmu_gcode' ? 'G1' : 'move'
  }
  if (event.kind === 'toolhead') kind = type = event.command ?? ''
  if (KINDS[kind]) [kind, type] = [KINDS[kind][0], t(KINDS[kind][1])]
  const parts = (detail: string | undefined) => ({
    sequence: String(event.seq),
    time: t('Trace.Time', { seconds: event.time.toFixed(2) }),
    kind,
    type,
    detail: String(detail),
  })
  if (event.print) {
    kind = 'print'
    type = event.print === 'start' ? t('Trace.Kinds.PrintStart') : t('Trace.Kinds.PrintEnd')
  }
  if (event.printing) {
    const { gate, tool, use, toolchange, total } = event.printing,
      said = { tool: tool >= 0 ? `T${tool}` : '–', gate, use, number: toolchange ?? 0, total: total ?? 0 }
    kind = 'printing'
    type = t('Trace.Kinds.Printing')
    return parts(
      total
        ? t('Trace.Steps.PrintingChangeOf', said)
        : toolchange
          ? t('Trace.Steps.PrintingChange', said)
          : t('Trace.Steps.PrintingUse', said),
    )
  }
  if (event.kind === 'config') return parts(configurationObjects(event.changes).join(' · '))
  if (event.kind === 'selector_move') return parts(selectorSummary(event))
  if (event.kind === 'toolhead' && event.toolhead) return parts(toolheadText(event.toolhead))
  if (event.kind !== 'movement') return parts(event.label)
  const start = event.telemetry?.start
  let motor = start?.motor_mode || event.motor_mode
  if (!motor) {
    const names = Object.entries(event.motors || {}).flatMap(([n, moved]) => (moved !== 0 ? [n] : []))
    const gear = names.some((n) => /gear/i.test(n))
    const extruder = names.some((n) => /extruder/i.test(n))
    motor = gear && extruder ? 'gear+extruder' : gear ? 'gear' : extruder ? 'extruder' : 'move'
  }
  const name = motor === 'synced' ? 'SYNCED GEAR+EXTRUDER' : motor.toUpperCase()
  const number = (v: number | undefined) => (finite(v) ? v.toFixed(1) : '?')
  const distance = event.distance ?? event.requested
  let text: string
  if (event.homing) {
    const result =
      event.homed === true
        ? key('Trace.Move.Homed')
        : event.homed === false
          ? key('Trace.Move.NotHomed')
          : key('Trace.Move.HomingUnknown')
    text = t(result, { motor: name, mm: number(event.distance) })
    if (event.requested != null) text += ' | ' + t('Trace.Move.Requested', { mm: number(event.requested) })
  } else text = t('Trace.Move.Distance', { motor: name, mm: number(distance) })
  if (Number.isFinite(event.speed)) text += ' · ' + t('Trace.Speed', { speed: number(event.speed) })
  if (Number.isFinite(event.acceleration))
    text += ' · ' + t('Trace.Acceleration', { acceleration: number(event.acceleration) })
  if (event.homing && event.endstop) text += ' · ' + t('Trace.Endstop', { name: event.endstop })
  if (event.error) text += ' · ' + t('Trace.Error', { message: event.error })
  return parts(text)
}
export function traceText(event: ReplayEvent) {
  const { sequence, time, type, detail } = traceParts(event)
  return `${sequence} · ${time} · ${type} · ${detail}`
}

export function configurationLabel(name: string) {
  if (name.startsWith('macros.macro:')) return name.slice(13).replace(':', '.')
  const parameter = /^parameters\.(\d+)\.(.*)$/.exec(name)
  if (parameter) return t('Trace.Config.Unit', { unit: parameter[1], name: parameter[2] })
  if (name.startsWith('sensors.')) return t('Trace.Config.SensorEnabled', { name: name.slice(8) })
  return name
}

// The Klipper objects a config step changed, each once: the variables are in the telemetry details
function configurationObjects(changes: ConfigChange[] | undefined) {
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

type BowdenState = Pick<SceneState, 'gate' | 'unit'> &
  Partial<Pick<SceneState, 'bypass_gate' | 'no_bowden_move' | 'configuration'>>
// The selected gate's calibrated Bowden length, or what stands in for one
function bowdenLength(state: BowdenState): number | 'bypass' | 'no-move' | 'uncalibrated' {
  if (isBypass(state, state.gate)) return 'bypass'
  if (state.no_bowden_move) return 'no-move'
  const length = state.configuration?.calibration?.[state.unit]?.bowden_lengths?.[state.gate]
  return state.gate >= 0 && finite(length) && length > 0 ? length : 'uncalibrated'
}
// A Bowden with no fast move: its label says so on a line of its own, being too long for one
export const bowdenUnmoved = (state: BowdenState) => bowdenLength(state) === 'no-move'
export function bowdenLengthValue(state: BowdenState) {
  const length = bowdenLength(state)
  if (length === 'bypass') return t('Common.Bypass')
  if (length === 'no-move') return t('Scene.NoBowdenMove')
  return length === 'uncalibrated' ? t('Scene.Uncalibrated') : t('Scene.Length', { mm: round1(length) })
}
export const bowdenLengthLabel = (state: BowdenState) => t('Scene.Bowden', { length: bowdenLengthValue(state) })
// An uncalibrated Bowden is homed over at most `bowden_homing_max`: the label says so where the unit's is known
export function bowdenMaxLabel(state: BowdenState & Partial<Pick<SceneState, 'units'>>) {
  if (bowdenLength(state) !== 'uncalibrated') return ''
  const unit = Math.max(0, state.units?.indexOf(state.unit) ?? 0)
  const maximum = state.configuration?.parameters?.[unit]?.bowden_homing_max
  return finite(maximum) && maximum > 0 ? t('Scene.BowdenMax', { mm: round1(maximum) }) : ''
}
// Only a status subscription reports how far a Bowden move has got
export function bowdenProgressLabel(state: { bowden_progress?: number | null }) {
  const progress = state.bowden_progress
  return finite(progress) && progress >= 0 ? t('Scene.Traveled', { percent: Math.round(progress) }) : ''
}

// The park retraction Happy Hare recorded for the extruder, or nothing when there is none
export function retractionLabel(state: { filament?: { retracted_length?: number } }) {
  const retracted = Number(state.filament?.retracted_length)
  return retracted > 0 ? t('Scene.Retraction', { mm: Math.round(retracted * 10) / 10 }) : ''
}

export function excessFilamentLabel(excess: number) {
  return excess > 0
    ? t('Scene.Buffer.ExcessCompression', { mm: '+' + excess.toFixed(1) })
    : t('Scene.Buffer.ExcessTension', { mm: excess.toFixed(1) })
}
