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
import { FLOW_COLUMNS, StreamFlow, isFlowFile, isFlowRecord, parseFlowFile } from './flow-stream.ts'
import { TelemetryReplay, parseRecords } from './telemetry.ts'
import { cursorIndex, duration, flowGraph } from './flow-graph.ts'
import { LiveFlow } from './flow-history.ts'
import { dialStatus, encoderDialStatus } from './flow-meters.ts'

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
  assert.deepEqual(first.header, { gate: 1, rd_start: 20, sensor_type: 'P', unit: 'unit0', tool: 1 })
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
  // Its runs, and each update's own time on the printer's clock
  assert.deepEqual(history.runs, [
    { index: 0, tool: 1 },
    { index: 2, tool: 1 },
  ])
  assert.deepEqual(history.stamps, [100.5, 101.5, 300.5, 301, 303])
  // The gate a time belongs to is the one updated next, which a toolchange then is loading; after the last, the last
  assert.equal(flow.gateFrom(50), 1)
  assert.equal(flow.gateFrom(150), 2)
  assert.equal(flow.gateFrom(250), 1)
  assert.equal(flow.gateFrom(400), 1)
})

test('one gate’s updates are written as a file of their own, which reads back as the same history', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(1, 100, { flowguard_max_relief: 8 }),
    tick(
      1,
      100.5,
      { rd_current: 20.1, level: 0.2, max_clog: 0.4, flow_rate: 97 },
      { autotune: { rd: 20.3, note: 'n' } },
    ),
    reset(2, 200),
    tick(2, 200.5),
    reset(1, 300),
    tick(1, 300.5, { rd_current: 20.2 }, { trigger: 'clog', reason: 'why' }),
  ])
    flow.accept(record)
  const text = flow.fileText(1),
    lines = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  assert.equal(isFlowFile(text), true)
  assert.equal(isFlowFile(JSON.stringify(tick(1, 1))), false)
  assert.deepEqual(lines[0], {
    event: 'sync_feedback_file',
    schema: 'happy_hare.motion',
    version: 1,
    unit: 'unit0',
    gate: 1,
  })
  assert.deepEqual(
    lines.map((line) => line.event),
    ['sync_feedback_file', 'sync_feedback_reset', 'sync_feedback', 'sync_feedback_reset', 'sync_feedback'],
  )
  assert.equal(lines[1].flowguard_max_relief, 8)
  const read = parseFlowFile(text)
  assert.deepEqual(read.gates(), [1])
  assert.deepEqual(read.history(1), flow.history(1))
  // The dial's values go with it
  assert.deepEqual(read.history(1).dial.max_clog, [0.4, 0])
  assert.deepEqual(read.history(1).dial.flow_rate, [97, 0])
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
  assert.deepEqual(flow.history().header, { gate: 4, rd_start: 19, sensor_type: 'P', unit: 'unit0', tool: 4 })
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

const graphed = (history, more = {}) =>
  flowGraph(history, {
    from: 0,
    to: duration(history),
    width: 600,
    height: 300,
    hidden: new Set(),
    debug: false,
    signed: false,
    ...more,
  })
test('a run with no tool selected is named by its number alone', () => {
  const flow = new StreamFlow()
  const records = [
    reset(1, 100, { tool: -1 }),
    tick(1, 100.5),
    tick(1, 110),
    reset(1, 300, { tool: 5 }),
    tick(1, 300.5),
  ]
  for (const record of [...records, tick(1, 310)]) flow.accept(record)
  assert.deepEqual(
    flow.history(1).runs.map((run) => run.tool),
    [undefined, 5],
  )
  flow.accept(reset(1, 400, { tool: -1 }))
  assert.equal(flow.history(1).header.tool, undefined)
})
test('each run of a gate is named where it begins, for the line there to say when it is pointed at', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(1, 100),
    tick(1, 100.5),
    tick(1, 110),
    reset(1, 300, { tool: 5 }),
    tick(1, 300.5),
    tick(1, 310),
  ])
    flow.accept(record)
  const drawing = graphed(flow.history(1))
  assert.deepEqual(
    drawing.runs.map((run) => run.label),
    ['Use 1 · T1', 'Use 2 · T5'],
  )
  assert.equal(drawing.runs[1].x, drawing.resets[0])
})
test('where a recording is being played is marked at the start of the run its toolchange leads into', () => {
  const flow = new StreamFlow()
  for (const record of [reset(1, 100), tick(1, 100.5), tick(1, 110), reset(1, 300), tick(1, 300.5), tick(1, 310)])
    flow.accept(record)
  const history = flow.history(1)
  // A step of the toolchange before the second run
  assert.equal(cursorIndex(history, 250), 2)
  assert.equal(graphed(history, { cursor: 250 }).cursor, graphed(history).resets[0])
  // After the last update it is at the last, and with no place being played there is none
  assert.equal(cursorIndex(history, 999), 3)
  assert.equal(graphed(history).cursor, null)
  assert.equal(cursorIndex(new LiveFlow().history(), 250), null)
})

