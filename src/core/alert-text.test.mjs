/*
 * Happy Hare Console
 * Tests: alert-text
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for alert-text.ts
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
import { warningBoxes } from './alert-text.ts'

test('the subscription note is information that gives way, the amber box is for ambiguous status, and both clear on mode and connection changes', () => {
  const store = createStore({
    viewMode: 'live',
    offline: false,
    socket: { readyState: 1 },
    setup: { connection_kind: 'simulator' },
  })
  let clock = 1000
  const boxes = (warnings, notice) => warningBoxes(store, warnings, notice, clock)
  let shown = boxes()
  assert.equal(shown.warning, '')
  assert.match(shown.info, /subscriptions may skip/)
  shown = boxes(['IN BOWDEN but the toolhead sensor is triggered'])
  assert.equal(shown.warning, 'Status is ambiguous: IN BOWDEN but the toolhead sensor is triggered')
  assert.notEqual(shown.info, '') // A second box moves it down; it is still there to read
  store.pauseShown = true
  assert.equal(boxes(['IN BOWDEN but the toolhead sensor is triggered']).info, '') // A third takes its place, and it stays out
  store.pauseShown = false
  assert.equal(boxes().info, '')
  store.viewMode = 'playback'
  assert.match(boxes().info, /^Telemetry events are animated once each move has completed/)
  assert.equal(boxes([], 'Selector: moved').info, 'Selector: moved') // A step's own notice comes first
  clock += 11000
  assert.deepEqual(boxes(), { info: '', warning: '', linger: false })
  assert.match(boxes(['sensor conflict']).warning, /sensor conflict/)
  assert.deepEqual(boxes([], 'Selector: moved'), { info: 'Selector: moved', warning: '', linger: false })
  assert.deepEqual(
    boxes(['sensor conflict'], 'Selector: moved'), // Each in its own box
    { info: 'Selector: moved', warning: 'Displayed tip adjusted to sensor readings: sensor conflict', linger: false },
  )
  store.viewMode = 'live'
  store.setup.connection_kind = 'live_machine'
  assert.match(boxes().info, /^Status subscriptions may skip/)
  clock += 9000
  assert.notEqual(boxes().info, '')
  clock += 2000
  assert.equal(boxes().info, '') // A reminder, not a fixture
  store.socket.readyState = 3
  boxes()
  store.socket.readyState = 1
  assert.notEqual(boxes().info, '')
  store.setup.connection_kind = 'simulator'
  store.socket.readyState = 3
  assert.deepEqual(boxes(), { info: '', warning: '', linger: false })
})
