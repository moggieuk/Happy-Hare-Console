/*
 * Happy Hare Console
 * Tests: flow-meters
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for flow-meters.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CIRCUMFERENCE, flowMeters, meteredState } from './flow-meters.ts'
import { LiveState } from './live-state.ts'
import { liveObjects } from './live-fixture.mjs'

const encoder = (status = {}) => ({
  encoder_pos: 0,
  detection_length: 10,
  min_headroom: 8,
  headroom: 10,
  desired_headroom: 5,
  detection_mode: 2,
  enabled: true,
  flow_rate: 97,
  ...status,
})
const state = ({ encoderStatus, buffer = 'buffer0', proportional = false, flow } = {}) => ({
  unit: 'unit0',
  unit_layouts: [{ name: 'unit0', gates: [0, 1], selector_type: null, buffer }],
  devices: buffer ? { 'unit0:buffer': { proportional } } : {},
  object_status: encoderStatus ? { 'mmu_encoder unit0': encoderStatus } : {},
  flow,
})
const flow = (flowguard = {}, rest = {}) => ({
  print_state: 'printing',
  sync_mode: 3,
  sync_feedback_state: 'neutral',
  sync_feedback_flow_rate: 96.4,
  flowguard: { enabled: true, active: true, trigger: '', level: 0, max_clog: 0, max_tangle: 0, ...flowguard },
  tangle_prevention: { enabled: true, active: false, boosted: false },
  ...rest,
})
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`)

test('a unit has the meter of what it is fitted with: an encoder, a sync-feedback buffer, both or neither', () => {
  assert.deepEqual(flowMeters(null), { encoder: null, flowguard: null })
  assert.deepEqual(flowMeters(state({ buffer: null })), { encoder: null, flowguard: null })
  const both = flowMeters(state({ encoderStatus: encoder(), flow: flow() }))
  assert.ok(both.encoder && both.flowguard)
  // Happy Hare reports no sync-feedback state for a unit that has no buffer
  const encoderOnly = { flowguard: { enabled: 1, active: false, encoder_mode: 1 }, sync_feedback_state: null }
  const only = flowMeters(state({ encoderStatus: encoder(), buffer: null, flow: encoderOnly }))
  assert.ok(only.encoder)
  assert.equal(only.flowguard, null)
  assert.equal(only.encoder.mode, 'Static')
  assert.equal(flowMeters(state({ flow: flow({}, { sync_feedback_state: 'unavailable' }) })).flowguard, null)
})

test("the encoder's dial fills as the headroom is used, and marks the least there has been", () => {
  const full = flowMeters(state({ encoderStatus: encoder() })).encoder
  assert.equal(full.heading, 'FLOWRATE')
  assert.equal(full.value, '97%')
  assert.equal(full.mode, 'Auto')
  assert.equal(full.dimmed, false)
  near(full.dash, CIRCUMFERENCE) // Nothing used: no arc
  assert.equal(full.least.warning, false)
  const used = flowMeters(state({ encoderStatus: encoder({ headroom: 0, min_headroom: 2 }) })).encoder
  near(used.dash, CIRCUMFERENCE / 6) // All of it: the whole 300 degrees
  assert.equal(used.least.warning, true)
  // The band the headroom should stay out of is the last half of the dial, ending where the dial does
  near(used.headroom.dash, CIRCUMFERENCE * (1 - 150 / 360))
  assert.equal(used.headroom.rotate, 270)
})

test('an encoder with detection off, or not watching outside a pause, is dimmed and says so', () => {
  const off = flowMeters(state({ encoderStatus: encoder({ detection_mode: 0 }) })).encoder
  assert.equal(off.dimmed, true)
  assert.equal(off.mode, '')
  const idle = encoder({ enabled: false })
  const waiting = flowMeters(state({ encoderStatus: idle })).encoder
  assert.deepEqual([waiting.dimmed, waiting.heading, waiting.value], [true, 'FLOWGUARD', 'OFF'])
  const paused = flowMeters(state({ encoderStatus: idle, flow: flow({}, { print_state: 'pause_locked' }) })).encoder
  assert.equal(paused.dimmed, false)
  // FlowGuard's own setting for the encoder is the one in force
  const overridden = state({ encoderStatus: encoder(), flow: flow({ encoder_mode: 0 }) })
  assert.equal(flowMeters(overridden).encoder.dimmed, true)
})

test("a trip is said on the dial of the detector FlowGuard's status says made it, and on the buffer's where it does not say", () => {
  const dials = (flowguard) => {
    const meters = flowMeters(state({ encoderStatus: encoder({ enabled: false }), flow: flow(flowguard) }))
    return [meters.encoder.value, meters.encoder.triggered, meters.flowguard.value, meters.flowguard.triggered]
  }
  assert.deepEqual(dials({ trigger: 'clog', source: 'encoder' }), ['CLOG', true, 'ACTIVE', false])
  assert.deepEqual(dials({ trigger: 'clog', source: 'buffer' }), ['OFF', false, 'CLOG', true])
  // A Happy Hare that does not say which
  assert.deepEqual(dials({ trigger: 'tangle' }), ['OFF', false, 'TANGLE', true])
  const tripped = flowMeters(
    state({ encoderStatus: encoder({ enabled: false }), flow: flow({ trigger: 'clog', source: 'encoder' }) }),
  ).encoder
  assert.equal(tripped.dimmed, false)
  const watching = flowMeters(state({ encoderStatus: encoder(), flow: flow() })).encoder
  assert.deepEqual([watching.value, watching.triggered], ['97%', false])
})

test("FlowGuard's dial follows its level each way from the top, and what tripped it is said as a warning", () => {
  const level = (value) => flowMeters(state({ flow: flow({ level: value }) })).flowguard.dash
  near(level(0), CIRCUMFERENCE)
  near(level(1), CIRCUMFERENCE * (1 - 150 / 360))
  near(level(-1), CIRCUMFERENCE * (1 + 150 / 360))
  near(level(5), level(1))
  const active = flowMeters(state({ flow: flow({ max_clog: 0.5, max_tangle: 0.9 }) })).flowguard
  assert.deepEqual([active.heading, active.value, active.triggered], ['FLOWGUARD', 'ACTIVE', false])
  assert.deepEqual([active.clog.warning, active.tangle.warning], [false, true])
  assert.ok(active.clog.x > 70 && active.tangle.x < 70)
  assert.equal(active.tooltip, 'Drive: gear synced to extruder')
  const tripped = flowMeters(state({ flow: flow({ active: false, trigger: 'clog' }) })).flowguard
  assert.deepEqual([tripped.value, tripped.triggered, tripped.dimmed], ['CLOG', true, false])
  const idle = flowMeters(state({ flow: flow({ active: false }) })).flowguard
  assert.deepEqual([idle.value, idle.dimmed], ['OFF', true])
  assert.equal(flowMeters(state({ flow: flow({ enabled: false }) })).flowguard.dimmed, true)
})

test('a proportional sensor gives FlowGuard a flow rate, and tangle prevention is shown while it acts', () => {
  const rates = { sync_feedback_rd_correction: 1.26, sync_feedback_flow_rate_calibrated: 98 }
  const sensed = flowMeters(state({ proportional: true, flow: flow({}, rates) })).flowguard
  assert.deepEqual([sensed.heading, sensed.value], ['FLOWRATE', '96%'])
  assert.equal(
    sensed.tooltip,
    'Drive: gear synced to extruder\nRotation distance correction: 1.3%\nCalibrated flow rate: 98%',
  )
  assert.equal(sensed.prevention, null)
  const boosted = flow({}, { tangle_prevention: { enabled: true, active: true, boosted: true } })
  assert.deepEqual(flowMeters(state({ flow: boosted })).flowguard.prevention, { text: 'BOOST', boosted: true })
})

test('a live status carries what FlowGuard reports into the scene state', () => {
  const live = new LiveState()
  const objects = liveObjects()
  objects.mmu = { ...objects.mmu, ...flow({ level: 0.4 }) }
  const scene = live.accept(objects, 1)
  assert.equal(scene.flow.flowguard.level, 0.4)
  assert.equal(scene.flow.sync_feedback_state, 'neutral')
})

test('a gate change in another unit does not take the meter away on its way there', () => {
  const ercf = state({ encoderStatus: encoder(), buffer: null }),
    boxturtle = state()
  // The step is drawn from the gate it left, in a unit with no encoder
  const view = { state: boxturtle, event: { state: ercf } }
  const recording = { viewMode: 'playback', offline: true, live: false, paused: false, liveLatest: null }
  assert.ok(flowMeters(meteredState(recording, view)).encoder)
  assert.ok(
    flowMeters(meteredState(recording, { state: boxturtle, event: { state: boxturtle, settled_state: ercf } })).encoder,
  )
  // Following a printer, the meters are its own status, whatever step is being played
  const printer = state({
    encoderStatus: encoder(),
    buffer: null,
    flow: flow({ encoder_mode: 1 }, { sync_feedback_state: null }),
  })
  const following = { ...recording, offline: false, live: true, liveLatest: printer }
  assert.equal(
    flowMeters(meteredState(following, { state: boxturtle, event: { state: boxturtle } })).encoder.mode,
    'Static',
  )
  assert.equal(meteredState({ ...following, paused: true }, view), ercf)
  // The Live view's state is the status it shows
  assert.equal(meteredState({ ...following, viewMode: 'live' }, view), boxturtle)
})
