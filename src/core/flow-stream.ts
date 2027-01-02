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
import { DIAL_VALUES, ENCODER_VALUES } from './flow-history.ts'
import type { FlowHeader, FlowHistory, FlowView, Series, TraceName } from './flow-history.ts'
import { finite } from './util.ts'

// The records the controller puts in the stream. None of them is a step: they are drawn by the graph alone
//   sync_feedback          one update of the controller, its numbers in `v` in the order of `columns`. Where the
//                          unit has an encoder, its clog detection is more columns of the same update (`enc_...`),
//                          and they are all of them where it has no buffer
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
// The same for an encoder's clog detection, and what each column is multiplied by: its flow is a fraction
const ENCODER_SOURCES: [TraceName, string, number][] = [
  ['enc_headroom', 'enc_headroom', 1],
  ['enc_least', 'enc_min_headroom', 1],
  ['enc_length', 'enc_detection_length', 1],
  ['enc_flow', 'enc_flow_rate', 100],
]
// The columns that say a gate's updates have a view
const VIEW_COLUMNS: Record<FlowView, string[]> = {
  buffer: ['sensor', 'rd_current', 'level'],
  encoder: ['enc_headroom'],
}

type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const numeric = (value: unknown) => (finite(value) ? value : null)

interface Tick {
  time: number
  v: (number | null)[]
  columns: string[]
  // The reset the controller was given before it, as Happy Hare said it: a run's first, where it was a hard one
  reset?: Fields
  autotune?: { rd: number; note: string; save?: boolean }
  note?: string
  trigger?: string
  reason?: string
  // The detector that tripped, where it is said
  source?: string
}
interface GateFlow {
  unit?: string
  header: FlowHeader
  columns: string[]
  ticks: Tick[]
  // A reset that no update has followed yet
  pending?: Fields
}

const HEADER = ['rd_start', 'sensor_type', 'twolevel_active', 'buffer_range_mm', 'buffer_max_range_mm'] as const
// What a reset says that is kept to be written out again
const RESET = [...HEADER, 'flowguard_max_relief', 'encoder'] as const
const hard = (reset: Fields | undefined) => Boolean(reset) && reset!.hard !== false

