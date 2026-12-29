/*
 * Happy Hare Console
 * Sync-feedback log
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Reads the log Happy Hare's sync controller writes with `sync_feedback_debug_log` (`sync_<gate>.jsonl`), and
 *       the one its simulator writes, into a FlowGuard history, and writes a history back out in the same form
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

type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {})
const numeric = (value: unknown) => (finite(value) ? value : null)

// Python writes an infinite or missing number as a bare word, which is not JSON
const line = (text: string): Fields | null => {
  try {
    return fields(JSON.parse(text.replace(/(?<=[:[,]\s*)-?(?:Infinity|NaN)\b/g, 'null')))
  } catch {
    return null
  }
}

// Whether a file's text is such a log: its first line is a header or a controller update
export function isFlowLog(text: string): boolean {
  const first = text.trimStart().split('\n', 1)[0]
  if (!first.startsWith('{')) return false
  const record = line(first)
  return Boolean(record && ('header' in record || ('input' in record && 'output' in record)))
}

// Where each trace is found in an update
const SOURCES: [TraceName, 'input' | 'output' | 'truth', string][] = [
  ['rd', 'output', 'rd_current'],
  ['rd_tuned', 'output', 'rd_tuned'],
  ['rd_true', 'truth', 'rd_true'],
  ['rd_ref', 'output', 'rd_ref'],
  ['rd_ref_smoothed', 'output', 'rd_ref_smoothed'],
  ['rd_target', 'output', 'rd_target'],
  ['sensor', 'input', 'sensor'],
  ['sensor_ui', 'output', 'sensor_ui'],
  ['x_est', 'output', 'x_est'],
  ['c_est', 'output', 'c_est'],
  ['spring', 'truth', 'spring_mm'],
]

export function parseFlowLog(text: string): FlowHistory {
  const history = emptyHistory()
  const traces: Record<string, Series> = Object.fromEntries(
    [...SOURCES.map(([name]) => name), 'headroom', 'level', 'correction'].map((name) => [name, []]),
  )
  const stamps: (number | null)[] = [],
    steps: number[] = []
  let header: FlowHeader | null = null,
    reset = false,
    mm = 0,
    signed = 0
  for (const row of text.split('\n')) {
    const record = row.trim() ? line(row) : null
    if (!record) continue
    if ('header' in record) {
      // The first describes the run. Any after it is the controller starting again
      if (header) reset = true
      else header = fields(record.header) as FlowHeader
      continue
    }
    if (!('input' in record) && !('output' in record)) continue
    const parts = { input: fields(record.input), output: fields(record.output), truth: fields(record.truth) },
      flowguard = fields(parts.output.flowguard),
      autotune = fields(parts.output.autotune),
      index = stamps.length
    for (const [name, part, field] of SOURCES) traces[name].push(numeric(parts[part][field]))
    traces.headroom.push(numeric(flowguard.relief_headroom))
    traces.level.push(numeric(flowguard.level))
    traces.correction.push(numeric(parts.output.rd_correction))
    const moved = numeric(parts.input.d_mm) ?? 0
    mm += Math.abs(moved)
    signed += moved
    history.mm.push(mm)
    history.signed.push(signed)
    history.moved.push(moved !== 0)
    history.active.push(typeof flowguard.active === 'boolean' ? flowguard.active : null)
    stamps.push(numeric(parts.input.t_s))
    steps.push(numeric(parts.input.dt_s) ?? numeric(fields(record.meta).dt_s) ?? 1)
    if (finite(autotune.rd)) history.autotune.push({ index, rd: autotune.rd, note: String(autotune.note ?? '') })
    if (parts.output.rd_note != null) history.notes.push({ index, note: String(parts.output.rd_note) })
    if (flowguard.trigger)
      history.trips.push({ index, kind: String(flowguard.trigger), reason: String(flowguard.reason ?? '') })
    if (reset) history.resets.push(index)
    reset = false
  }
  // The time each update was made, where every one has it and none goes back. Otherwise the gaps between them add up
  const stamped = stamps.every((stamp, index) => stamp !== null && (index === 0 || stamp >= stamps[index - 1]!))
  let elapsed = 0
  history.t = stamps.map((stamp, index) =>
    stamped ? stamp! - stamps[0]! : index === 0 ? 0 : (elapsed += Math.max(0, steps[index])),
  )
  history.header = header ?? {}
  // The level says less than the headroom it is worked out from, so it is drawn only where that is missing
  if (traces.headroom.some((value) => value !== null)) traces.level = []
  for (const [name, series] of Object.entries(traces))
    if (series.some((value) => value !== null)) history.traces[name as TraceName] = series
  return history
}

// A history as the lines of such a log. What a history does not have of an update is left out of it
export function flowLogText(history: FlowHistory): string {
  const at = (name: TraceName, index: number) => history.traces[name]?.[index] ?? undefined
  const autotune = new Map(history.autotune.map((point) => [point.index, point])),
    notes = new Map(history.notes.map((note) => [note.index, note.note])),
    trips = new Map(history.trips.map((trip) => [trip.index, trip])),
    resets = new Set(history.resets)
  const lines = [JSON.stringify({ header: history.header })]
  history.t.forEach((time, index) => {
    if (resets.has(index)) lines.push(JSON.stringify({ header: history.header }))
    const before = index ? index - 1 : 0,
      trip = trips.get(index)
    lines.push(
      JSON.stringify({
        input: {
          tick: index,
          t_s: time,
          dt_s: time - history.t[before],
          d_mm: history.signed[index] - (index ? history.signed[before] : 0),
          sensor: at('sensor', index),
        },
        output: {
          rd_current: at('rd', index),
          rd_tuned: at('rd_tuned', index),
          rd_ref: at('rd_ref', index),
          rd_ref_smoothed: at('rd_ref_smoothed', index),
          rd_target: at('rd_target', index),
          rd_note: notes.get(index) ?? null,
          x_est: at('x_est', index),
          c_est: at('c_est', index),
          sensor_ui: at('sensor_ui', index),
          flowguard: {
            active: history.active[index] ?? undefined,
            level: at('level', index),
            trigger: trip?.kind ?? '',
            reason: trip?.reason ?? '',
            relief_headroom: at('headroom', index),
          },
          autotune: { rd: autotune.get(index)?.rd ?? null, note: autotune.get(index)?.note ?? '' },
          rd_correction: at('correction', index),
        },
        ...(at('rd_true', index) !== undefined || at('spring', index) !== undefined
          ? { truth: { rd_true: at('rd_true', index), spring_mm: at('spring', index) } }
          : {}),
      }),
    )
  })
  return lines.join('\n') + '\n'
}
