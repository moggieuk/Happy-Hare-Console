/*
 * Happy Hare Console
 * Tests: view-model
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for view-model.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from './store.ts'
import { viewModel, sceneClock, toolheadSource } from './view-model.ts'
import { StatusReplay } from './status-replay.ts'

const state = (extra) => ({ gate: 1, filament_pos_name: 'IN BOWDEN', ...extra })
const steps = [
  { seq: 1, kind: 'state', state: state() },
  { seq: 2, kind: 'state', state: state({ gate: 2 }) },
]
test('a paused playback shows the step at the cursor, and following the stream shows the last one played', () => {
  const store = createStore({ viewMode: 'playback', events: steps, live: false, paused: true, cursor: 0 })
  const paused = viewModel(store, { now: 0 })
  assert.deepEqual(
    [paused.event.seq, paused.index, paused.timelineValue, paused.caughtUp, paused.atLatest],
    [1, 0, 0, false, false],
  )
  assert.match(paused.modeText, /^Telemetry playback · [^·]+$/)
  Object.assign(store, { live: true, paused: false, played: 2 })
  const following = viewModel(store, { now: 0 })
  assert.deepEqual(
    [following.event.seq, following.caughtUp, following.atLatest, following.state.gate],
    [2, true, true, 2],
  )
})
test('the Live view says what the printer is doing, or that it is disconnected, and writes nothing to the store', () => {
  const store = createStore({
    viewMode: 'live',
    displayed: state({ action: 'Loading' }),
    socket: { readyState: 1 },
    replay: new StatusReplay(100),
  })
  const fields = () => JSON.stringify({ ...store, replay: null }) // The replay keeps a cache of its own
  const before = fields()
  assert.equal(viewModel(store, { now: 0 }).modeText, 'Live view · Loading')
  assert.equal(fields(), before)
  store.socket = null
  assert.equal(viewModel(store, { now: 0 }).modeText, 'Live view · Disconnected')
})
test("the clock runs only where the printer's present state is shown, and the chart has nothing to draw without a toolhead", () => {
  const store = createStore({ viewMode: 'live', socket: { readyState: 1 }, liveReceived: 10 })
  store.liveState.eventtime = 100
  assert.deepEqual(sceneClock(store, null, 12), { now: 102, running: true })
  store.offline = true
  assert.deepEqual(sceneClock(store, { time: 7 }, 12), { now: 7, running: false })
  assert.equal(toolheadSource(store, {}, { path: [] }), null)
})

test('the event shown and what its step is of are apart from the mode line, which they follow smaller', () => {
  const labelled = [{ seq: 7, kind: 'state', state: state(), label: 'MMU_CHANGE_TOOL TOOL=1 ; T1' }]
  const store = createStore({ viewMode: 'playback', events: labelled, live: false, paused: true, cursor: 0 })
  const view = viewModel(store, { now: 0 })
  assert.match(view.modeText, /^Telemetry playback · [^·]+$/)
  assert.equal(view.modeDetail, 'event 7 · MMU_CHANGE_TOOL TOOL=1 ; T1')
  // A step that says nothing of itself is only numbered
  const plain = createStore({ viewMode: 'playback', events: steps, live: false, paused: true, cursor: 0 })
  assert.equal(viewModel(plain, { now: 0 }).modeDetail, 'event 1')
})
