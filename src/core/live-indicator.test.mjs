/*
 * Happy Hare Console
 * Tests: live-indicator
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for live-indicator.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../core/store.ts'
import { operating, pausedView, showingLive } from './live-indicator.ts'

test('the Live lamp is lit only while the printer as it is now is shown', () => {
  const socket = { readyState: 1 },
    stream = { active: true, ready: true },
    events = [{ seq: 1 }, { seq: 2 }]
  const live = createStore({ socket, viewMode: 'live', liveTarget: {}, replay: { following: true } })
  assert.equal(showingLive(live, stream), true)
  live.replay.following = false
  assert.equal(showingLive(live, stream), false) // A step of the capture is shown
  const telemetry = createStore({ socket, viewMode: 'playback', live: true, paused: false, events, played: 2 })
  assert.equal(showingLive(telemetry, stream), true)
  assert.equal(showingLive(telemetry, { active: true, ready: false }), false) // History is still arriving
  telemetry.played = 1
  assert.equal(showingLive(telemetry, stream), false)
  telemetry.played = 2
  telemetry.offline = true
  assert.equal(showingLive(telemetry, stream), false) // A loaded recording
})

test('a view paused on a connected printer can still send commands, a playing one and a loaded recording cannot', () => {
  const socket = { readyState: 1 },
    stream = { active: true, ready: true }
  const telemetry = createStore({ socket, viewMode: 'playback', live: false, paused: true, playing: null })
  assert.equal(pausedView(telemetry, stream), true)
  telemetry.paused = false
  assert.equal(pausedView(telemetry, stream), false)
  telemetry.paused = telemetry.offline = true
  assert.equal(pausedView(telemetry, stream), false)
  const live = createStore({ socket, viewMode: 'live', liveTarget: {}, replay: { following: false, stepping: false } })
  assert.equal(pausedView(live, stream), true)
  live.replay.stepping = true
  assert.equal(pausedView(live, stream), false)
})

test('the printer is operating from the start of an MMU action until it is idle again', () => {
  assert.equal(operating({ action: 'Loading' }), true)
  assert.equal(operating({ action: 'Idle' }), false)
  assert.equal(operating({}), false)
  assert.equal(operating(null), false)
})