test('the dial of a recording is drawn of one update: its level, its furthest, its flow rate and what tripped it', () => {
  const flow = new StreamFlow()
  for (const record of [
    reset(0, 10),
    tick(0, 10.5, { level: 0.25, max_clog: 0.5, max_tangle: 0.1, flow_rate: 96, rd_correction: 1.5 }),
    tick(0, 11, { level: 1, max_clog: 1, active: 0 }, { trigger: 'clog', reason: 'why' }),
    tick(0, 11.5, { level: 1, max_clog: 1, active: 0 }, { trigger: 'clog', reason: 'why' }),
  ])
    flow.accept(record)
  const history = flow.history(0)
  assert.deepEqual(dialStatus(history, 0), {
    sync_feedback_state: 'active',
    sync_feedback_flow_rate: 96,
    sync_feedback_rd_correction: 1.5,
    flowguard: {
      enabled: true,
      active: true,
      trigger: '',
      reason: '',
      source: '',
      level: 0.25,
      max_clog: 0.5,
      max_tangle: 0.1,
    },
  })
  // A trip stands for as long as the updates say it
  assert.equal(dialStatus(history, 2).flowguard.trigger, 'clog')
  assert.equal(dialStatus(history, 2).flowguard.reason, 'why')
  assert.equal(dialStatus(history, 2).flowguard.source, 'buffer')
  assert.equal(dialStatus(history, 9), null)
  assert.equal(dialStatus(history, null), null)
  // What is drawn of status has no dial of its own
  assert.equal(dialStatus(new LiveFlow().history(), 0), null)
})

// A unit with an encoder says its clog detection in more columns of the same updates
const ENCODER = ['enc_headroom', 'enc_min_headroom', 'enc_detection_length', 'enc_flow_rate', 'enc_active']
const encoderReset = (gate, timestamp, columns, more = {}) => ({
  event: 'sync_feedback_reset',
  unit: 'unit0',
  gate,
  tool: gate,
  timestamp,
  hard: true,
  columns,
  encoder: { name: 'encoder', desired_headroom: 6, detection_mode: 2 },
  ...more,
})
const encoderTick = (gate, timestamp, columns, named, marks = {}) => ({
  event: 'sync_feedback',
  unit: 'unit0',
  gate,
  timestamp,
  v: columns.map((name) => named[name] ?? (name === 'd_mm' || name === 'active' || name === 'enc_active' ? 1 : 0)),
  ...marks,
})

test('a gate with an encoder alone is drawn as its clog detection: headroom, least, length and flow in percent', () => {
  const flow = new StreamFlow(),
    columns = ['d_mm', ...ENCODER]
  flow.accept(encoderReset(0, 10, columns))
  flow.accept(
    encoderTick(0, 10.5, columns, {
      enc_headroom: 9,
      enc_min_headroom: 8,
      enc_detection_length: 10,
      enc_flow_rate: 0.9,
    }),
  )
  flow.accept(
    encoderTick(0, 11, columns, { enc_headroom: 4, enc_min_headroom: 4, enc_detection_length: 10, enc_active: 0 }),
  )
  flow.accept(
    encoderTick(0, 11.5, columns, { enc_headroom: 4, enc_min_headroom: 4, enc_detection_length: 10, enc_active: 0 }),
  )
  assert.deepEqual(flow.views(0), ['encoder'])
  const history = flow.history(0)
  assert.equal(history.view, 'encoder')
  assert.deepEqual(history.traces.enc_headroom, [9, 4, 4])
  assert.deepEqual(history.traces.enc_flow, [90, 0, 0])
  assert.deepEqual(history.active, [true, false, false], 'whether the encoder was armed')
  assert.equal(history.traces.sensor, undefined)
  assert.equal(history.header.encoder.desired_headroom, 6)
  assert.equal(history.mm.at(-1), 3, 'the distance is still the extruder\u2019s')
  // Its graph is in mm on the left and percent on the right, with the headroom it should keep as a band
  const drawing = flowGraph(history, { width: 600, height: 300, from: 0, to: 1, hidden: new Set(), debug: false })
  assert.equal(drawing.leftKind, 'encoder')
  assert.equal(drawing.right, 'percent')
  assert.ok(drawing.band && drawing.band.top < drawing.band.bottom)
  assert.deepEqual(
    drawing.lines.map((line) => [line.name, Boolean(line.inactive)]),
    [
      ['enc_headroom', false],
      ['enc_headroom', true],
      ['enc_least', false],
      ['enc_length', false],
      ['enc_flow', false],
    ],
  )
  // Nothing of FlowGuard's own dial, but what its status says of the encoder's trip
  assert.deepEqual(dialStatus(history, 0), {
    flowguard: { enabled: true, active: history.watching.encoder[0] === true, trigger: '', reason: '', source: '' },
  })
})

