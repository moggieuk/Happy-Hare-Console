/*
 * Happy Hare Console
 * File summary
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Says what a file that has just been loaded holds, for the page to tell whoever loaded it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { duration } from './flow-graph.ts'
import { FLOW_VIEWS } from './flow-history.ts'
import type { FlowHistory, FlowView } from './flow-history.ts'
import type { StreamFlow } from './flow-stream.ts'
import { key, t, tc } from './i18n.ts'
import type { MessageKey } from './i18n.ts'
import { finite } from './util.ts'

export interface FileSummary {
  name: string
  // What kind of file it is
  kind: string
  rows: { label: string; value: string }[]
}

// A stretch of time as it is read: seconds while they are few, then minutes and hours
export function span(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds)),
    pad = (value: number) => String(value).padStart(2, '0'),
    hours = Math.floor(whole / 3600),
    minutes = Math.floor((whole % 3600) / 60)
  return hours ? `${hours}:${pad(minutes)}:${pad(whole % 60)}` : `${minutes}:${pad(whole % 60)}`
}

const row = (label: string, value: string | number) => ({ label, value: String(value) })
// A gate with both a buffer and an encoder has a history of each, and a trip is in its own detector's: it is
// then said which of the two made it
const tripsOf = (histories: FlowHistory[]) => {
  const trips = histories.flatMap((history) =>
    history.trips.map((trip) => {
      const values = { kind: trip.kind.toLocaleUpperCase(), gate: trip.gate ?? '?' }
      if ((history.views?.length ?? 0) < 2) return t('FileSummary.Trip', values)
      return history.view === 'encoder' ? t('FileSummary.TripEncoder', values) : t('FileSummary.TripBuffer', values)
    }),
  )
  return trips.length ? trips.join(', ') : t('FileSummary.None')
}

type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {})

// When a recording begins, where its session record says when the printer's clock read zero: Happy Hare's
// `clock_epoch`, to which a record's timestamp is added
export function recordedAt(session: object | undefined): Date | null {
  const { clock_epoch: epoch, timestamp: stamp } = fields(session)
  return finite(epoch) && finite(stamp) ? new Date((epoch + stamp) * 1000) : null
}
// The prints a recording has any of: those it saw start, and the one under way where it begins
export function printsOf(records: object[]): string[] {
  return prints(records as Fields[])
}
function prints(records: Fields[]): string[] {
  const mmu = fields(fields(fields(records[0]?.state).printer).mmu),
    under = ['started', 'printing', 'pause_locked', 'paused'].includes(String(mmu.print_state)),
    started = records.filter((record) => record.event === 'print_start').map((record) => String(record.filename ?? ''))
  const files = [...(under ? [String(mmu.print_file ?? '')] : []), ...started]
  return [...new Set(files.map((file) => file || t('FileSummary.PrintUnnamed')))]
}

// A telemetry recording: when it was made, how long it is, what was done in it and what it has of the sync controller
export function recordingSummary(name: string, records: object[], flow: StreamFlow, checkpoint: boolean): FileSummary {
  return summed(name, records as Fields[], flow, checkpoint)
}
function summed(name: string, records: Fields[], flow: StreamFlow, checkpoint: boolean): FileSummary {
  const count = (event: string) => records.filter((record) => record.event === event).length,
    stamps = records.map((record) => record.timestamp).filter(finite),
    gates = flow.gates(),
    recorded = recordedAt(records[0]),
    printed = printsOf(records)
  return {
    name,
    kind: checkpoint ? t('FileSummary.RecordingPart') : t('FileSummary.Recording'),
    rows: [
      ...(recorded ? [row(t('FileSummary.Recorded'), recorded.toLocaleString())] : []),
      ...(printed.length ? [row(t('FileSummary.Print'), printed.join(', '))] : []),
      row(t('FileSummary.Records'), records.length),
      row(t('FileSummary.Duration'), span(stamps.length ? Math.max(...stamps) - Math.min(...stamps) : 0)),
      row(t('FileSummary.Toolchanges'), count('toolchange')),
      row(t('FileSummary.Moves'), count('movement_start')),
      row(
        t('FileSummary.Sync'),
        gates.length
          ? tc('FileSummary.SyncGates', gates.length, { updates: flow.length, gates: gates.join(', ') })
          : t('FileSummary.None'),
      ),
      ...(gates.length ? [row(t('FileSummary.Detectors'), detectors(gates.flatMap((gate) => flow.views(gate))))] : []),
      ...(gates.length
        ? [
            row(
              t('FileSummary.Trips'),
              tripsOf(gates.flatMap((gate) => flow.views(gate).map((view) => flow.history(gate, view)))),
            ),
          ]
        : []),
    ],
  }
}

// What was captured of a printer's status
export const captureSummary = (name: string, steps: number): FileSummary => ({
  name,
  kind: t('FileSummary.Capture'),
  rows: [row(t('FileSummary.Steps'), steps)],
})

// What the updates are of: a sync-feedback buffer's controller, an encoder's clog detection, or both
const DETECTOR: Record<FlowView, MessageKey> = {
  buffer: key('FileSummary.DetectorBuffer'),
  encoder: key('FileSummary.DetectorEncoder'),
}
const detectors = (views: FlowView[]) =>
  FLOW_VIEWS.filter((view) => views.includes(view))
    .map((view) => t(DETECTOR[view]))
    .join(', ')

// One gate's graph, on its own: `all` is each graph the file has of the gate, where it has more than the one drawn
export function gateSummary(name: string, history: FlowHistory, old = false, all = [history]): FileSummary {
  const { gate, tool } = history.header
  return {
    name,
    kind: old ? t('FileSummary.OldLog') : t('FileSummary.GateFile'),
    rows: [
      ...(gate === undefined ? [] : [row(t('FileSummary.Gate'), gate)]),
      ...(tool === undefined ? [] : [row(t('FileSummary.Tool'), `T${tool}`)]),
      row(t('FileSummary.Updates'), history.t.length),
      row(t('FileSummary.Printing'), span(duration(history))),
      ...(history.runs ? [row(t('FileSummary.Runs'), history.runs.length)] : []),
      ...(history.views?.length ? [row(t('FileSummary.Detectors'), detectors(history.views))] : []),
      row(t('FileSummary.Trips'), tripsOf(all)),
    ],
  }
}
