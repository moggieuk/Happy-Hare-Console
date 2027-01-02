/*
 * Happy Hare Console
 * Trace rows
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the Movement trace and the Status capture list: a row for each step or update, and the marks on a
 *       timeline
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { isInternalUpdate } from './steps.ts'
import { changeRows, traceParts, traceText, toolheadText, configurationLabel } from './trace-text.ts'
import { t, tc } from './i18n.ts'
import type { ReplayEvent, StateChange, TelemetryRecord } from './types.ts'

// A step's telemetry as the row shows it: the changes of a state update, else the record as JSON
type Recorded = { changes: ReturnType<typeof changeRows> } | { json: string }
interface TraceRow {
  seq: number
  internal: boolean
  lead: string
  kind: string
  type: string
  tooltip: string
  heading?: string
  details?: string
  toolhead?: string
  text?: string
  body?: Recorded
  telemetry?: Recorded
}

// What a trace row shows, as one string: a row is made again only when this changes
export function traceRowKey(e: ReplayEvent, showDetails: boolean, compressed: boolean) {
  return [
    showDetails,
    compressed && e.fast_bowden,
    traceText(e),
    e.label || e.telemetry?.start?.label,
    e.origin,
    Boolean(e.telemetry?.outcome),
    (e.changes || []).map((c) => `${c.name}=${JSON.stringify(c.after)}`).join(),
  ].join('|')
}
// A state update is listed as the status subscription lists one; anything else is shown as recorded
function recorded(telemetry: unknown): Recorded {
  const changes = (telemetry as { changes?: StateChange[] } | null | undefined)?.changes
  return Array.isArray(changes) && changes.every((change) => Array.isArray(change.path))
    ? { changes: changeRows(changes) }
    : { json: JSON.stringify(telemetry, null, 2) }
}

// One step's row. `records` are the telemetry records by sequence, wanted only with `showDetails`
export function traceRowModel(
  e: ReplayEvent,
  {
    showDetails,
    records,
    compressed,
  }: { showDetails: boolean; records: Map<number | undefined, TelemetryRecord>; compressed: boolean },
) {
  const internal = isInternalUpdate(e)
  const { sequence, time, kind, type, detail } = traceParts(e)
  const reason = e.label || e.telemetry?.start?.label
  const row: TraceRow = {
    seq: e.seq,
    internal,
    lead: `${sequence} · ${time} · `,
    kind: internal ? 'internal' : kind,
    type: internal ? t('Panels.Trace.Internal') : type,
    // Detailed provenance stays in the tooltip
    tooltip: [
      e.origin,
      e.fast_bowden && compressed ? t('Trace.Compressed') : '',
      ...(e.changes || []).map((c) =>
        t('Trace.Change', {
          name: configurationLabel(c.name),
          before: JSON.stringify(c.before),
          after: JSON.stringify(c.after),
        }),
      ),
    ]
      .filter(Boolean)
      .join(' · '),
  }
  // A move is headed by its reason or its G-code, with what it did on the lines below
  if ((e.kind === 'movement' || e.kind === 'toolhead') && reason) {
    row.heading = reason
    row.details = detail
    // Where a move that also extruded took the toolhead, on a line of its own
    if (e.kind === 'movement' && e.toolhead) row.toolhead = toolheadText(e.toolhead)
  } else if (internal) {
    const name = e.telemetry?.event
    row.text = ' · ' + (name && name !== 'state_delta' ? name.replaceAll('_', ' ') : t('Trace.StateUpdate'))
    row.body = e.telemetry?.changes
      ? { changes: changeRows(e.telemetry.changes) }
      : { json: JSON.stringify(e.telemetry || e.state, null, 2) }
  } else row.text = ` · ${detail}`
  if (!internal && showDetails)
    row.telemetry = recorded(
      e.kind === 'movement'
        ? {
            start: records.get(e.telemetry?.start?.sequence) || e.telemetry?.start,
            outcome: records.get(e.telemetry?.outcome?.sequence) || e.telemetry?.outcome,
          }
        : records.get(e.seq) || e.telemetry || e.changes || { event: e.kind, label: e.label },
    )
  return row
}

// A timeline's marks. Their labels alternate below and above the slider, so neighbors do not run together
export function tickMarks(markers: { index: number; label?: string; kind?: string }[], last: number) {
  let labelled = 0
  return markers.map(({ index, label, kind }) => ({
    left: `${last > 0 ? (100 * index) / last : 0}%`,
    label: label || '',
    above: Boolean(label) && labelled++ % 2 === 1,
    // What the mark is of, where it is not a toolchange
    ...(kind ? { kind } : {}),
  }))
}

// One row per Happy Hare object in an update: [object, [[field, value as JSON], ...]]
type Delta = Record<string, Record<string, unknown>> | null | undefined
export function captureRows(delta: Delta) {
  return Object.entries(delta || {})
    .filter(([name]) => /^mmu(_\w+)?( |$)/.test(name))
    .map(([name, fields]): [string, [string, string][]] => [
      name,
      Object.entries(fields).map(([field, value]): [string, string] => [field, JSON.stringify(value)]),
    ])
}
const MAX_ROWS = 500
// Objects reported together are one update: they share a box and its time, as a telemetry event's lines do.
// `initial` marks the full status a subscription starts from; `seq` ties the rows to the replay step they belong to.
// Gives back the groups with this one added, the oldest dropped once more than 500 rows are listed
export interface CaptureGroup {
  seq: number | null
  initial: boolean
  time: string
  rows: { heading: string; fields: [string, string][]; note: string | null }[]
}
export function captureAdded(
  groups: CaptureGroup[],
  delta: Delta,
  eventtime: number,
  initial = false,
  seq: number | null = null,
) {
  const rows = captureRows(delta)
  if (!rows.length) return groups
  const next: CaptureGroup[] = [
    ...groups,
    {
      seq,
      initial,
      time: t('Trace.Time', { seconds: Number(eventtime).toFixed(2) }),
      rows: rows.map(([name, fields]) => ({
        heading: `printer['${name}']`,
        fields,
        note: initial ? ' ' + tc('Trace.InitialStatus', fields.length) : null,
      })),
    },
  ]
  for (let count = next.reduce((sum, group) => sum + group.rows.length, 0); count > MAX_ROWS && next.length > 1;)
    count -= next.shift()?.rows.length ?? 0
  return next
}