// The first line of a file that holds one gate's updates and nothing else
export const FLOW_FILE = 'sync_feedback_file'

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

  // The gate a time on the printer's clock belongs to: the one whose next update comes first, which is the gate a
  // toolchange under way is loading, or failing any the one updated last
  gateFrom(stamp: number): number | null {
    let next: number | null = null,
      soonest = Infinity,
      last: number | null = null,
      latest = -Infinity
    for (const [gate, flow] of this.flows) {
      const ticks = flow.ticks
      if (!ticks.length) continue
      let low = 0,
        high = ticks.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (ticks[middle].time < stamp) low = middle + 1
        else high = middle
      }
      if (low < ticks.length && ticks[low].time < soonest) [next, soonest] = [gate, ticks[low].time]
      if (ticks.at(-1)!.time > latest) [last, latest] = [gate, ticks.at(-1)!.time]
    }
    return next ?? last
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
    if (record.encoder && typeof record.encoder === 'object') {
      const { name, desired_headroom: desired, detection_mode: mode } = fields(record.encoder)
      header.encoder = {
        ...(typeof name === 'string' ? { name } : {}),
        ...(finite(desired) ? { desired_headroom: desired } : {}),
        ...(finite(mode) ? { detection_mode: mode } : {}),
      }
    }
    if (flow.unit !== undefined) header.unit = flow.unit
    // No tool is selected (-1) when a gate is loaded by hand: the run is then not a tool's
    const tool = finite(record.tool) && record.tool >= 0 ? record.tool : undefined
    if (tool !== undefined) header.tool = tool
    flow.header = header
    const kept: Fields = { hard: record.hard !== false || hard(flow.pending) }
    if (tool !== undefined) kept.tool = tool
    for (const name of RESET) if (record[name] != null) kept[name] = record[name]
    // A soft reset on top of a hard one that no update has followed is still the start of a run
    flow.pending = kept
    this.current = gate
  }

  private tick(gate: number, time: number, v: unknown[], marks: Fields) {
    const flow = this.flow(gate),
      autotune = fields(marks.autotune),
      tick: Tick = { time, v: v.map(numeric), columns: flow.columns }
    if (typeof marks.unit === 'string' && flow.unit === undefined) flow.header.unit = flow.unit = marks.unit
    if (flow.pending) {
      tick.reset = flow.pending
      delete flow.pending
    }
    if (finite(autotune.rd))
      tick.autotune = {
        rd: autotune.rd,
        note: String(autotune.note ?? ''),
        ...(typeof autotune.save === 'boolean' ? { save: autotune.save } : {}),
      }
    if (marks.rd_note != null) tick.note = String(marks.rd_note)
    if (marks.trigger) {
      tick.trigger = String(marks.trigger)
      tick.reason = String(marks.reason ?? '')
      if (typeof marks.source === 'string') tick.source = marks.source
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
    const said = (reset: Fields) => this.reset({ unit: record.unit, columns: record.columns, ...reset })
    rows.forEach((row, index) => {
      for (const reset of resets) if (reset.row === index) said(reset)
      const [time, gate, ...v] = row
      if (finite(time) && finite(gate)) this.tick(gate, time, v, { ...marks.get(index), unit: record.unit })
    })
    for (const reset of resets) if (finite(reset.row) && reset.row >= rows.length) said(reset)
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

  // What a gate's updates can be drawn as: the buffer's controller, the encoder's clog detection, or either
  views(gate: number | null = this.current): FlowView[] {
    const flow = gate === null ? undefined : this.flows.get(gate),
      seen = new Set<string[]>()
    for (const tick of flow?.ticks ?? []) seen.add(tick.columns)
    const has = (view: FlowView) =>
      [...seen].some((columns) => VIEW_COLUMNS[view].some((name) => columns.includes(name)))
    return (['buffer', 'encoder'] as const).filter(has)
  }

  // One gate's runs, joined end to end: the time other gates were printing is left out. Of a gate with both a
  // buffer and an encoder it is one of them, the buffer unless the encoder is asked for
  history(gate: number | null = this.current, wanted?: FlowView): FlowHistory {
    const history = emptyHistory(),
      flow = gate === null ? undefined : this.flows.get(gate)
    if (!flow) return history
    const views = this.views(gate),
      view = wanted && views.includes(wanted) ? wanted : (views[0] ?? 'buffer'),
      encoder = view === 'encoder'
    history.view = view
    history.views = views
    history.header = flow.header
    const sources: [TraceName, string, number][] = encoder ? ENCODER_SOURCES : SOURCES.map(([name, c]) => [name, c, 1])
    const traces: Record<string, Series> = Object.fromEntries(sources.map(([name]) => [name, []]))
    const dial = Object.fromEntries(DIAL_VALUES.map((name) => [name, [] as Series])) as NonNullable<FlowHistory['dial']>
    history.stamps = []
    history.runs = []
    history.dial = dial
    const watching = { buffer: [] as (boolean | null)[], encoder: [] as (boolean | null)[] },
      encoderDial = Object.fromEntries(ENCODER_VALUES.map((name) => [name, [] as Series])) as NonNullable<
        FlowHistory['encoder']
      >
    history.watching = watching
    if (views.includes('encoder')) history.encoder = encoderDial
    history.triggers = []
    history.tripped = { buffer: [], encoder: [] }
    history.otherTrips = []
    const said: Record<FlowView, string> = { buffer: '', encoder: '' }
    let elapsed = 0,
      mm = 0,
      signed = 0
    flow.ticks.forEach((tick, index) => {
      const before = flow.ticks[index - 1],
        begins = hard(tick.reset) || index === 0,
        at = (name: string) => tick.v[tick.columns.indexOf(name)] ?? null
      if (before && !begins) elapsed += Math.max(0, tick.time - before.time)
      for (const [name, column, times] of sources) {
        const value = at(column)
        traces[name].push(value === null ? null : value * times)
      }
      for (const name of DIAL_VALUES) dial[name].push(at(name))
      for (const name of ENCODER_VALUES) encoderDial[name].push(at(name))
      const armed = (value: number | null) => (value === null ? null : value !== 0)
      watching.buffer.push(armed(at('active')))
      watching.encoder.push(armed(at('enc_active')))
      const moved = at('d_mm') ?? 0,
        active = at(encoder ? 'enc_active' : 'active')
      mm += Math.abs(moved)
      signed += moved
      history.t.push(elapsed)
      history.stamps!.push(tick.time)
      history.mm.push(mm)
      history.signed.push(signed)
      history.moved.push(moved !== 0)
      history.active.push(active === null ? null : active !== 0)
      if (tick.reset && index) history.resets.push(index)
      if (begins) history.runs!.push({ index, ...(finite(tick.reset?.tool) ? { tool: tick.reset.tool } : {}) })
      // Autotune is the sync controller's: the encoder's graph has no rotation distance to mark it on
      if (tick.autotune && !encoder) history.autotune.push({ index, rd: tick.autotune.rd, note: tick.autotune.note })
      if (tick.note !== undefined) history.notes.push({ index, note: tick.note })
      // A trip is said again by every update until it is cleared: it is marked once
      if (begins) said.buffer = said.encoder = ''
      // A trip is the detector's that made it: an update that does not say which is the buffer's. It is drawn on
      // that detector's graph, and marked on the other's where the gate has both
      const by: FlowView = tick.source === 'encoder' ? 'encoder' : 'buffer'
      for (const detector of ['buffer', 'encoder'] as const) {
        const trigger = detector === by ? (tick.trigger ?? '') : ''
        if (trigger && trigger !== said[detector] && (detector === view || views.includes(detector)))
          (detector === view ? history.trips : history.otherTrips!).push({
            index,
            kind: trigger,
            reason: tick.reason ?? '',
            gate: gate!,
            ...(tick.source ? { source: tick.source } : {}),
          })
        said[detector] = trigger
        history.tripped![detector].push(trigger)
      }
      history.triggers!.push(history.tripped![view][index])
    })
    // The level says less than the headroom it is worked out from, so it is drawn only where that is missing
    if (traces.headroom?.some((value) => value !== null)) traces.level = []
    for (const [name, series] of Object.entries(traces))
      if (series.some((value) => value !== null)) history.traces[name as TraceName] = series
    return history
  }

  // One gate's updates as the lines of a file: the records the stream had them in, under a line that says what it is
  fileText(gate: number | null = this.current): string {
    const flow = gate === null ? undefined : this.flows.get(gate)
    if (!flow) return ''
    const of = { unit: flow.unit, gate }
    const lines: Fields[] = [{ event: FLOW_FILE, schema: 'happy_hare.motion', version: 1, ...of }]
    for (const tick of flow.ticks) {
      if (tick.reset)
        lines.push({ event: 'sync_feedback_reset', ...of, timestamp: tick.time, columns: tick.columns, ...tick.reset })
      lines.push({
        event: 'sync_feedback',
        ...of,
        timestamp: tick.time,
        v: tick.v,
        ...(tick.autotune ? { autotune: tick.autotune } : {}),
        ...(tick.note !== undefined ? { rd_note: tick.note } : {}),
        ...(tick.trigger ? { trigger: tick.trigger, reason: tick.reason } : {}),
        ...(tick.trigger && tick.source ? { source: tick.source } : {}),
      })
    }
    return lines.map((line) => JSON.stringify(line)).join('\n') + '\n'
  }
}

// Whether a file is a recording of the whole telemetry stream, by its first line: one for the page to play, which
// holds every gate's updates among its moves
export function isTelemetryFile(text: string): boolean {
  const first = text.trimStart().split('\n', 1)[0]
  try {
    const start = fields(JSON.parse(first))
    return start.schema === 'happy_hare.motion' && start.event !== FLOW_FILE
  } catch {
    return false
  }
}
// Whether a file's text is one gate's updates, by its first line
export function isFlowFile(text: string): boolean {
  const first = text.trimStart().split('\n', 1)[0]
  try {
    return fields(JSON.parse(first)).event === FLOW_FILE
  } catch {
    return false
  }
}
// Such a file as the updates it holds. A line that is not a record is passed over
export function parseFlowFile(text: string): StreamFlow {
  const flow = new StreamFlow()
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const record = fields(JSON.parse(line))
      if (typeof record.event === 'string') flow.accept(record as { event: string })
    } catch {
      // Not a record
    }
  }
  return flow
}
