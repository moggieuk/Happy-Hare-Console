/*
 * Happy Hare Console
 * FlowGuard records of the telemetry stream
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Keep what the sync controller says of itself in the telemetry stream, a gate at a time, as the history
 *       the FlowGuard graph draws
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { emptyHistory } from './flow-history.ts'
import type { FlowHeader, FlowHistory, Series, TraceName } from './flow-history.ts'
import { finite } from './util.ts'

// The records the controller puts in the stream. None of them is a step: they are drawn by the graph alone
//   sync_feedback          one update of the controller, its numbers in `v` in the order of `columns`
//   sync_feedback_reset    the controller starting again; `hard` where it is a gate newly synced, which begins a run
//   sync_feedback_history  the updates Happy Hare kept of one unit from before a baseline: not a record of the
//                          stream, but an entry of its session record's `sync_feedback_history`
//   flowguard              FlowGuard turned on or off between updates
export const FLOW_EVENTS = ['sync_feedback', 'sync_feedback_reset', 'sync_feedback_history', 'flowguard']
export const isFlowRecord = (record: { event?: unknown }) => FLOW_EVENTS.includes(String(record?.event))

// The most updates a page keeps of a stream before it starts again from a checkpoint: two hours of printing
export const FLOW_WINDOW = 14400
// The order of an update's numbers, where a reset has not said otherwise
export const FLOW_COLUMNS = [
  'd_mm',
  'sensor',
  'sensor_ui',
  'rd_current',
  'rd_tuned',
  'rd_target',
  'rd_ref',
  'x_est',
  'c_est',
  'level',
  'max_clog',
  'max_tangle',
  'relief_headroom',
  'active',
  'flow_rate',
  'rd_correction',
]
// The column each trace is drawn from
const SOURCES: [TraceName, string][] = [
  ['rd', 'rd_current'],
  ['rd_tuned', 'rd_tuned'],
  ['rd_target', 'rd_target'],
  ['rd_ref', 'rd_ref'],
  ['x_est', 'x_est'],
  ['c_est', 'c_est'],
  ['sensor', 'sensor'],
  ['sensor_ui', 'sensor_ui'],
  ['headroom', 'relief_headroom'],
  ['level', 'level'],
  ['correction', 'rd_correction'],
]

type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const numeric = (value: unknown) => (finite(value) ? value : null)

interface Tick {
  time: number
  v: (number | null)[]
  columns: string[]
  // The controller was reset before it: a run's first, where the reset was a hard one
  reset?: 'hard' | 'soft'
  tool?: number
  autotune?: { rd: number; note: string }
  note?: string
  trigger?: string
  reason?: string
}
interface GateFlow {
  unit?: string
  header: FlowHeader
  columns: string[]
  ticks: Tick[]
  // A reset that no update has followed yet
  pending?: { hard: boolean; tool?: number }
}

const HEADER = ['rd_start', 'sensor_type', 'twolevel_active', 'buffer_range_mm', 'buffer_max_range_mm'] as const

export class StreamFlow {
  private flows = new Map<number, GateFlow>()
  // The gate last heard of, which is the one loaded
  current: number | null = null
  // The updates that came one at a time, as the stream brought them
  ticks = 0
  // Counts every change, for whoever draws it to know there is something new
  version = 0

  get length() {
    let length = 0
    for (const flow of this.flows.values()) length += flow.ticks.length
    return length
  }

  // The gates there is anything of, in order
  gates(): number[] {
    return [...this.flows.keys()].filter((gate) => this.flows.get(gate)!.ticks.length).sort((a, b) => a - b)
  }

  private flow(gate: number): GateFlow {
    let flow = this.flows.get(gate)
    if (!flow) this.flows.set(gate, (flow = { header: { gate }, columns: FLOW_COLUMNS, ticks: [] }))
    return flow
  }

  private reset(record: Fields) {
    const gate = numeric(record.gate)
    if (gate === null) return
    const flow = this.flow(gate),
      columns = list(record.columns).map(String)
    if (columns.length) flow.columns = columns
    if (typeof record.unit === 'string') flow.unit = record.unit
    const header: FlowHeader = { gate }
    for (const name of HEADER) if (record[name] != null) Object.assign(header, { [name]: record[name] })
    flow.header = header
    // A soft reset on top of a hard one that no update has followed is still the start of a run
    flow.pending = {
      hard: record.hard !== false || Boolean(flow.pending?.hard),
      ...(finite(record.tool) ? { tool: record.tool } : {}),
    }
    this.current = gate
  }

  private tick(gate: number, time: number, v: unknown[], marks: Fields) {
    const flow = this.flow(gate),
      autotune = fields(marks.autotune),
      tick: Tick = { time, v: v.map(numeric), columns: flow.columns }
    if (flow.pending) {
      tick.reset = flow.pending.hard ? 'hard' : 'soft'
      if (flow.pending.tool !== undefined) tick.tool = flow.pending.tool
      delete flow.pending
    }
    if (finite(autotune.rd)) tick.autotune = { rd: autotune.rd, note: String(autotune.note ?? '') }
    if (marks.rd_note != null) tick.note = String(marks.rd_note)
    if (marks.trigger) {
      tick.trigger = String(marks.trigger)
      tick.reason = String(marks.reason ?? '')
    }
    // A clock that has gone back is a printer that has restarted: what the gate had is of another run
    if (flow.ticks.length && time < flow.ticks.at(-1)!.time) flow.ticks = []
    flow.ticks.push(tick)
    this.current = gate
  }

  // What Happy Hare kept of a unit: it stands in place of all that was known of that unit's gates
  private kept(record: Fields) {
    const rows = list(record.rows).map(list),
      resets = list(record.resets).map(fields),
      marks = new Map(list(record.marks).map((mark) => [fields(mark).row, fields(mark)]))
    for (const [gate, flow] of this.flows)
      if (flow.unit === record.unit || flow.unit === undefined) this.flows.delete(gate)
    rows.forEach((row, index) => {
      for (const reset of resets)
        if (reset.row === index) this.reset({ unit: record.unit, columns: record.columns, ...reset })
      const [time, gate, ...v] = row
      if (finite(time) && finite(gate)) this.tick(gate, time, v, marks.get(index) ?? {})
    })
    for (const reset of resets)
      if (finite(reset.row) && reset.row >= rows.length)
        this.reset({ unit: record.unit, columns: record.columns, ...reset })
  }

  accept(record: { event: string }): void {
    const all = record as unknown as Fields
    if (record.event === 'sync_feedback_reset') this.reset(all)
    else if (record.event === 'sync_feedback_history') this.kept(all)
    else if (record.event === 'sync_feedback') {
      if (!finite(all.gate) || !finite(all.timestamp)) return
      this.tick(all.gate, all.timestamp, list(all.v), all)
      this.ticks++
    } else return
    this.version++
  }

  // One gate's runs, joined end to end: the time other gates were printing is left out
  history(gate: number | null = this.current): FlowHistory {
    const history = emptyHistory(),
      flow = gate === null ? undefined : this.flows.get(gate)
    if (!flow) return history
    history.header = flow.header
    const traces: Record<string, Series> = Object.fromEntries(SOURCES.map(([name]) => [name, []]))
    let elapsed = 0,
      mm = 0,
      signed = 0,
      tripped = ''
    flow.ticks.forEach((tick, index) => {
      const before = flow.ticks[index - 1],
        at = (name: string) => tick.v[tick.columns.indexOf(name)] ?? null
      if (before && tick.reset !== 'hard') elapsed += Math.max(0, tick.time - before.time)
      for (const [name, column] of SOURCES) traces[name].push(at(column))
      const moved = at('d_mm') ?? 0,
        active = at('active')
      mm += Math.abs(moved)
      signed += moved
      history.t.push(elapsed)
      history.mm.push(mm)
      history.signed.push(signed)
      history.moved.push(moved !== 0)
      history.active.push(active === null ? null : active !== 0)
      if (tick.reset && index) history.resets.push(index)
      if (tick.autotune) history.autotune.push({ index, ...tick.autotune })
      if (tick.note !== undefined) history.notes.push({ index, note: tick.note })
      // A trip is said again by every update until it is cleared: it is marked once
      if (tick.reset === 'hard') tripped = ''
      const trigger = tick.trigger ?? ''
      if (trigger && trigger !== tripped)
        history.trips.push({ index, kind: trigger, reason: tick.reason ?? '', gate: gate! })
      tripped = trigger
    })
    // The level says less than the headroom it is worked out from, so it is drawn only where that is missing
    if (traces.headroom.some((value) => value !== null)) traces.level = []
    for (const [name, series] of Object.entries(traces))
      if (series.some((value) => value !== null)) history.traces[name as TraceName] = series
    return history
  }
}
