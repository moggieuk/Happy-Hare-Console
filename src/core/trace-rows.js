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

import { isInternalUpdate } from './steps.js'
import { changeRows, traceText, toolheadText, configurationLabel } from './trace-text.js'

// What a trace row shows, as one string: a row is made again only when this changes
export function traceRowKey(e, showDetails, compressed) {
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
const recorded = (telemetry) =>
  Array.isArray(telemetry?.changes) && telemetry.changes.every((change) => Array.isArray(change.path))
    ? { changes: changeRows(telemetry.changes) }
    : { json: JSON.stringify(telemetry, null, 2) }

// One step's row. `records` are the telemetry records by sequence, wanted only with `showDetails`
export function traceRowModel(e, { showDetails, records, compressed }) {
  const internal = isInternalUpdate(e)
  const [sequence, time, type, ...detail] = traceText(e).split(' · ')
  const reason = e.label || e.telemetry?.start?.label
  const row = {
    seq: e.seq,
    internal,
    lead: `${sequence} · ${time} · `,
    type: internal ? 'internal' : type,
    // Detailed provenance stays in the tooltip
    tooltip: [
      e.origin,
      e.fast_bowden && compressed ? 'Compressed Bowden playback' : '',
      ...(e.changes || []).map(
        (c) => `${configurationLabel(c.name)}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`,
      ),
    ]
      .filter(Boolean)
      .join(' · '),
  }
  // A move is headed by its reason or its G-code, with what it did on the lines below
  if ((e.kind === 'movement' || e.kind === 'toolhead') && reason) {
    row.heading = reason
    row.details = detail.join(' · ')
    // Where a move that also extruded took the toolhead, on a line of its own
    if (e.kind === 'movement' && e.toolhead) row.toolhead = toolheadText(e.toolhead)
  } else if (internal) {
    const name = e.telemetry?.event
    row.text = ' · ' + (name && name !== 'state_delta' ? name.replaceAll('_', ' ') : 'State update')
    row.body = e.telemetry?.changes
      ? { changes: changeRows(e.telemetry.changes) }
      : { json: JSON.stringify(e.telemetry || e.state, null, 2) }
  } else row.text = ` · ${detail.join(' · ')}`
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
export function tickMarks(markers, last) {
  let labelled = 0
  return markers.map(({ index, label }) => ({
    left: `${last > 0 ? (100 * index) / last : 0}%`,
    label: label || '',
    above: Boolean(label) && labelled++ % 2 === 1,
  }))
}

// One row per Happy Hare object in an update: [object, [[field, value as JSON], ...]]
export function captureRows(delta) {
  return Object.entries(delta || {})
    .filter(([name]) => /^mmu(_\w+)?( |$)/.test(name))
    .map(([name, fields]) => [name, Object.entries(fields).map(([field, value]) => [field, JSON.stringify(value)])])
}
const MAX_ROWS = 500
// Objects reported together are one update: they share a box and its time, as a telemetry event's lines do.
// `initial` marks the full status a subscription starts from; `seq` ties the rows to the replay step they belong to.
// Gives back the groups with this one added, the oldest dropped once more than 500 rows are listed
export function captureAdded(groups, delta, eventtime, initial = false, seq = null) {
  const rows = captureRows(delta)
  if (!rows.length) return groups
  const next = [
    ...groups,
    {
      seq,
      initial,
      time: Number(eventtime).toFixed(2) + 's',
      rows: rows.map(([name, fields]) => ({
        heading: `printer['${name}']`,
        fields,
        note: initial ? ` initial status · ${fields.length} fields` : null,
      })),
    },
  ]
  for (let count = next.reduce((sum, group) => sum + group.rows.length, 0); count > MAX_ROWS && next.length > 1;)
    count -= next.shift().rows.length
  return next
}
