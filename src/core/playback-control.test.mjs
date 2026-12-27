/*
 * Happy Hare Console
 * Tests: playback-control
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for playback-control.ts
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
import { createPlayback } from './playback-control.ts'

const step = (seq) => ({ seq, state: { tip: seq } })
function playing(fields) {
  const calls = []
  const store = createStore({ viewMode: 'playback', events: [step(1), step(2), step(3)], ...fields })
  const playback = createPlayback(store, {
    now: () => 0,
    page: {
      draw: () => calls.push('draw'),
      follow: () => calls.push('follow'),
      followStatus: () => calls.push('status'),
      resetSpoolArrows: () => {},
    },
  })
  return { store, playback, calls }
}

test('stepping back pauses on that step; stepping to the end of a stream follows it again', () => {
  const { store, playback } = playing({ live: true, paused: false, played: 3 })
  playback.press('previous')
  assert.deepEqual([store.cursor, store.live, store.paused], [1, false, true])
  playback.press('next')
  assert.deepEqual([store.live, store.paused, store.played], [true, false, 3])
  assert.deepEqual(store.displayed, { tip: 3 })
})
test('the end of a loaded recording is a step like any other: nothing follows it', () => {
  const { store, playback } = playing({ offline: true, live: false, paused: true, cursor: 1 })
  playback.press('next')
  assert.deepEqual([store.cursor, store.live, store.paused], [2, false, true])
})
test('playing one step starts from the step shown and stops after it', () => {
  const { store, playback } = playing({ cursor: 0, live: false, paused: true })
  playback.press('play-step')
  assert.deepEqual([store.live, store.paused, store.pauseAfterStep, store.played], [true, false, true, 1])
})
test('a page seen again shows the stream as it is now, without playing what arrived while it was hidden', () => {
  const { store, playback } = playing({ live: true, paused: false, played: 1, playing: { event: step(2), start: 0 } })
  playback.catchUp()
  assert.deepEqual([store.played, store.playing, store.displayed], [3, null, { tip: 3 }])
})
test('a page seen again stays on a step chosen, a pause and a loaded recording', () => {
  for (const fields of [
    { live: false, paused: true, cursor: 0 },
    { live: true, paused: true, played: 1 },
    { live: true, paused: false, played: 1, replayingHistory: true },
    { live: true, paused: false, played: 1, offline: true },
  ]) {
    const { store, playback, calls } = playing(fields)
    playback.catchUp()
    assert.deepEqual([store.played, calls], [fields.played ?? store.played, []])
  }
})
test('in the Live view the same controls work on the recorded status updates', () => {
  const sought = []
  const { playback, calls } = playing({
    viewMode: 'live',
    replay: { index: 4, following: false, seek: (index) => sought.push(index) },
  })
  playback.press('previous')
  assert.deepEqual(sought, [3])
  assert.deepEqual(calls, ['draw'])
})