test('a gate with a buffer and an encoder has both graphs in the same updates, drawn one at a time', () => {
  const flow = new StreamFlow(),
    columns = [...FLOW_COLUMNS, ...ENCODER]
  flow.accept(encoderReset(2, 10, columns, { rd_start: 20, sensor_type: 'P' }))
  flow.accept(encoderTick(2, 10.5, columns, { rd_current: 20.1, sensor: 0.2, relief_headroom: 6, enc_headroom: 9 }))
  flow.accept(
    encoderTick(
      2,
      11,
      columns,
      { rd_current: 20.2, sensor: 0.3, relief_headroom: 5, enc_headroom: 0 },
      {
        trigger: 'clog',
        reason: 'encoder saw no movement',
        source: 'encoder',
      },
    ),
  )
  flow.accept(encoderTick(2, 11.5, columns, { relief_headroom: 0 }, { trigger: 'tangle', reason: 'buffer' }))
  assert.deepEqual(flow.views(2), ['buffer', 'encoder'])
  const buffer = flow.history(2),
    encoder = flow.history(2, 'encoder')
  assert.equal(buffer.view, 'buffer')
  assert.deepEqual(buffer.traces.headroom, [6, 5, 0])
  assert.equal(buffer.traces.enc_headroom, undefined)
  assert.deepEqual(
    buffer.trips.map((trip) => [trip.index, trip.kind]),
    [[2, 'tangle']],
    'a trip is drawn with the detector that made it',
  )
  assert.deepEqual(encoder.traces.enc_headroom, [9, 0, 0])
  assert.equal(encoder.traces.headroom, undefined)
  assert.deepEqual(
    encoder.trips.map((trip) => [trip.index, trip.kind, trip.source]),
    [[1, 'clog', 'encoder']],
  )
  // A trip is marked on the other detector's graph too, and each dial says its own detector's, whichever is shown
  assert.deepEqual(
    buffer.otherTrips.map((trip) => [trip.index, trip.kind]),
    [[1, 'clog']],
  )
  assert.deepEqual(
    encoder.otherTrips.map((trip) => [trip.index, trip.kind]),
    [[2, 'tangle']],
  )
  for (const history of [buffer, encoder]) {
    // As status says it: one trip, and the detector it was
    assert.deepEqual(
      [1, 2].map((index) => {
        const { trigger, source, reason } = dialStatus(history, index).flowguard
        return [trigger, source, reason]
      }),
      [
        ['clog', 'encoder', 'encoder saw no movement'],
        ['tangle', 'buffer', 'buffer'],
      ],
    )
  }
  // Each dial is drawn of the same update, whichever graph is shown
  assert.equal(dialStatus(encoder, 0).flowguard.active, true)
  const dial = encoderDialStatus(buffer, 0)
  assert.equal(dial.name, 'mmu_encoder encoder')
  assert.deepEqual([dial.status.headroom, dial.status.desired_headroom, dial.status.enabled], [9, 6, true])
  // Saved and read back, the gate still has both
  const read = parseFlowFile(flow.fileText(2))
  assert.deepEqual(read.views(2), ['buffer', 'encoder'])
  assert.deepEqual(read.history(2, 'encoder').trips.length, 1)
  assert.equal(read.history(2, 'encoder').header.encoder.name, 'encoder')
})

test('an autotune point is the buffer\u2019s graph\u2019s alone', () => {
  const flow = new StreamFlow(),
    columns = [...FLOW_COLUMNS, ...ENCODER]
  flow.accept(encoderReset(2, 10, columns, { rd_start: 20, sensor_type: 'P' }))
  flow.accept(encoderTick(2, 10.5, columns, { rd_current: 20.1 }, { autotune: { rd: 20.4, note: 'tuned' } }))
  assert.deepEqual(
    flow.history(2).autotune.map((point) => point.rd),
    [20.4],
  )
  assert.deepEqual(flow.history(2, 'encoder').autotune, [])
})

test('updates with no encoder columns have the buffer\u2019s graph alone', () => {
  const flow = new StreamFlow()
  flow.accept(reset(1, 100))
  flow.accept(tick(1, 100.5, { sensor: 0.2 }))
  assert.deepEqual(flow.views(1), ['buffer'])
  assert.equal(flow.history(1, 'encoder').view, 'buffer', 'a graph the gate lacks is not drawn')
  assert.equal(encoderDialStatus(flow.history(1), 0), null)
})
