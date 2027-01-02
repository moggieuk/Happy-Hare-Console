/*
 * Happy Hare Console
 * Telemetry replay
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Check telemetry records and replay them into the machine state after each one
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import {
  SceneModel,
  encoderTurnsKey,
  gateEncoder,
  preloadEndstop,
  noteFilamentPos,
  sensorPlace,
} from './scene-state.ts'
import { purgeColor } from './purge.ts'
import { bufferDevice, encoderDevice, sensedTip, shortenedHair } from './filament-motion.ts'
import { finite, number, short, positions } from './util.ts'
import { BYPASS, gateChange } from './bypass.ts'
import { FILAMENT_POS_LOADED } from './constants.ts'
import { t } from './i18n.ts'
import { StreamFlow, isFlowRecord } from './flow-stream.ts'

// How fast a filament no preload picked up is drawn going back to its entry sensor
const RETURN_SPEED = 80
import type { Facts, ReplayEvent, SceneState, StateChange, TelemetryRecord, ToolheadPath } from './types.ts'

const copy = <T>(value: T): T => structuredClone(value)
const forbidden = new Set(['__proto__', 'prototype', 'constructor'])
// A field its event always carries: one left out stays so, for what reads it to show
const given = <T>(value: T | undefined) => value as T

interface Pending {
  start: TelemetryRecord
  before: SceneState
  // The step of a move that ended before its outcome came: when a move began inside it
  ended?: { label: string | undefined; details: Partial<ReplayEvent>; after: SceneState }
}
// A toolhead move of the session, and the command it belongs to
interface SessionMove {
  from: number[]
  to: number[]
  origin?: number[]
  context?: unknown[]
  speed?: number
  acceleration?: number
}

function validateFacts(facts: Facts | undefined): asserts facts is Facts {
  const machine = facts?.printer?.mmu_machine,
    mmu = facts?.printer?.mmu
  if (
    !machine?.units ||
    !mmu ||
    !Number.isInteger(machine.num_gates) ||
    machine.num_gates < 1 ||
    machine.num_gates > 1000 ||
    !Object.hasOwn(machine.units, mmu.unit) ||
    !Number.isInteger(mmu.gate) ||
    mmu.gate < -2 ||
    mmu.gate >= machine.num_gates ||
    !Array.isArray(mmu.gate_color) ||
    !Array.isArray(mmu.active_sensors) ||
    !mmu.sensors ||
    !Array.isArray(mmu.drive_motors?.gear) ||
    !Array.isArray(mmu.drive_motors?.extruder)
  )
    throw Error(t('Errors.Telemetry.MissingConfiguration'))
  for (const unit of Object.values(machine.units)) {
    // Gate numbers are drawn into attributes and ids, so only integers are acceptable.
    if (
      !Array.isArray(unit.gates) ||
      !unit.gates.every(Number.isInteger) ||
      !Array.isArray(unit.sensors) ||
      !unit.parameters ||
      !unit.toolhead?.parameters ||
      !unit.extruder ||
      !unit.bowden_lengths
    )
      throw Error(t('Errors.Telemetry.MissingUnit'))
  }
  for (const name of mmu.active_sensors) if (!mmu.sensors[name]) throw Error(t('Errors.Telemetry.MissingSensor'))
}

export function applyDelta(state: object, changes: StateChange[] | undefined) {
  if (!Array.isArray(changes)) throw Error(t('Errors.Telemetry.InvalidDelta'))
  for (const change of changes) {
    const path = change.path
    if (!Array.isArray(path) || !path.length || path.some((k) => typeof k !== 'string' || forbidden.has(k)))
      throw Error(t('Errors.Telemetry.InvalidPath'))
    let target = state as Record<string, unknown>
    for (const key of path.slice(0, -1)) {
      if (!Object.hasOwn(target, key)) target[key] = {}
      const next = target[key]
      if (!next || typeof next !== 'object' || Array.isArray(next)) throw Error(t('Errors.Telemetry.InvalidPath'))
      target = next as Record<string, unknown>
    }
    const key = path[path.length - 1]
    if (change.remove === true) delete target[key]
    else target[key] = copy(change.value)
  }
}

// A recording file as its records: one JSON document, or one per line
// The most of the sync controller's updates a recording may hold: a day and more of printing
const FLOW_LIMIT = 200000
export function parseRecords(text: string): TelemetryRecord[] {
  if (text.length > 32 * 1024 * 1024) throw Error(t('Errors.Telemetry.TooLarge'))
  let records: TelemetryRecord[] | null
  try {
    const value = JSON.parse(text)
    records = Array.isArray(value) ? value : value?.records || value?.result?.records || (value?.event ? [value] : null)
  } catch {
    records = text
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line, i) => {
        try {
          return JSON.parse(line)
        } catch {
          throw Error(t('Errors.Telemetry.InvalidJson', { line: i + 1 }))
        }
      })
  }
  // The sync controller's updates are small and many, and are counted apart from the rest
  const updates = Array.isArray(records) ? records.filter((r) => r?.event === 'sync_feedback').length : 0
  if (!Array.isArray(records) || !records.length || records.length - updates > 20000 || updates > FLOW_LIMIT)
    throw Error(t('Errors.Telemetry.NotTelemetry'))
  return records
}
export function checkTelemetry(records: TelemetryRecord[]) {
  if (records[0]?.event !== 'session') throw Error(t('Errors.Telemetry.NoSession'))
  if (records.slice(1).some((r) => r.event === 'session')) throw Error(t('Errors.Telemetry.OneSession'))
  return records
}
export const parseTelemetry = (text: string) => checkTelemetry(parseRecords(text))

// This reducer has no printer connection or simulator imports. All durable input
// is the session baseline, state deltas and ordered Happy Hare source records.
export class TelemetryReplay extends SceneModel {
  encoderTurns: Record<string, number> = {}
  session: string | null = null
  sequence = -1
  checkpoint = false
  events: ReplayEvent[] = []
  pending = new Map<unknown, Pending>()
  pendingSelectors = new Map<unknown, Pending>()
  selectionBefore: SceneState | null = null
  // With a buffer: how far the gear has pulled a held filament, and the tension a cut left of it
  pulled: Record<number, number> = {}
  taut: Record<number, number> = {}
  missed: Record<number, number> = {} // When such a gate was then found empty
  // Every toolhead move of the session; a step shows those from pathStart, the command it belongs to
  moves: SessionMove[] = []
  pathStart = 0
  // The toolchange step of the command in progress
  operation?: ReplayEvent
  // The stretches of printing so far: how many each gate has had, the print's toolchanges, whether a print is under
  // way, and a stretch said at the print's start whose sync controller has yet to begin
  uses: Record<number, number> = {}
  printToolchanges = 0
  printFrom = 0
  inPrint = false
  awaitingSync = false
  startPrinting = false
  // What the sync controller said of itself, which the FlowGuard graph draws: never a step
  flow = new StreamFlow()

  accept(records: TelemetryRecord[]) {
    for (const record of records) this.feed(record)
    return this.events
  }

  feed(record: TelemetryRecord) {
    if (!record || !Number.isSafeInteger(record.sequence) || record.sequence < 0 || !finite(record.timestamp))
      throw Error(t('Errors.Telemetry.InvalidSequence'))
    if (record.event === 'session') {
      if (
        record.schema !== 'happy_hare.motion' ||
        record.version !== 1 ||
        typeof record.session_id !== 'string' ||
        !record.session_id
      )
        throw Error(t('Errors.Telemetry.UnsupportedFormat'))
      const f = record.state
      validateFacts(f)
      const { mmu_machine: machine, mmu } = f.printer
      Object.assign(this, new TelemetryReplay())
      this.session = record.session_id
      this.sequence = record.sequence
      this.checkpoint = Boolean(record.checkpoint)
      // What the sync controller did before this baseline, a unit at a time
      for (const kept of record.sync_feedback_history ?? [])
        this.flow.accept({ ...kept, event: 'sync_feedback_history' })
      this.facts = copy(f)
      // What the printer reports of its units but telemetry does not carry: the Console adds it to the session
      for (const unit of Object.values(record.console_units || {})) {
        const known = unit?.name === undefined ? undefined : this.facts.printer.mmu_machine.units[unit.name]
        if (known && typeof unit?.require_bowden_move === 'boolean')
          known.require_bowden_move ??= unit.require_bowden_move
      }
      this.tips = Array(machine.num_gates).fill(-20)
      this.hairLengths = Array(machine.num_gates).fill(15)
      // A unit with a cutter leaves every filament cut square, until a tip is formed on it
      this.shapes = Array(machine.num_gates).fill(
        machine.mmu_cutter || machine.form_tip_macro?.toLowerCase().includes('cut') ? 'square' : 'cone',
      )
      const state = this.snapshot()
      // The unit's other gates hold their filament parked, as the Live view places them
      for (const g of state.unit_gates || []) this.tips[g] = this.logicalTip({ ...state, gate: g }, 0, true)
      this.tips[machine.num_gates] = -20
      if (this.slot(mmu.gate) >= 0) this.tips[this.slot(mmu.gate)] = this.logicalTip(state, mmu.filament_pos, true)
      noteFilamentPos(this, mmu.gate, undefined, mmu.filament_pos)
      this.emit(record, 'session', this.checkpoint ? t('Trace.Steps.Checkpoint') : t('Trace.Steps.SessionReady'))
      return
    }
    if (!this.facts) throw Error(t('Errors.Telemetry.NoSnapshot'))
    if (record.sequence !== this.sequence + 1) throw Error(t('Errors.Telemetry.SequenceGap'))
    this.sequence = record.sequence
    if (isFlowRecord(record)) {
      // A gate newly synced outside a toolchange, in a print, is printed with again: after a pause, or where
      // EndlessSpool loaded another spool. It begins a run on the FlowGuard graph, and is a use here
      if (record.event === 'sync_feedback_reset' && record.hard !== false && this.inPrint && !this.operation) {
        if (this.awaitingSync) this.awaitingSync = false
        else this.printingStep(record)
      }
      return this.flow.accept(record)
    }
    if (record.event === 'state_delta') {
      const before = this.snapshot(),
        changes = record.changes ?? []
      if (changes.some((c) => c.path.join('.') === 'printer.mmu.gate')) this.selectionBefore = before
      applyDelta(this.facts, record.changes)
      validateFacts(this.facts)
      // A Bowden given another length moves the toolhead along the path: what is in the toolhead goes with it
      if (changes.some(({ path }) => path.at(-2) === 'bowden_lengths')) {
        const gears = before.layout.extruder_gears,
          grown = this.snapshot().layout.extruder_gears - gears,
          slot = this.slot(before.gate),
          end = this.tips[slot] ?? NaN
        if (grown && end >= gears - 0.001) {
          this.tips[slot] = end + grown
          const fragment = this.fragments[before.filament.extruder]
          if (fragment) Object.assign(fragment, { start: fragment.start + grown, end: fragment.end + grown })
        }
      }
      const unloaded = this.facts.printer.mmu
      // A gate emptied or filled is no longer where a move by hand left it
      unloaded.gate_status?.forEach((status, gate) => {
        const was = before.gate_status?.[gate]
        if ((status === 0) !== (was === 0)) this.moved.delete(gate)
        if (status === 0) {
          if (this.inserted.delete(gate)) this.missed[gate] = record.timestamp
        } else if (was === 0) {
          // An empty gate that has filament again was fed in as far as its entry sensor
          const state = this.snapshot(),
            entry = this.entryReach(state, gate),
            reached = this.tips[gate] ?? NaN
          if (entry === null) return
          this.tips[gate] = entry
          this.moved.add(gate)
          this.inserted.add(gate)
          // A preload that never found the gate's sensor has it empty and at once not: its filament is still at the
          // entry sensor, and is drawn going back there
          if (this.missed[gate] === record.timestamp && reached > entry)
            this.emit(record, 'movement', t('Trace.Steps.PreloadReturned'), {
              before: state,
              distance: entry - reached,
              speed: RETURN_SPEED,
              telemetry: record,
            })
        }
        if (status !== 0) delete this.missed[gate]
      })
      noteFilamentPos(this, unloaded.gate, before.filament_pos, unloaded.filament_pos)
      // A buffer switch that closes or lets go starts the count of what is drawn back from it again
      if (
        changes.some(
          ({ path }) => path.at(-1) === 'triggered' && /filament_(compression|tension)$/.test(String(path.at(-2))),
        )
      )
        delete this.latched[this.slot(unloaded.gate)]
      // A cut end the blade freed springs clear of a sensor by some of the tension the gear had pulled
      const slot = this.slot(unloaded.gate)
      for (const { path, value } of changes) {
        if (value !== false || path.length !== 5 || path[2] !== 'sensors' || path[4] !== 'triggered') continue
        const position = before.sensors[path[3]]?.position,
          end = this.tips[slot] ?? NaN
        if (!finite(position) || !finite(end) || end >= before.layout.extruder_gears || position >= end) continue
        const buffered = bufferDevice(before, before.unit)
        if (end - position > (buffered ? number(this.taut[slot]) : -number(this.excess[slot]))) continue
        if (buffered) this.taut[slot] -= end - position
        else this.excess[slot] += end - position
        this.tips[slot] = position
      }
      // Positive reports refine the cut length; zero during loading does not erase an unpurged fragment.
      for (const { path, value } of changes) {
        if (
          path.length !== 6 ||
          path.slice(0, 3).join('.') !== 'printer.mmu_machine.units' ||
          path[4] !== 'extruder' ||
          !['filament_cut_fragment', 'filament_remaining'].includes(path[5]) ||
          !finite(value) ||
          value <= 0
        )
          continue
        const extruder = this.facts.printer.mmu_machine.units[path[3]]?.extruder
        const fragment = extruder && this.fragments[extruder.name]
        if (fragment) fragment.end = fragment.start + value
      }
      const configuration = changes.filter(
        ({ path }) =>
          path[0] === 'macros' ||
          path.includes('parameters') ||
          path.includes('bowden_lengths') ||
          path.includes('form_tip_macro') ||
          path.includes('purge_macro') ||
          path.at(-1) === 'enabled' ||
          /^(buffer_range|buffer_maxrange|buffer_spring_state)$/.test(path.at(-1) ?? ''),
      )
      // Explicit espooler callbacks own activity transitions, not preceding status deltas.
      const state = this.snapshot()
      state.espoolers = before.espoolers
      // Keep in-move bookkeeping separate from the preceding visible step.
      if (configuration.length)
        this.emit(
          record,
          'config',
          t('Trace.Steps.ConfigurationChanged'),
          { before, changes: configuration.map((c) => ({ name: c.path.join('.'), after: c.remove ? null : c.value })) },
          state,
        )
      // A print that started on a loaded filament is printed with from its next update: a step of its own, after
      // the print's start, since one record is never two steps
      else if (this.startPrinting && !this.pending.size && this.printingStep(record, state)) this.startPrinting = false
      else
        this.emit(
          record,
          'state',
          t('Trace.Steps.StateChanged'),
          { internal: true, during_move: this.pending.size > 0, telemetry: record },
          state,
        )
      return
    }
    if (record.event === 'selector_movement_start') {
      this.pendingSelectors.set(record.move_id, { start: copy(record), before: this.snapshot() })
      this.emit(record, 'selector', record.label || t('Trace.Selector.Movement'), { internal: true, telemetry: record })
      return
    }
    if (record.event === 'selector_movement_outcome') {
      const pair = this.pendingSelectors.get(record.move_id)
      this.pendingSelectors.delete(record.move_id)
      if (!pair) {
        // A rolling capture may begin inside a selector move
        this.emit(record, 'selector', t('Trace.Steps.SelectorResult'), { internal: true, telemetry: record })
        return
      }
      // Inside a filament move the pair stays bookkeeping, so that move's animation is not interrupted
      const inMove = this.pending.size > 0
      this.emit(record, 'selector_move', pair.start.label || t('Trace.Selector.Movement'), {
        before: pair.before,
        actuator: pair.start.actuator,
        internal: inMove,
        during_move: inMove,
        telemetry: { start: pair.start, outcome: copy(record) },
      })
      return
    }
    if (record.event === 'movement_start') {
      this.drivePosition(record, record)
      // A bypass load starts with the filament already pushed in by hand as far as the extruder gears
      if (record.gate === BYPASS && number(record.requested_mm) > 0 && (record.motor_mode || '').includes('extruder')) {
        const slot = this.slot(BYPASS),
          gears = this.snapshot().layout.extruder_gears
        if ((this.tips[slot] ?? NaN) < gears) this.tips[slot] = gears
      }
      // A move begun while another is still to report has that one's travel behind it: what a sensor set off as the
      // filament passed, run before the move that passed it returns
      for (const outer of this.pending.values())
        if (!outer.ended && outer.start.gate === record.gate)
          outer.ended = this.move(this.reached(outer.start, record), outer, true)
      this.pending.set(record.move_id, { start: copy(record), before: this.snapshot() })
      this.emit(record, 'pending_move', record.label || t('Trace.Steps.Movement'), {
        internal: true,
        telemetry: record,
      })
      return
    }
    if (record.event === 'movement_outcome') {
      const pair = this.pending.get(record.move_id)
      if (!pair) {
        if (this.checkpoint) return // A rolling capture may begin inside a move.
        throw Error(t('Errors.Telemetry.NoStart', { move: String(record.move_id) }))
      }
      this.pending.delete(record.move_id)
      this.drivePosition(pair.start, record)
      if (pair.ended) {
        const { label, details, after } = pair.ended
        this.emit(
          record,
          'movement',
          label,
          { ...details, telemetry: { ...details.telemetry, outcome: record } },
          after,
        )
      } else this.move(record, pair)
      return
    }
    const before = this.snapshot(),
      mmu = this.facts.printer.mmu
    if (record.event === 'filament_pos_changed') {
      const pos = given(record.filament_pos),
        overshoot = record.homing_overshoot_mm
      mmu.filament_pos = pos
      if (finite(overshoot)) this.overshoot[mmu.gate] = overshoot
      else if (pos === 0) delete this.overshoot[mmu.gate]
      noteFilamentPos(this, mmu.gate, before.filament_pos, pos)
      const state = this.snapshot()
      if (
        this.slot(mmu.gate) >= 0 &&
        (pos === 0 || !this.fragments[state.filament.extruder] || record.source === '_MMU_TEST')
      ) {
        this.tips[this.slot(mmu.gate)] = this.logicalTip(state, pos, record.source === '_MMU_TEST')
        this.moved.delete(this.slot(mmu.gate))
      }
      this.emit(record, 'state', record.filament_pos_name || positions[pos] || 'UNKNOWN', {
        before,
        telemetry: record,
      })
    } else if (record.event === 'gate_changed') {
      // The delta precedes this event, so recover the old selection for animation.
      Object.assign(before, this.selectionBefore || {})
      this.selectionBefore = null
      const previous = given(record.previous_gate),
        selected = given(record.gate)
      before.gate = given(previous === BYPASS ? before.bypass_gate : previous)
      before.rack_unit = before.unit_layouts?.find((layout) => layout.gates.includes(before.gate))?.name ?? before.unit
      mmu.gate = selected
      if (record.unit) mmu.unit = record.unit
      // An unloaded selection uses this gate's configured home and parking distance,
      // not the generic initial position of an unvisited filament.
      // Whatever was left in the bypass goes with it
      this.tips[this.facts.printer.mmu_machine.num_gates] = -20
      // A filament a move took off its park is still where that left it
      if (mmu.gate >= 0 && mmu.filament_pos === 0 && !this.moved.has(mmu.gate)) {
        delete this.overshoot[mmu.gate]
        this.tips[mmu.gate] = this.logicalTip(this.snapshot(), 0)
      }
      this.emit(record, 'gate_changed', gateChange(previous, selected), { before, telemetry: record })
    } else if (record.event === 'espooler_started' || record.event === 'espooler_stopped') {
      const unit = this.facts.printer.mmu_machine.units[given(record.unit)]
      if (unit) {
        const operations = ((unit.espooler ??= {}).operations ??= {})
        operations[String(record.gate)] = {
          direction: record.direction,
          output_power: record.output_power,
        }
      }
      const pending = this.pending.get(record.move_id)
      const state = this.snapshot()
      // Mid-move espooler callbacks must not reveal the outcome's sensor readings early.
      if (pending) {
        state.sensors = copy(pending.before.sensors)
        before.sensors = copy(pending.before.sensors)
      }
      this.emit(
        record,
        'espooler',
        t('Trace.Steps.Espooler', { gate: String(record.gate), direction: String(record.direction) }),
        { before, telemetry: record, internal: Boolean(pending), during_move: Boolean(pending) },
        state,
      )
    } else if (record.event === 'toolchange') {
      this.pathStart = this.moves.length
      // MMU_LOAD on the bypass only loads the extruder: the filament is taken as offered up to its gears by hand
      if (mmu.gate === BYPASS && /^MMU_LOAD\b/.test(record.command || record.label || '')) {
        const slot = this.slot(BYPASS)
        if ((this.tips[slot] ?? NaN) < before.layout.extruder_gears) this.tips[slot] = before.layout.extruder_gears
      }
      this.emit(record, 'toolchange', record.label || record.command, { before, telemetry: record })
      this.operation = this.events.at(-1)
      this.awaitingSync = this.startPrinting = false
      // A change of tool in a print, which its first load is not
      if (this.inPrint && /^MMU_CHANGE_TOOL\b/.test(record.command || record.label || '') && this.printed())
        this.printToolchanges++
    } else if (record.event === 'toolhead_move') {
      // The record is its own path
      const path = record as TelemetryRecord & ToolheadPath
      const move = this.toolheadMove(path, record.context)
      this.emit(record, 'toolhead', record.commandline || t('Trace.Steps.ToolheadMove'), {
        telemetry: record,
        move,
        toolhead: path,
        command: record.command || 'G1',
        duration: record.estimated_duration_s,
      })
    } else if (record.event === 'toolchange_end') {
      if (this.operation) this.operation.tool = record.tool
      this.operation = undefined
      // In a print, a filament now loaded is what is printed with from here: a step of its own, called out
      if (!(['started', 'printing'].includes(String(mmu.print_state)) && this.printingStep(record)))
        this.emit(record, 'state', t('Trace.Steps.ToolchangeEnded'), { internal: true, telemetry: record })
    } else if (record.event === 'record_mode') {
      this.emit(record, 'state', t('Trace.Steps.Recording', { mode: String(record.mode) }), {
        internal: true,
        telemetry: record,
      })
    } else if (record.event === 'recording_start' || record.event === 'recording_end') {
      // Where Happy Hare began and ended the recording of one toolchange: its load, the printing and its unload
      const label =
        record.event === 'recording_start'
          ? t('Trace.Steps.RecordingStarted')
          : t('Trace.Steps.RecordingEnded', { reason: String(record.reason ?? '') })
      this.emit(record, 'state', label, { internal: true, telemetry: record })
    } else if (record.event === 'print_start' || record.event === 'print_end') {
      // Where a print began and ended, and the file it is of where Happy Hare knows one
      const file = String(record.filename ?? '')
      const label =
        record.event === 'print_end'
          ? t('Trace.Steps.PrintEnded', { state: String(record.print_state ?? '') })
          : file
            ? t('Trace.Steps.PrintStarted', { file })
            : t('Trace.Steps.PrintStartedUnnamed')
      // A print that starts with a filament loaded is printed with it at once
      if (record.event === 'print_start') {
        this.inPrint = true
        this.printToolchanges = 0
        this.printFrom = this.events.length
      } else {
        // How many toolchanges the print had is known now: each of its stretches says its own out of them
        for (const step of this.events.slice(this.printFrom))
          if (step.printing?.toolchange) step.printing.total = this.printToolchanges
        this.inPrint = false
      }
      // With a filament loaded, what is printed with is said next: its sync controller may begin before that
      this.startPrinting = this.awaitingSync = record.event === 'print_start' && Boolean(this.printingWith())
      this.emit(record, 'state', label, {
        callout: {},
        print: record.event === 'print_start' ? 'start' : 'end',
        telemetry: record,
      })
    } else if (record.event === 'cut' && record.cutter === 'mmu') {
      // The offcut stays in the bowden, slid aside with it, until the release drops it
      const gate = mmu.gate,
        blade = before.cutters.find((c) => c.kind === 'mmu')?.blade,
        tip = this.tips[gate] ?? NaN
      this.mmuCutter = true
      this.mmuOffcut =
        gate >= 0 && finite(blade) && tip > blade
          ? {
              gate,
              tip_shape: this.shapes[gate],
              hair_length: this.hairLengths[gate],
              color: before.gate_colors[gate],
              length: tip - blade,
            }
          : null
      this.emit(record, 'cut', t('Trace.Steps.MmuCut'), { before, cutter: 'mmu', telemetry: record })
    } else if (record.event === 'release' && record.cutter === 'mmu') {
      const gate = this.mmuOffcut?.gate,
        blade = before.cutters.find((c) => c.kind === 'mmu')?.blade
      if (gate !== undefined && finite(blade)) {
        this.tips[gate] = blade
        this.shapes[gate] = 'square'
      }
      this.mmuCutter = false
      this.mmuOffcut = null
      this.emit(record, 'release', t('Trace.Steps.MmuRelease'), { before, cutter: 'mmu', telemetry: record })
    } else if (record.event === 'cut' || record.event === 'filament_cut') {
      const gate = this.slot(mmu.gate),
        nozzle = before.layout.nozzle,
        tip = this.tips[gate] ?? NaN
      const blade = finite(record.blade_pos)
        ? nozzle - record.blade_pos
        : before.cutters.find((c) => c.kind === 'toolhead')?.position
      this.cutter = record.phase === 'CUT'
      if (gate >= 0 && finite(blade) && tip > blade + 0.001) {
        this.fragments[before.filament.extruder] = {
          start: blade,
          end: tip,
          tip_shape: this.shapes[gate],
          hair_length: this.hairLengths[gate],
          color: before.filament.incoming_color,
          alpha: before.filament.incoming_alpha,
        }
        this.tips[gate] = blade
        if (blade < before.layout.extruder_gears) this.taut[gate] = number(this.pulled[gate])
        this.shapes[gate] = 'square'
      }
      this.emit(record, 'cut', t('Trace.Steps.ToolheadCut'), {
        before,
        cutter: record.cutter || 'toolhead',
        telemetry: record,
      })
    } else if (record.event === 'release') {
      this.cutter = false
      this.emit(record, 'release', t('Trace.Steps.ToolheadRelease'), {
        before,
        cutter: record.cutter || 'toolhead',
        telemetry: record,
      })
    } else {
      // Retain diagnostics without folding in-move observations into the prior step.
      this.emit(record, 'state', t('Trace.Steps.StateChanged'), {
        internal: true,
        during_move: this.pending.size > 0,
        telemetry: record,
      })
    }
  }

  // Recordings made before the state carried filament_position still give it at each end of a move
  drivePosition(start: TelemetryRecord, record: TelemetryRecord) {
    if (start.position_reference === 'filament_drive' && finite(record.position_mm))
      this.facts.printer.mmu.filament_position = record.position_mm
  }
  // What a move still to report has done by `now`: as far as the drive has got, with the sensors as they read
  reached(start: TelemetryRecord, now: TelemetryRecord): TelemetryRecord {
    const mmu = this.facts.printer.mmu,
      asked = number(start.requested_mm),
      went =
        start.position_reference === 'filament_drive'
          ? number(mmu.filament_position, NaN) - number(start.position_mm, NaN)
          : NaN
    return {
      event: 'movement_outcome',
      move_id: start.move_id,
      sequence: now.sequence,
      timestamp: now.timestamp,
      unit: start.unit,
      gate: start.gate,
      actual_mm: Math.abs(went) > 0.01 && Math.abs(went - asked) > 0.01 ? went : asked,
      sensors: Object.fromEntries(Object.entries(mmu.sensors).map(([name, sensor]) => [name, sensor.triggered])),
    }
  }
  move(outcome: TelemetryRecord, { start, before }: Pending, hold = false) {
    const state = this.snapshot(),
      gate = this.slot(given(start.gate)),
      bypass = gate === state.bypass_gate,
      d = number(outcome.actual_mm)
    for (const [name, value] of Object.entries(outcome.sensors || {}))
      if (state.sensors[name]) state.sensors[name].state = value
    const mode = start.motor_mode || 'gear'
    const extruding = mode.includes('extruder') || mode === 'synced'
    const gearing = mode.includes('gear') || mode === 'synced' || (start.source === 'mmu_gcode' && before.synced)
    const motors = new Set(start.motors || [])
    if (gearing) for (const name of before.drive_motors.gear) motors.add(name)
    if (extruding) for (const name of before.drive_motors.extruder) motors.add(name)
    for (const name of motors) this.motors[name] = number(this.motors[name]) + d
    // The encoder only counts, so the direction of its wheel comes from the move
    const counted =
      (encoderDevice(state, state.unit)?.encoder_pos ?? NaN) - (encoderDevice(before, state.unit)?.encoder_pos ?? NaN)
    if (counted > 0) {
      const unit = this.facts.printer.mmu_machine.units[state.unit],
        wheel = encoderTurnsKey(state.unit, unit, gateEncoder(unit, state.gate))
      this.encoderTurns[wheel] = (this.encoderTurns[wheel] || 0) + Math.sign(d) * counted
    }
    const details: Partial<ReplayEvent> = {
      before,
      telemetry: {
        start: { ...start, motor_mode: start.source === 'mmu_gcode' && before.synced ? 'synced' : mode },
        outcome,
      },
      source: start.source,
      requested: start.requested_mm,
      distance: outcome.actual_mm,
      duration: outcome.elapsed_s,
      speed: outcome.extrusion_speed_mm_s ?? start.speed_mm_s,
      acceleration: start.acceleration_mm_s2,
      homing: start.homing,
      endstop: start.endstop,
      homed: outcome.homed,
      error: outcome.error,
      outcome: outcome.status,
      motors: Object.fromEntries([...motors].map((n) => [n, d])),
      fast_bowden: /Fast (loading|unloading) move through bowden/.test(start.label ?? ''),
    }
    if (gate >= 0 && gate < this.tips.length) {
      const gears = state.layout.extruder_gears,
        nozzle = state.layout.nozzle
      // Nothing at the MMU holds the bypass's filament
      if (bypass) before = { ...before, mmu_gripped: false }
      // A tip not recorded is nowhere, as its arithmetic gives
      const tip = this.tips[gate] ?? NaN
      const gripped = tip > gears + 0.001
      const engaging = extruding && d > 0 && tip >= gears - 0.001
      let travel = extruding ? (gripped || engaging || gearing ? d : 0) : gearing ? d : 0
      const buffered = bufferDevice(state, state.unit)
      // A cut made while the gear held the filament taut leaves that tension in the bowden
      const taut = gripped ? 0 : buffered ? number(this.taut[gate]) : Math.max(0, -number(this.excess[gate]))
      // An uncalibrated Bowden is drawn at a nominal length: what the gear feeds past the end of that has further to
      // go for all the Console knows, and is not compression
      const calibrated = state.configuration?.calibration?.[state.unit]?.bowden_lengths?.[state.gate]
      const unmeasured = !bypass && !state.no_bowden_move && !(finite(calibrated) && calibrated > 0)
      const overfed = (fed: number) => (unmeasured ? 0 : Math.max(0, fed))
      let returned = 0
      if (gearing && !extruding) {
        if (gripped) travel = 0
        else if (d > 0) {
          // Feeding returns the tension before the end moves
          returned = Math.min(d, taut)
          travel = Math.min(d - returned, Math.max(0, gears - tip))
        }
      }
      const target = state.active_sensors.find(
        (n) =>
          n === start.endstop || short(n) === short(start.endstop || '') || short(n) === `${start.endstop}_${gate}`,
      )
      // A sensor that a homing move never triggered was never reached, and an empty gate has nothing to feed
      const missed = target && !/filament_(compression|tension)|encoder/.test(target) && state.sensors[target].position
      if (start.homing && outcome.homed === false && gearing && !extruding && d > 0 && finite(missed)) {
        const short = preloadEndstop(state, target as string, missed) - 0.001 - tip
        // One already just short of it stays there
        if (short > -0.001) travel = state.gate_status?.[gate] === 0 ? 0 : Math.max(0, Math.min(travel, short))
      }
      if (buffered && gearing && !extruding && !gripped) this.taut[gate] = d > 0 ? taut - returned : 0
      this.pulled[gate] = gripped && gearing && !extruding ? Math.max(0, number(this.pulled[gate]) - d) : 0
      // Extruder-only retraction loses traction at the gears; discard further rotation.
      if (extruding && !gearing && d < 0) {
        travel = Math.max(travel, Math.min(0, gears - tip))
        details.filament_travel_mm = d
      }
      const differential = (gearing ? d : 0) - (extruding && (gripped || engaging) ? travel : 0)
      if (before.mmu_gripped && buffered && gearing && (extruding || !gripped) && d < 0) {
        const initial = bufferDevice(before, state.unit) || buffered
        const approach = Math.max(0, tip - gears)
        const takeup = Math.min(
          Math.max(0, -d - approach),
          Math.max(0, (initial.modeled_displacement ?? initial.displacement) - initial.rest),
        )
        details.buffer_takeup_mm = takeup
        details.buffer_takeup_after_mm = approach
        details.filament_travel_mm = d
        travel += takeup
      }
      if (before.mmu_gripped && buffered && (gripped || tip + travel >= gears)) {
        // Mid-move sensor updates may already constrain the current snapshot.
        // Apply travel once, from the position captured when the move began.
        const initial = bufferDevice(before, state.unit) || buffered
        const held = initial.modeled_displacement ?? initial.displacement
        this.bufferPositions[gate] = held + (gripped || engaging ? differential : overfed(d - travel))
        // A switch still closed lets the piston follow what the gear draws back: it lets go later than it closed
        const closed = (suffix: string) =>
          state.active_sensors.some((n) => n.endsWith(suffix) && state.sensors[n]?.state === true)
        const back = closed('filament_compression')
          ? held - this.bufferPositions[gate]
          : closed('filament_tension')
            ? this.bufferPositions[gate] - held
            : null
        // No further than a quarter of the switches' range: past that it is the switch's report that is late
        if (back === null) delete this.latched[gate]
        else this.latched[gate] = Math.max(0, Math.min(buffered.range / 4, number(this.latched[gate]) + back))
      } else if (before.mmu_gripped && !buffered) {
        if (taut > returned && (!gearing || d > 0)) this.excess[gate] = returned - taut
        else if (tip + travel < gears) this.excess[gate] = 0
        else this.excess[gate] = gripped ? number(this.excess[gate]) + differential : overfed(d - returned - travel)
      }
      let next = tip + travel
      // Encoder reverse-homing is a series of ordinary moves; its shortfall
      // identifies clearance, using Happy Hare's 20% step threshold.
      if (
        start.source === 'move_filament' &&
        /^Unloading step #\d+ from encoder$/.test(start.label || '') &&
        state.encoder_reference?.endstop === 'encoder' &&
        d < 0 &&
        finite(outcome.encoder_delta_mm)
      ) {
        if (outcome.encoder_delta_mm >= Math.abs(d) * 0.2) {
          next = state.layout.mmu_encoder - outcome.encoder_delta_mm
          details.homing_anchor = true
          details.encoder_rehome = true
          // The encoder turned for the whole step, so the filament is still in it, wherever the tip was thought to be
        } else if (tip >= state.layout.mmu_encoder) next = Math.max(next, state.layout.mmu_encoder)
      }

      if (start.homing && outcome.homed && target) {
        this.inserted.delete(gate)
        const sensor = state.sensors[target]
        const forward = start.trigger_state ?? number(start.requested_mm, d) > 0
        if (!/filament_(compression|tension)|encoder/.test(target) && finite(sensor.position)) {
          next = preloadEndstop(state, target, sensor.position) - (forward ? 0 : 0.001)
          details.homing_anchor = true
          // Filament that homed forward onto a sensor started that far short of it, wherever it was thought to be
          if (forward && d > 0 && tip >= next)
            details.before = before = { ...before, tips: before.tips.map((t, i) => (i === gate ? next - d : t)) }
        } else if (buffered) {
          const low = (buffered.maximum - buffered.range) / 2,
            high = (buffered.maximum + buffered.range) / 2
          // A switch homed onto is at its threshold. One homed off is somewhere inside it: a switch lets go later
          // than it closes, so what the move itself took from the buffer is kept
          const held = this.bufferPositions[gate]
          delete this.latched[gate]
          this.bufferPositions[gate] = target.endsWith('compression')
            ? Math.min(high, forward ? high : (held ?? high))
            : Math.max(low, forward ? low : (held ?? low))
          if (target.endsWith('compression') && forward && gearing && !extruding && d > 0) {
            details.buffer_contact_fraction = Math.min(1, Math.max(0, gears - tip) / d)
            details.filament_travel_mm = d
          }
          const buffer = this.facts.printer.mmu_machine.units[state.unit].buffer
          if (buffer?.proportional) buffer.value = target.endsWith('compression') ? 1 : -1
        }
        // A homing result is more precise than the last asynchronous status sample.
        this.facts.printer.mmu.sensors[target].triggered = forward
        sensor.state = forward
      }
      const hotend = this.hotends[state.filament.extruder],
        held = this.fragments[state.filament.extruder]
      // A fragment of the same filament, pressed into the melt by it and never purged out, has fused to it by the time
      // it is drawn back
      const fused =
        held &&
        extruding &&
        gripped &&
        travel < 0 &&
        held.color === state.filament.incoming_color &&
        held.end >= nozzle - state.filament.residual_mm - 0.001 &&
        tip >= held.start - 0.001
          ? held
          : null
      if (fused) {
        next += fused.end - tip
        delete this.fragments[state.filament.extruder]
      }
      const segment = fused ? undefined : held,
        from = fused ? fused.end : tip
      // Presence sensors constrain drawing, never discard recorded tip travel.

      if (extruding && gripped && travel < 0) {
        // Detaching from a full nozzle leaves calibrated melt behind once.
        // Further retracts preserve that contact point until the next extrusion.
        if (!segment && from >= nozzle - 0.001) {
          const left = state.filament.residual_mm
          details.residual_separation_mm = left
          next -= left
          details.filament_travel_mm = (details.filament_travel_mm ?? travel) - left
          hotend.front = nozzle - state.filament.residual_mm
        } else hotend.front = Math.max(hotend.front, Math.min(nozzle, from))
        if (from >= nozzle - state.filament.residual_mm - 0.01) {
          if (this.shapes[gate] !== 'cone') this.hairLengths[gate] = 15
          this.shapes[gate] = 'cone'
        }
        if (hotend.extruded > hotend.base) hotend.base = hotend.extruded
      }
      if (travel > 0 && next >= gears && this.shapes[gate] === 'cone')
        this.hairLengths[gate] = shortenedHair(this.hairLengths[gate] ?? NaN, next, nozzle - state.filament.residual_mm)
      if (extruding && travel > 0) {
        let amount = segment ? Math.max(0, next - nozzle) : Math.max(0, next - Math.max(tip, hotend.front))
        if (segment) {
          const push = Math.max(0, next - Math.max(tip, segment.start))
          const melt = nozzle - state.filament.residual_mm
          amount += Math.max(0, Math.min(nozzle, segment.end + push) - Math.max(melt, segment.end))
          amount += Math.min(segment.end - segment.start, Math.max(0, segment.end + push - nozzle))
          if (segment.tip_shape === 'cone')
            segment.hair_length = shortenedHair(segment.hair_length ?? 15, segment.end + push, melt)
          segment.start = Math.min(nozzle, segment.start + push)
          segment.end = Math.min(nozzle, segment.end + push)
          if (segment.start >= segment.end) delete this.fragments[state.filament.extruder]
        }
        details.purge_approach_mm = Math.max(0, travel - amount)
        hotend.extruded += amount
        if (next >= nozzle && hotend.plan && hotend.plan.nozzle_arrival_mm == null)
          hotend.plan.nozzle_arrival_mm = hotend.extruded - Math.max(0, next - nozzle)
        hotend.nozzle = purgeColor({ ...state, purge_transition: hotend.plan }, hotend.extruded)
        if (
          hotend.outlet !== state.filament.retained_color &&
          next >= nozzle &&
          hotend.plan &&
          hotend.extruded >= hotend.plan.start_mm + hotend.plan.retained_mm &&
          state.filament.retained_color === state.filament.incoming_color
        ) {
          hotend.outlet = state.filament.retained_color
        }
        next = Math.min(next, nozzle)
        if (next >= nozzle - 0.001) this.shapes[gate] = 'square'
      }
      if (
        buffered &&
        d < 0 &&
        ((details.buffer_takeup_mm ?? 0) > 0 || next < gears || (!gripped && next <= gears + 0.001))
      ) {
        const initial = bufferDevice(before, state.unit) || buffered
        const approach = Math.max(0, tip - gears)
        const released = Math.max(0, Math.abs(d) - approach)
        const from = initial.modeled_displacement ?? initial.displacement,
          to = initial.rest
        this.bufferPositions[gate] = from + Math.sign(to - from) * Math.min(Math.abs(to - from), released)
        details.buffer_release = { approach_mm: approach, travel_mm: Math.abs(d), from, to }
      }
      if (extruding && !gearing && d < 0 && !details.homing_anchor) next = Math.max(next, Math.min(tip, gears))
      // Once unloaded from the extruder, the next load contacts the remaining melt,
      // rather than inheriting the old filament's retraction recovery point.
      if (tip > gears && next <= gears) hotend.front = nozzle - state.filament.residual_mm
      if (state.filament_pos === 0 && !start.homing && !bypass && gearing && !extruding) {
        const sensors = state.active_sensors.flatMap((name) => {
          const sensor = state.sensors[name],
            kind = sensorPlace(state, name)
          return kind && finite(sensor.position) && sensor.enabled !== false && !sensor.assumed
            ? [
                {
                  at: preloadEndstop(state, name, sensor.position),
                  was: before.sensors[name]?.state,
                  now: sensor.state,
                  passing: kind === 'passed',
                },
              ]
            : []
        })
        // Where an empty gate's filament was is not known until a sensor has it: it is at the first one it sets off
        const unseen = before.gate_status?.[gate] === 0 && !sensors.some(({ was }) => was)
        const sensed = sensedTip(unseen ? -Infinity : next, d, sensors)
        if (finite(sensed) && sensed !== next) {
          details.homing_anchor = true
          next = sensed
          // A sensor it passed places where it came from too: the move's length back
          if (sensors.some(({ was, now }) => typeof was === 'boolean' && was !== now && (now ? d > 0 : d < 0)))
            details.before = before = { ...before, tips: before.tips.map((t, i) => (i === gate ? sensed - d : t)) }
        }
      }
      this.tips[gate] = next
      if (state.filament_pos === 0 && next !== tip) this.moved.add(gate)
      const rawBefore = copy(before),
        rawState = copy(state)
      rawState.tips[gate] = tip + travel - (details.residual_separation_mm || 0)
      details.raw_before = rawBefore
      details.raw_state = rawState
    }
    // A move that also took the toolhead somewhere extends the path, as a toolhead move does
    if (outcome.toolhead)
      Object.assign(details, { move: this.toolheadMove(outcome.toolhead, start.context), toolhead: outcome.toolhead })
    const after = this.snapshot()
    // Outcome readings belong at the end of the animation, never its start.
    for (const [name, value] of Object.entries(outcome.sensors || {}))
      if (after.sensors[name] && !(start.homing && outcome.homed && name === start.endstop))
        after.sensors[name].state = value
    const label = start.label || start.commandline || t('Trace.Steps.Movement')
    if (hold) return { label, details, after }
    this.emit(outcome, 'movement', label, details, after)
  }

  // Adds a move to the session's path and returns its index
  toolheadMove(path: ToolheadPath, context: unknown[] | undefined) {
    // A command of its own, outside a load, unload or toolchange, begins a path of its own
    if (context?.[0] !== this.moves.at(-1)?.context?.[0]) this.pathStart = this.moves.length
    this.moves.push({
      from: path.from,
      to: path.to,
      origin: path.origin,
      context,
      speed: path.speed_mm_s,
      acceleration: path.acceleration_mm_s2,
    })
    return this.moves.length - 1
  }

  // Where filament fed into a gate by hand reaches: its entry sensor, while that alone detects it
  entryReach(state: SceneState, gate: number) {
    const reading = (kind: string) =>
      Object.entries(state.sensors).find(([name]) => short(name) === `mmu_${kind}_${gate}`)?.[1]
    const entry = reading('entry')
    return entry?.state === true && reading('exit')?.state !== true && finite(entry.position) ? entry.position : null
  }

  // The tool and gate that are loaded, as a step says them, and whether that gate's unit has a sync-feedback
  // buffer, so that there is something of the printing to look at in the synchronization graph
  printingWith() {
    const { gate, tool, filament_pos: pos } = this.facts.printer.mmu
    if (pos !== FILAMENT_POS_LOADED || gate < 0) return null
    const unit = this.snapshot().unit_layouts.find((layout) => layout.gates.includes(gate))
    return {
      label: tool >= 0 ? t('Trace.Steps.PrintingWith', { tool, gate }) : t('Trace.Steps.PrintingWithGate', { gate }),
      sync: Boolean(unit?.buffer),
    }
  }

  // The stretch of printing that begins now: the next use of the loaded gate, after the print's latest toolchange
  use() {
    const { gate, tool } = this.facts.printer.mmu
    this.uses[gate] = (this.uses[gate] ?? 0) + 1
    return {
      gate,
      tool,
      use: this.uses[gate],
      ...(this.inPrint && this.printToolchanges ? { toolchange: this.printToolchanges } : {}),
    }
  }

  // Whether the print under way has printed with anything yet
  printed() {
    return this.events.slice(this.printFrom).some((step) => step.printing)
  }

  // A step saying what is printed with from here, called out over the scene: false where nothing is loaded
  printingStep(record: TelemetryRecord, state = this.snapshot()) {
    const printing = this.printingWith()
    if (!printing) return false
    // What a purge left hanging from the nozzle falls as printing begins. Nothing draws the filament back before
    // it, and the next retraction that would release it is the unload at the end of this stretch
    const hotend = this.hotends[state.filament.extruder],
      falls = hotend && hotend.extruded > hotend.base,
      before = falls ? { ...state } : undefined
    if (falls) state.purge_base_mm = hotend.base = hotend.extruded
    this.emit(
      record,
      'state',
      printing.label,
      { callout: { sync: printing.sync }, printing: this.use(), telemetry: record, ...(before ? { before } : {}) },
      state,
    )
    return true
  }

  emit(
    record: TelemetryRecord,
    kind: string,
    label: string | undefined,
    details: Partial<ReplayEvent> = {},
    state = this.snapshot(),
  ) {
    this.events.push({
      version: 2,
      session: this.session,
      seq: record.sequence,
      time: record.timestamp,
      kind,
      label,
      state,
      path: [this.pathStart, this.moves.length],
      ...details,
    })
  }
}
