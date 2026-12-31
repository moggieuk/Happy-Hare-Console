/*
 * Happy Hare Console
 * FlowGuard history
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the FlowGuard graph is drawn from, whichever source it came from: a sync-feedback log Happy Hare
 *       wrote, or the status of a printer being followed
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { finite } from './util.ts'

// Each line the graph can draw. `headroom` is FlowGuard's relief headroom in mm, which only a log has; `level` is
// what status has in its place, from -1, a tangle, to 1, a clog; `correction` is the rotation distance's, in percent.
// Those named `enc_` are an encoder's clog detection: the extrusion left before it declares a clog, the least that
// has been, the detection length in force, all in mm, and the flow it measured, in percent
export const TRACES = [
  'rd',
  'rd_tuned',
  'rd_true',
  'rd_ref',
  'rd_ref_smoothed',
  'rd_target',
  'correction',
  'sensor',
  'sensor_ui',
  'x_est',
  'c_est',
  'headroom',
  'level',
  'spring',
  'enc_headroom',
  'enc_least',
  'enc_length',
  'enc_flow',
] as const
export type TraceName = (typeof TRACES)[number]
export type Series = (number | null)[]
// What a gate's updates are drawn as: its sync-feedback buffer's controller, or its encoder's clog detection. A unit
// with both has both in the same updates, and they are drawn one at a time
export const FLOW_VIEWS = ['buffer', 'encoder'] as const
export type FlowView = (typeof FLOW_VIEWS)[number]

// What the sync controller says of itself when it starts, and again each time it is reset
export interface FlowHeader {
  rd_start?: number
  sensor_type?: string
  twolevel_active?: boolean
  buffer_range_mm?: number
  buffer_max_range_mm?: number
  // The gate a log was written for, which its name says, or the gate the stream's updates are of
  gate?: number
  // The unit that holds the gate, and the tool it was last loaded as, where the stream says
  unit?: string
  tool?: number
  // The unit's encoder, where its clog detection is in the updates
  encoder?: { name?: string; desired_headroom?: number; detection_mode?: number }
}
// A run: a gate synced, printed with and unloaded. A gate used again has another
export interface FlowRun {
  // Its first sample
  index: number
  tool?: number
}
// What the FlowGuard dial shows that the graph has no line for
export const DIAL_VALUES = ['level', 'max_clog', 'max_tangle', 'flow_rate'] as const
export type DialValue = (typeof DIAL_VALUES)[number]
// What the encoder's dial shows, by the column each is in
export const ENCODER_VALUES = ['enc_headroom', 'enc_min_headroom', 'enc_detection_length', 'enc_flow_rate'] as const
export type EncoderValue = (typeof ENCODER_VALUES)[number]
export interface FlowTrip {
  index: number
  // Happy Hare's own words for what tripped and why
  kind: string
  reason: string
  // The gate it was watching, where that is known
  gate?: number
  // Which detector it was, where the update says: `encoder`, or the buffer's FlowGuard
  source?: string
}
export interface FlowHistory {
  header: FlowHeader
  // Seconds since the first sample
  t: number[]
  // How far the extruder has moved by each sample: in all, and forward less back
  mm: number[]
  signed: number[]
  // Whether the extruder moved in the sample
  moved: boolean[]
  traces: Partial<Record<TraceName, Series>>
  // Whether FlowGuard was watching: it is not through a load, an unload or a purge
  active: (boolean | null)[]
  autotune: { index: number; rd: number; note: string }[]
  notes: { index: number; note: string }[]
  trips: FlowTrip[]
  // The samples the controller was reset before
  resets: number[]
  // Where the history is of the stream's updates: each sample's own time on the printer's clock, the runs it is
  // made of, and the dial's values
  stamps?: number[]
  runs?: FlowRun[]
  dial?: Record<DialValue, Series>
  // What FlowGuard had tripped on at each sample, which it says until it is cleared
  triggers?: string[]
  // Which of the gate's detectors this is a history of, and those the gate has
  view?: FlowView
  views?: FlowView[]
  // What each detector's dial shows, whichever of them the history is of: whether each was watching, and the
  // encoder's numbers
  watching?: Record<FlowView, (boolean | null)[]>
  encoder?: Record<EncoderValue, Series>
  // What each detector had tripped on at each sample, for its dial, and the trips the gate's other detector made:
  // they are marked on this graph too, which says to look at the other
  tripped?: Record<FlowView, string[]>
  otherTrips?: FlowTrip[]
}

export const emptyHistory = (): FlowHistory => ({
  header: {},
  t: [],
  mm: [],
  signed: [],
  moved: [],
  traces: {},
  active: [],
  autotune: [],
  notes: [],
  trips: [],
  resets: [],
})

// The traces a history has anything of
export const tracesOf = (history: FlowHistory): TraceName[] =>
  TRACES.filter((name) => history.traces[name]?.some((value) => value !== null))

// One reading of a printer's status
export interface FlowSample {
  // Seconds, on any clock that only goes forward
  time: number
  gate: number | null
  sensor: number | null
  sensor_ui: number | null
  level: number | null
  correction: number | null
  active: boolean | null
  trigger: string
  reason: string
  // The detector that tripped, where status says
  source?: string
  // The extruder's position, where status has it
  extruder: number | null
}

type Kept = FlowSample & { reset: boolean; tripped: boolean }
const VALUES = ['gate', 'sensor', 'sensor_ui', 'level', 'correction', 'active', 'trigger', 'extruder'] as const
const same = (a: FlowSample, b: FlowSample) => VALUES.every((name) => a[name] === b[name])

// The readings of a printer being followed, kept to a limit. Status says the same thing many times over, so a run of
// identical readings is kept as its first and its last
export class LiveFlow {
  private samples: Kept[] = []
  private limit: number
  // The gate FlowGuard last watched. Watching another is a new run, as it is a new file of Happy Hare's log: the
  // gates a toolchange passes over on its way are not
  private watched: number | null = null
  header: FlowHeader = {}
  // Counts every change, for whoever draws it to know there is something new
  version = 0

  constructor(limit = 20000) {
    this.limit = limit
  }

  get length() {
    return this.samples.length
  }

  clear() {
    this.samples = []
    this.watched = null
    this.version++
  }

  add(sample: FlowSample): void {
    const last = this.samples.at(-1),
      before = this.samples.at(-2),
      watching = sample.active === true
    // A clock that has gone back is a printer that has restarted: what it said before is of another run
    if (last && sample.time < last.time) return (this.clear(), this.add(sample))
    if (last && before && same(sample, last) && same(last, before) && !last.reset && !last.tripped) {
      last.time = sample.time
    } else {
      this.samples.push({
        ...sample,
        reset: this.watched !== null && watching && sample.gate !== this.watched,
        tripped: Boolean(sample.trigger) && sample.trigger !== (last?.trigger ?? ''),
      })
      if (watching) this.watched = sample.gate
      if (this.samples.length > this.limit) this.samples.splice(0, Math.ceil(this.limit / 4))
    }
    this.version++
  }

  history(): FlowHistory {
    const history = emptyHistory(),
      samples = this.samples,
      start = samples[0]?.time ?? 0
    history.header = this.header
    const column = (name: 'sensor' | 'sensor_ui' | 'level' | 'correction') => samples.map((sample) => sample[name])
    history.traces = {
      sensor: column('sensor'),
      sensor_ui: column('sensor_ui'),
      level: column('level'),
      correction: column('correction'),
    }
    let mm = 0,
      signed = 0
    samples.forEach((sample, index) => {
      const previous = samples[index - 1]?.extruder,
        moved = finite(sample.extruder) && finite(previous) ? sample.extruder - previous : 0
      mm += Math.abs(moved)
      signed += moved
      history.t.push(sample.time - start)
      history.mm.push(mm)
      history.signed.push(signed)
      history.moved.push(moved !== 0)
      history.active.push(sample.active)
      if (sample.reset) history.resets.push(index)
      if (sample.tripped)
        history.trips.push({
          index,
          kind: sample.trigger,
          reason: sample.reason,
          ...(sample.source ? { source: sample.source } : {}),
          ...(sample.gate !== null && sample.gate >= 0 ? { gate: sample.gate } : {}),
        })
    })
    return history
  }
}

type Objects = Record<string, Record<string, unknown> | undefined>
const reading = (value: unknown) => (finite(value) ? value : null)
// What a printer's status says of FlowGuard now. Null for a unit with no sync-feedback buffer, which reports none
export function flowSample(objects: Objects, time: number): FlowSample | null {
  const mmu = objects.mmu ?? {},
    state = mmu.sync_feedback_state
  if (state === null || state === undefined || state === 'unavailable') return null
  const flowguard = (mmu.flowguard ?? {}) as Record<string, unknown>
  // Where the extruder is now, or failing that where its last queued move ends
  const position = objects.motion_report?.live_position ?? objects.toolhead?.position
  return {
    time,
    gate: reading(mmu.gate),
    sensor: reading(mmu.sync_feedback_bias_raw),
    sensor_ui: reading(mmu.sync_feedback_bias_modelled),
    level: reading(flowguard.level),
    correction: reading(mmu.sync_feedback_rd_correction),
    active: typeof flowguard.active === 'boolean' ? flowguard.active : null,
    trigger: String(flowguard.trigger ?? ''),
    reason: String(flowguard.reason ?? ''),
    ...(flowguard.source ? { source: String(flowguard.source) } : {}),
    extruder: Array.isArray(position) ? reading(position[3]) : null,
  }
}
