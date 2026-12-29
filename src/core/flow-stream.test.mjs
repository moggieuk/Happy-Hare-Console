/*
 * Happy Hare Console
 * Tests of the FlowGuard records of the telemetry stream
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Check that the sync controller's records are kept a gate at a time, drawn as the graph's history, and
 *       never become steps of a replay
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { FLOW_COLUMNS, StreamFlow, isFlowRecord } from './flow-stream.ts'
import { TelemetryReplay, parseRecords } from './telemetry.ts'

// An update: the extruder moved 2 mm, with the numbers named
const values = (named) => FLOW_COLUMNS.map((name) => named[name] ?? (name === 'd_mm' ? 2 : name === 'active' ? 1 : 0))
const tick = (gate, timestamp, named = {}, marks = {}) => ({
  event: 'sync_feedback',
  unit: 'unit0',
  gate,
  timestamp,
  v: values(named),
  ...marks,
})
const reset = (gate, timestamp, more = {}) => ({
  event: 'sync_feedback_reset',
  unit: 'unit0',
  gate,
  tool: gate,
  timestamp,
  hard: true,
  columns: FLOW_COLUMNS,
  rd_start: 20,
  sensor_type: 'P',
  ...more,
})

test('the updates of the stream are kept a gate at a time, and the loaded gate is the one last heard of', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(1, 100),
    tick(1, 100.5, { rd_current: 20.1, sensor: 0.2, relief_headroom: 6 }),
    tick(1, 101, { rd_current: 20.2, sensor: 0.3, relief_headroom: 5 }),
    reset(3, 160),
    tick(3, 160.5, { rd_current: 21, relief_headroom: 8 }),
  ])
    flow.accept(record)
  assert.deepEqual(flow.gates(), [1, 3])
  assert.equal(flow.current, 3)
  assert.equal(flow.ticks, 3)
  const first = flow.history(1)
  assert.deepEqual(first.t, [0, 0.5])
  assert.deepEqual(first.traces.rd, [20.1, 20.2])
  assert.deepEqual(first.traces.headroom, [6, 5])
  assert.deepEqual(first.mm, [2, 4])
  assert.deepEqual(first.active, [true, true])
  assert.deepEqual(first.header, { gate: 1, rd_start: 20, sensor_type: 'P' })
  // The level is drawn only where there is no headroom
  assert.equal(first.traces.level, undefined)
  assert.deepEqual(flow.history().traces.rd, [21])
})

test('a gate used again has its runs joined, with the time between them left out and a reset where they meet', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(1, 100),
    tick(1, 100.5),
    tick(1, 101.5),
    reset(2, 200),
    tick(2, 200.5),
    reset(1, 300),
    tick(1, 300.5),
    tick(1, 301),
    // A soft reset keeps its time
    reset(1, 301, { hard: false }),
    tick(1, 303),
  ])
    flow.accept(record)
  const history = flow.history(1)
  assert.deepEqual(history.t, [0, 1, 1, 1.5, 3.5])
  assert.deepEqual(history.resets, [2, 4])
})

test('an autotune, a note and a trip are marked where they happen, and a trip said again is marked once', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(0, 10),
    tick(0, 10.5, {}, { autotune: { rd: 20.4, note: 'saved', save: true } }),
    tick(0, 11, {}, { rd_note: 'clamped' }),
    tick(0, 11.5, { active: 0 }, { trigger: 'clog', reason: 'triggering parameter: flowguard_max_relief' }),
    tick(0, 12, { active: 0 }, { trigger: 'clog', reason: 'triggering parameter: flowguard_max_relief' }),
  ])
    flow.accept(record)
  const history = flow.history(0)
  assert.deepEqual(history.autotune, [{ index: 0, rd: 20.4, note: 'saved' }])
  assert.deepEqual(history.notes, [{ index: 1, note: 'clamped' }])
  assert.deepEqual(history.trips, [
    { index: 2, kind: 'clog', reason: 'triggering parameter: flowguard_max_relief', gate: 0 },
  ])
  assert.deepEqual(history.active, [true, true, false, false])
})

test('what Happy Hare kept from before the stream was opened stands in place of what was known of the unit', () => {
  const flow = new StreamFlow()
  flow.accept(reset(1, 5))
  flow.accept(tick(1, 5.5))
  flow.accept({
    event: 'sync_feedback_history',
    unit: 'unit0',
    columns: FLOW_COLUMNS,
    rows: [
      [100, 1, ...values({ rd_current: 20 })],
      [100.5, 1, ...values({ rd_current: 20.5 })],
      [200, 2, ...values({ rd_current: 22 })],
    ],
    resets: [
      { row: 0, gate: 1, tool: 1, hard: true, rd_start: 20, sensor_type: 'P' },
      { row: 2, gate: 2, tool: 2, hard: true, rd_start: 22, sensor_type: 'P' },
      // Reset since, with no update yet
      { row: 3, gate: 4, tool: 4, hard: true, rd_start: 19, sensor_type: 'P' },
    ],
    marks: [{ row: 1, trigger: 'tangle', reason: 'why' }],
  })
  assert.deepEqual(flow.gates(), [1, 2])
  assert.equal(flow.current, 4)
  // Updates it kept are not counted as having come down the stream
  assert.equal(flow.ticks, 1)
  assert.deepEqual(flow.history(1).traces.rd, [20, 20.5])
  assert.deepEqual(flow.history(1).trips, [{ index: 1, kind: 'tangle', reason: 'why', gate: 1 }])
  flow.accept(tick(4, 300, { rd_current: 19.2 }))
  assert.deepEqual(flow.history().header, { gate: 4, rd_start: 19, sensor_type: 'P' })
  assert.deepEqual(flow.history().traces.rd, [19.2])
})

test('a number Happy Hare could not write is a gap, and a record of another kind is not taken', () => {
  const flow = new StreamFlow()
  flow.accept(tick(0, 1, { rd_current: 20 }))
  flow.accept({ ...tick(0, 2), v: values({}).map((value, index) => (index === 3 ? null : value)) })
  assert.deepEqual(flow.history(0).traces.rd, [20, null])
  const version = flow.version
  flow.accept({ event: 'movement_start', gate: 0, timestamp: 3 })
  assert.equal(flow.version, version)
  assert.equal(isFlowRecord({ event: 'flowguard' }), true)
  assert.equal(isFlowRecord({ event: 'toolchange' }), false)
})

test('the sync controller’s records of a recording are never steps, and are counted apart from the rest', () => {
  const header = JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url)))[0],
    replay = new TelemetryReplay()
  replay.feed(header)
  const steps = replay.events.length
  let sequence = header.sequence
  for (const record of [reset(2, 50), tick(2, 50.5, { rd_current: 20 }), tick(2, 51, { rd_current: 20.1 })])
    replay.feed({ ...record, sequence: ++sequence })
  assert.equal(replay.events.length, steps)
  assert.equal(replay.sequence, sequence)
  // What was kept before a baseline comes in the session record
  const later = new TelemetryReplay()
  later.feed({
    ...header,
    sync_feedback_history: [
      { unit: 'unit0', columns: FLOW_COLUMNS, rows: [[40, 5, ...values({ rd_current: 19 })]], resets: [], marks: [] },
    ],
  })
  assert.deepEqual(later.flow.history(5).traces.rd, [19])
  assert.deepEqual(replay.flow.history(2).traces.rd, [20, 20.1])
  // A long print's updates are more than a recording may hold of other records
  const many = [header, ...Array.from({ length: 25000 }, (_, index) => tick(2, index))]
  assert.equal(parseRecords(many.map((record) => JSON.stringify(record)).join('\n')).length, 25001)
  const others = [header, ...Array.from({ length: 25000 }, () => ({ event: 'state_delta' }))]
  assert.throws(() => parseRecords(others.map((record) => JSON.stringify(record)).join('\n')))
})
