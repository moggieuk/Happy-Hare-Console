/*
 * Happy Hare Console
 * File summary tests
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Checks what is said of a file that has just been loaded
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { gateSummary, printsOf, recordedAt, recordingSummary, span } from './file-summary.ts'
import { FLOW_COLUMNS, StreamFlow } from './flow-stream.ts'

const tick = (gate, timestamp, more = {}) => ({
  event: 'sync_feedback',
  unit: 'unit0',
  gate,
  timestamp,
  v: FLOW_COLUMNS.map(() => 0),
  ...more,
})
const reset = (gate, timestamp) => ({
  event: 'sync_feedback_reset',
  unit: 'unit0',
  gate,
  tool: gate,
  hard: true,
  timestamp,
})
const value = (summary, label) => summary.rows.find((row) => row.label === label)?.value

test('a stretch of time is read in minutes, and in hours once there are any', () => {
  assert.equal(span(5), '0:05')
  assert.equal(span(125.4), '2:05')
  assert.equal(span(3725), '1:02:05')
})

test('a recording is summed up by what was done in it and what it has of the sync controller', () => {
  const records = [
    { event: 'session', timestamp: 100 },
    { event: 'toolchange', timestamp: 101 },
    { event: 'movement_start', timestamp: 102 },
    { event: 'movement_start', timestamp: 103 },
    reset(2, 110),
    tick(2, 111),
    tick(2, 190, { trigger: 'tangle', reason: 'stuck' }),
  ]
  const flow = new StreamFlow()
  for (const record of records) flow.accept(record)
  const summary = recordingSummary('print.jsonl', records, flow, false)
  assert.equal(summary.name, 'print.jsonl')
  assert.equal(summary.kind, 'Telemetry recording')
  assert.equal(value(summary, 'Records'), '7')
  assert.equal(value(summary, 'Duration'), '1:30')
  assert.equal(value(summary, 'Toolchanges'), '1')
  assert.equal(value(summary, 'Moves'), '2')
  assert.equal(value(summary, 'FlowGuard updates'), '2, on gate 2')
  assert.equal(value(summary, 'FlowGuard trips'), 'TANGLE on gate 2')
})

test('a recording says when it was made, where Happy Hare says when its clock read zero', () => {
  const session = { event: 'session', timestamp: 1000, clock_epoch: 1798600000 }
  assert.equal(recordedAt(session).getTime(), 1798601000000)
  assert.equal(recordedAt({ event: 'session', timestamp: 1000 }), null)
  const summary = recordingSummary('print.jsonl', [session], new StreamFlow(), false)
  assert.equal(value(summary, 'Recorded'), new Date(1798601000000).toLocaleString())
  assert.equal(
    value(recordingSummary('old.jsonl', [{ event: 'session', timestamp: 1 }], new StreamFlow(), false), 'Recorded'),
    undefined,
  )
})

test('a recording names the prints it has any of: the one under way where it begins, and those it saw start', () => {
  const under = { event: 'session', state: { printer: { mmu: { print_state: 'paused', print_file: 'first.gcode' } } } }
  const idle = { event: 'session', state: { printer: { mmu: { print_state: 'ready', print_file: 'first.gcode' } } } }
  const started = (filename) => ({ event: 'print_start', filename })
  assert.deepEqual(printsOf([under, started('second.gcode'), started('second.gcode')]), ['first.gcode', 'second.gcode'])
  assert.deepEqual(printsOf([idle]), [])
  assert.deepEqual(printsOf([idle, started('')]), ['A print, with no file named'])
  const summary = recordingSummary('print.jsonl', [idle, started('benchy.gcode')], new StreamFlow(), false)
  assert.equal(value(summary, 'Print'), 'benchy.gcode')
})

test('a trip on a gate with both a buffer and an encoder says which of them made it', () => {
  const columns = [...FLOW_COLUMNS, 'enc_headroom', 'enc_detection_length', 'enc_active']
  const v = columns.map(() => 0)
  const records = [
    { ...reset(2, 110), columns },
    { ...tick(2, 111), v },
    { ...tick(2, 112, { trigger: 'clog', reason: 'no movement', source: 'encoder' }), v },
    { ...reset(3, 120), columns },
    { ...tick(3, 121), v },
    { ...tick(3, 122, { trigger: 'tangle', reason: 'stuck' }), v },
  ]
  const flow = new StreamFlow()
  for (const record of records) flow.accept(record)
  const summary = recordingSummary('print.jsonl', records, flow, false)
  assert.equal(value(summary, 'FlowGuard trips'), 'CLOG on gate 2 (encoder), TANGLE on gate 3 (buffer)')
})

test('a recording with nothing of the sync controller says so, and says nothing of trips', () => {
  const records = [{ event: 'session', timestamp: 100 }]
  const summary = recordingSummary('print.jsonl', records, new StreamFlow(), true)
  assert.equal(summary.kind, 'Telemetry recording, starting part-way through a session')
  assert.equal(value(summary, 'FlowGuard updates'), 'None')
  assert.equal(value(summary, 'FlowGuard trips'), undefined)
})

test("one gate's file is summed up by its gate, its updates and its trips", () => {
  const flow = new StreamFlow()
  for (const record of [reset(3, 100), tick(3, 101), tick(3, 161)]) flow.accept(record)
  const summary = gateSummary('mmu-sync-gate3.jsonl', flow.history(3))
  assert.equal(summary.kind, "One gate's synchronization graph")
  assert.equal(value(summary, 'Gate'), '3')
  assert.equal(value(summary, 'Tool'), 'T3')
  assert.equal(value(summary, 'Updates'), '2')
  assert.equal(value(summary, 'Printing time'), '1:00')
  assert.equal(value(summary, 'Times loaded'), '1')
  assert.equal(value(summary, 'FlowGuard trips'), 'None')
})
