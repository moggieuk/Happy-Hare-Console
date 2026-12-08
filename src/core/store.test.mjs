/*
 * Happy Hare Console
 * Tests: store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for store.js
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

test('a loaded recording is not connected though its socket is open, and playback is at latest only with nothing left to play', () => {
  const store = createStore({ socket: { readyState: 1 } })
  assert.equal(store.connected, true)
  store.offline = true
  assert.deepEqual([store.socketOpen, store.connected], [true, false])
  Object.assign(store, { viewMode: 'playback', events: [{ seq: 3 }], played: 2 })
  assert.equal(store.atLatest, false)
  store.played = 3
  assert.equal(store.atLatest, true)
  store.playing = {}
  assert.equal(store.atLatest, false)
})
test('the resets clear what they name and nothing else', () => {
  const store = createStore({
    unitObjects: { mmu: {} },
    liveLatest: {},
    playing: {},
    sensorPulse: {},
    events: [1],
    displayed: {},
  })
  const status = store.liveState
  store.resetStatus()
  store.stopMotion()
  store.clearTelemetry()
  assert.notEqual(store.liveState, status)
  assert.deepEqual(
    [store.unitObjects, store.liveLatest, store.playing, store.sensorPulse, store.events],
    [{}, null, null, null, []],
  )
  assert.deepEqual(store.displayed, {})
})
