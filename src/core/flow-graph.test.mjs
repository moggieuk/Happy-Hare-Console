/*
 * Happy Hare Console
 * Tests: flow-graph
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for flow-log.ts, flow-history.ts and flow-graph.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LiveFlow, flowSample, tracesOf } from './flow-history.ts'
import { flowLogText, isFlowLog, parseFlowLog } from './flow-log.ts'
import {
  flowOverview,
  clampRange,
  flowGraph,
  flowReadout,
  tripNear,
  niceStep,
  gateUnit,
  reasonParts,
  shownTraces,
  zoomRange,
} from './flow-graph.ts'

const header = { rd_start: 20, sensor_type: 'P', twolevel_active: false, buffer_range_mm: 8, buffer_max_range_mm: 12 }
// One update of the controller, as Happy Hare logs it
const update = (
  tick,
  { sensor = 0, rd = 20, headroom = 12, active = true, trigger = '', autotune = null, note = null } = {},
) =>
  JSON.stringify({
    output: {
      rd_prev: rd,
      rd_current: rd,
      rd_tuned: 20,
      sensor_ui: sensor / 2,
      flowguard: { active, level: 0, trigger, reason: trigger && 'Tension stuck', relief_headroom: headroom },
      autotune: { rd: autotune, note: 'why', save: false },
      rd_target: rd,
      rd_ref: 20,
      rd_note: note,
      x_est: 0,
      c_est: 1,
    },
    input: { tick, t_s: 100 + tick, dt_s: 1, d_mm: 5, sensor },
  })
const log = (updates) => [JSON.stringify({ header }), ...updates].join('\n') + '\n'
const options = (history, extra = {}) => ({
  width: 650,
  height: 300,
  from: 0,
  to: history.t.at(-1),
  hidden: new Set(),
  debug: false,
  signed: false,
  ...extra,
})

test('a log is told from a recording by its first line', () => {
  assert.equal(isFlowLog(log([update(0)])), true)
  assert.equal(isFlowLog('{"schema":"happy_hare.motion","records":[]}'), false)
  assert.equal(isFlowLog('not json'), false)
})

test('a log is read into its traces and marks', () => {
  const history = parseFlowLog(
    log([
      update(0, { active: false }),
      update(1, { autotune: 19.5 }),
      update(2, { note: 'Relief-biased snap at extreme', rd: 18 }),
      JSON.stringify({ header }),
      update(3, { headroom: 0, trigger: 'tangle', sensor: -1 }),
    ]),
  )
  assert.deepEqual(history.t, [0, 1, 2, 3])
  assert.deepEqual(history.mm, [5, 10, 15, 20])
  assert.deepEqual(history.traces.rd, [20, 20, 18, 20])
  assert.deepEqual(history.active, [false, true, true, true])
  assert.deepEqual(history.autotune, [{ index: 1, rd: 19.5, note: 'why' }])
  assert.deepEqual(history.notes, [{ index: 2, note: 'Relief-biased snap at extreme' }])
  assert.deepEqual(history.resets, [3])
  assert.deepEqual(history.trips, [{ index: 3, kind: 'tangle', reason: 'Tension stuck' }])
  assert.equal(history.header.sensor_type, 'P')
  // The level is left to the headroom it is worked out from
  assert.equal(tracesOf(history).includes('level'), false)
})

test('the simulator writes numbers JSON has no word for', () => {
  const line = update(0).replace('"x_est":0', '"x_est": Infinity').replace('"c_est":1', '"c_est": NaN')
  const history = parseFlowLog(log([line, update(1)]))
  assert.equal(history.t.length, 2)
  assert.deepEqual(history.traces.x_est, [null, 0])
})

test('a history written out is read back the same', () => {
  const history = parseFlowLog(
    log([update(0), update(1, { autotune: 19 }), update(2, { trigger: 'clog', headroom: 0 })]),
  )
  assert.deepEqual(parseFlowLog(flowLogText(history)), history)
})

test('the workings are drawn only when asked for', () => {
  const history = parseFlowLog(log([update(0), update(1)]))
  assert.deepEqual(shownTraces(history, false), ['rd', 'rd_tuned', 'sensor', 'sensor_ui', 'headroom'])
  assert.ok(shownTraces(history, true).includes('rd_ref'))
  const drawing = flowGraph(history, options(history, { hidden: new Set(['sensor']) }))
  assert.deepEqual(
    drawing.lines.map((line) => line.name),
    ['rd', 'rd_tuned', 'sensor_ui', 'headroom'],
  )
})

test('the marks of a log are drawn where they happened', () => {
  const history = parseFlowLog(
    log([
      update(0, { active: false }),
      update(1, { autotune: 19.5 }),
      update(2),
      JSON.stringify({ header }),
      update(3),
      update(4, { headroom: 0, trigger: 'tangle' }),
    ]),
  )
  const drawing = flowGraph(history, options(history))
  const { left, right } = drawing.plot
  // FlowGuard was not watching from the first update to the second, and was from there on
  const headroom = drawing.lines.filter((line) => line.name === 'headroom')
  assert.deepEqual(
    headroom.map((line) => [Boolean(line.inactive), line.path.match(/[ML]/g).length]),
    [
      [false, 4],
      [true, 2],
    ],
  )
  assert.ok(headroom[1].path.startsWith(`M${left} `))
  assert.equal(drawing.autotune.length, 1)
  assert.equal(drawing.autotune[0].x, left + (right - left) / 4)
  assert.deepEqual(drawing.resets, [left + ((right - left) * 3) / 4])
  assert.deepEqual(drawing.trips, [{ x: right, kind: 'tangle' }])
  assert.equal(drawing.leftKind, 'rd')
  // The headroom is gone where the sensor's scale reads 0
  assert.deepEqual(drawing.limits, [drawing.sensor.find((tick) => tick.label === '0').at])
})

test('the distance scale is marked at round distances, where the extruder reached them', () => {
  const history = parseFlowLog(log(Array.from({ length: 21 }, (_, tick) => update(tick))))
  const drawing = flowGraph(history, options(history))
  // 5mm an update from 5mm: 10 steps of 10mm between 5 and 105
  assert.deepEqual(
    drawing.distance.map((tick) => tick.label),
    ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100'],
  )
  const zoomed = flowGraph(history, options(history, { from: 4, to: 8 }))
  assert.deepEqual(
    zoomed.distance.map((tick) => tick.label),
    ['26', '28', '30', '32', '34', '36', '38', '40', '42', '44'],
  )
  assert.equal(zoomed.moves.length, 5)
})

test('a spike one update wide is still drawn when there are more updates than pixels', () => {
  const updates = Array.from({ length: 20000 }, (_, tick) => update(tick, { sensor: tick === 9999 ? 1 : 0 }))
  const history = parseFlowLog(log(updates))
  const drawing = flowGraph(history, options(history))
  const sensor = drawing.lines.find((line) => line.name === 'sensor').path
  const heights = [...sensor.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((match) => Number(match[1]))
  const one = drawing.sensor.find((tick) => tick.label === '1').at
  assert.ok(heights.includes(one))
  assert.ok(heights.length < 3 * (drawing.plot.right - drawing.plot.left))
})

test('zooming keeps the time under the pointer where it is, and stays inside the history', () => {
  const history = parseFlowLog(log(Array.from({ length: 101 }, (_, tick) => update(tick))))
  assert.deepEqual(zoomRange(history, { from: 0, to: 100 }, 0.5, 25), { from: 12.5, to: 62.5 })
  assert.deepEqual(zoomRange(history, { from: 0, to: 100 }, 2, 25), { from: 0, to: 100 })
  assert.deepEqual(clampRange(history, { from: 90, to: 130 }), { from: 60, to: 100 })
  assert.deepEqual(clampRange(history, { from: 50, to: 50.1 }), { from: 50, to: 52 })
})

test('the readout is of the update nearest a time', () => {
  const history = parseFlowLog(log([update(0), update(1, { sensor: 0.5 }), update(2)]))
  const readout = flowReadout(history, 1.4, false)
  assert.equal(readout.index, 1)
  assert.equal(readout.mm, 10)
  assert.deepEqual(
    readout.values.find((value) => value.name === 'sensor'),
    { name: 'sensor', value: 0.5 },
  )
})

test('where a trip and the update after it are at one moment, the readout is of the trip', () => {
  const history = parseFlowLog(log([update(0), update(1), update(2), update(3)]))
  history.t = [0, 1, 1, 2]
  history.otherTrips = [{ index: 1, kind: 'clog', reason: '' }]
  assert.equal(flowReadout(history, 1.2, false).index, 1)
  history.otherTrips = []
  assert.equal(flowReadout(history, 1.2, false).index, 2)
})

test('a trip is said only where the time pointed at is within reach of it, the other detector\u2019s too', () => {
  const history = parseFlowLog(log([update(0), update(1), update(2), update(3), update(4)]))
  history.t = [0, 10, 20, 30, 40]
  history.trips = [{ index: 1, kind: 'clog', reason: 'a' }]
  history.otherTrips = [{ index: 3, kind: 'tangle', reason: 'b' }]
  assert.equal(tripNear(history, 20, 4), null)
  assert.deepEqual(tripNear(history, 12, 4), { index: 1, kind: 'clog', reason: 'a', other: false })
  assert.deepEqual(tripNear(history, 27, 4), { index: 3, kind: 'tangle', reason: 'b', other: true })
  // The nearer of two within reach
  assert.equal(tripNear(history, 22, 15).kind, 'tangle')
  assert.equal(tripNear(parseFlowLog(log([update(0)])), 0, 100), null)
})

test('scale steps are 1, 2 or 5 times a power of ten', () => {
  assert.deepEqual([0.3, 1.2, 4, 7, 30].map(niceStep), [0.5, 2, 5, 10, 50])
})

const sample = (time, values = {}) => ({
  time,
  gate: 0,
  sensor: 0,
  sensor_ui: 0,
  level: 0,
  correction: 0,
  active: true,
  trigger: '',
  reason: '',
  extruder: 0,
  ...values,
})

test('status that says the same thing again is kept as its first and last reading', () => {
  const live = new LiveFlow()
  for (let time = 0; time < 10; time++) live.add(sample(time))
  live.add(sample(10, { level: 0.5, extruder: 4 }))
  const history = live.history()
  assert.deepEqual(history.t, [0, 9, 10])
  assert.deepEqual(history.traces.level, [0, 0, 0.5])
  assert.deepEqual(history.mm, [0, 0, 4])
  assert.equal(flowGraph(history, options(history)).leftKind, 'correction')
})

test('a trip and a change of gate are marked as status reports them', () => {
  const live = new LiveFlow()
  live.add(sample(0))
  // The gates a toolchange passes over, with FlowGuard not watching, are not a new run
  live.add(sample(1, { gate: -1, active: false }))
  live.add(sample(2, { gate: 3, active: false }))
  live.add(sample(3, { gate: 1 }))
  live.add(sample(4, { gate: 1, trigger: 'clog', reason: 'Compression stuck', level: 1 }))
  live.add(sample(5, { gate: 1, trigger: 'clog', reason: 'Compression stuck', level: 1 }))
  const history = live.history()
  assert.deepEqual(history.resets, [3])
  assert.deepEqual(history.trips, [{ index: 4, kind: 'clog', reason: 'Compression stuck', gate: 1 }])
  // The level trips at either end of its scale
  assert.equal(flowGraph(history, options(history)).limits.length, 2)
})

test('the readings of a printer are kept to a limit', () => {
  const live = new LiveFlow(100)
  for (let time = 0; time < 250; time++) live.add(sample(time, { level: time % 2 }))
  assert.ok(live.length <= 100)
  assert.equal(live.history().t.at(-1), live.length - 1)
})

test('a reading is taken from the status of a unit with a sync-feedback buffer', () => {
  const mmu = {
    gate: 2,
    sync_feedback_state: 'neutral',
    sync_feedback_bias_raw: 0.25,
    sync_feedback_bias_modelled: 0.2,
    sync_feedback_rd_correction: -1.5,
    flowguard: { active: true, level: 0.4, trigger: '', reason: '' },
  }
  assert.deepEqual(flowSample({ mmu, motion_report: { live_position: [1, 2, 3, 120.5] } }, 50), {
    time: 50,
    gate: 2,
    sensor: 0.25,
    sensor_ui: 0.2,
    level: 0.4,
    correction: -1.5,
    active: true,
    trigger: '',
    reason: '',
    extruder: 120.5,
  })
  // The toolhead's queued position stands in where the live one is not reported
  assert.equal(flowSample({ mmu, toolhead: { position: [0, 0, 0, 7] } }, 0).extruder, 7)
  assert.equal(flowSample({ mmu: { sync_feedback_state: null } }, 0), null)
  assert.equal(flowSample({}, 0), null)
})

test('distance marks too near each other to be read are left out', () => {
  // Nothing for 100s, then 500mm in one second
  const live = new LiveFlow()
  live.add(sample(0))
  live.add(sample(100, { level: 0.1 }))
  for (let step = 1; step <= 10; step++) live.add(sample(100 + step / 10, { extruder: step * 50 }))
  const history = live.history()
  const marks = flowGraph(history, options(history)).distance
  assert.ok(marks.length >= 1 && marks.length < 3)
})

test('what FlowGuard watches is drawn apart where it was not watching, all the way to the update that says it is', () => {
  const live = new LiveFlow()
  live.add(sample(0, { active: false }))
  live.add(sample(50, { active: false, level: 0.1 }))
  live.add(sample(100))
  const history = live.history()
  const { lines, plot } = flowGraph(history, options(history))
  const ends = (line) => [...line.path.matchAll(/[ML]([\d.]+) /g)].map((point) => Number(point[1]))
  const watching = lines.find((line) => line.name === 'level' && !line.inactive),
    idle = lines.find((line) => line.name === 'level' && line.inactive)
  assert.equal(watching, undefined)
  assert.deepEqual([Math.min(...ends(idle)), Math.max(...ends(idle))], [plot.left, plot.right])
  // And nothing else is drawn in two
  assert.equal(lines.filter((line) => line.inactive).length, 1)
})

test('what only the simulator knows is drawn, and given its scale, only with the debug traces', () => {
  const line = (tick) => update(tick).replace('"input"', `"truth":{"rd_true":30,"spring_mm":${tick - 1}},"input"`)
  const history = parseFlowLog(log([line(0), line(1), line(2)]))
  const clean = flowGraph(history, options(history)),
    debug = flowGraph(history, options(history, { debug: true }))
  assert.deepEqual(shownTraces(history, false), ['rd', 'rd_tuned', 'sensor', 'sensor_ui', 'headroom'])
  // The debug ones are listed after the usual ones
  assert.deepEqual(shownTraces(history, true), [
    ...['rd', 'rd_tuned', 'sensor', 'sensor_ui', 'headroom'],
    ...['rd_true', 'rd_ref', 'rd_target', 'x_est', 'c_est', 'spring'],
  ])
  assert.deepEqual(clean.spring, [])
  assert.ok(debug.spring.length > 0)
  // Its scale is marked every 2 mm
  assert.ok(
    debug.spring.every((tick) => Number(tick.label) % 2 === 0) && debug.spring.some((tick) => tick.label === '0'),
  )
  assert.ok(debug.plot.right < clean.plot.right)
  assert.ok(debug.lines.some((drawn) => drawn.name === 'rd_true'))
  // The rotation distance's scale reaches the simulator's true one only while that is drawn
  assert.notDeepEqual(clean.left, debug.left)
})

test('the parameter named in what tripped FlowGuard is set apart, to be a link to it', () => {
  assert.deepEqual(reasonParts('Tension stuck after 85.00 mm motion (triggering parameter: flowguard_max_relief)'), [
    { text: 'Tension stuck after 85.00 mm motion (triggering parameter: ' },
    { text: 'flowguard_max_relief', parameter: 'flowguard_max_relief' },
    { text: ')' },
  ])
  assert.deepEqual(reasonParts('Compression stuck'), [{ text: 'Compression stuck' }])
})

test("a trip is on the gate that was being watched, and that gate belongs to one of the machine's units", () => {
  const units = [{ gates: [0, 1, 2, 3] }, { gates: [4, 5] }]
  assert.equal(gateUnit(units, 5), 1)
  assert.equal(gateUnit(units, 9), -1)
  assert.equal(gateUnit(units, undefined), -1)
  assert.equal(gateUnit(null, 0), -1)
})

test('a trace is broken where FlowGuard tripped, and not joined to what the controller says once it starts afresh', () => {
  const pieces = (line) => line.path.split('M').length - 1
  const sensor = (history) => flowGraph(history, options(history)).lines.find((line) => line.name === 'sensor')
  // No trip: the sensor's trace is one line
  const clean = parseFlowLog(log([0, 1, 2, 3, 4].map((tick) => update(tick))))
  assert.equal(pieces(sensor(clean)), 1)
  // Tripped at the third update; the controller starts afresh and says two more
  const tripped = parseFlowLog(
    log([
      update(0),
      update(1),
      update(2, { headroom: 0, trigger: 'tangle', sensor: -1 }),
      JSON.stringify({ header }),
      update(3),
      update(4),
      update(5),
    ]),
  )
  assert.deepEqual(
    tripped.trips.map((trip) => trip.index),
    [2],
  )
  assert.deepEqual(tripped.resets, [3])
  // Up to the trip, and what follows it
  assert.equal(pieces(sensor(tripped)), 2)
  assert.equal(pieces(flowOverview(tripped, 400, 30).lines.find((line) => line.name === 'sensor')), 2)
  // In telemetry the controller starts afresh in an update at the trip's own moment, which is left on its own
  const stream = { ...tripped, t: tripped.t.map((time, index) => (index === 3 ? tripped.t[2] : time)) }
  assert.equal(pieces(sensor(stream)), 3)
})
