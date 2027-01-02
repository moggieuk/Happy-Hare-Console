/*
 * Happy Hare Console
 * Tests: frame
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for frame.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import { createStore } from './store.ts'
import assert from 'node:assert/strict'
import { espoolerActive } from '../scene/spool.ts'
import { animationRate, createFrameLoop } from './frame.ts'

// Exercise the actual frame loop without SVG/layout cost or a browser clock.
function harness() {
  const state = {
    gate: 0,
    tips: [10],
    tails: [null],
    motors: { gear: 10 },
    devices: {},
    buffers: {},
    sensors: {},
    espoolers: { 0: { direction: 'assist', output_power: 1 } },
  }
  const event = { seq: 1, kind: 'movement', source: 'mmu_gcode', duration: 1, state, before: state }
  const c = {
    now: 100,
    advances: [],
    renders: 0,
    scheduled: 0,
    spoolUpdates: 0,
    messages: [],
    store: createStore({
      viewMode: 'playback',
      setup: { connection_kind: 'simulator' },
      session: 'test',
      playing: { event, start: 0 },
      displayed: state,
      live: true,
      paused: false,
      events: [event],
      played: 0,
      pauseAfterStep: false,
      offline: false,
      sensorPulse: { start: 0 },
      nextStepAt: 0,
      sceneDirty: false,
    }),
  }
  c.draw = () => {
    c.store.sceneDirty = true
  }
  c.render = () => c.renders++
  c.seek = () => {}
  // The scene owns spool rotation; here it only reports whether a spool is turning
  const scene = {
    advanceSpools: (now, spools) => {
      c.advances.push(spools)
      return spools.running && Object.values(spools.espoolers || {}).some(espoolerActive)
    },
    updateSpoolMotion: () => c.spoolUpdates++,
    returnRackWhenIdle: () => {},
  }
  c.animate = createFrameLoop(c.store, {
    now: () => c.now,
    scene,
    settings: { get: (key) => c.settings?.[key] ?? 1 },
    indicate: () => {},
    followStatus: () => {},
    followTrace: () => {},
    seek: (index) => c.seek(index),
    render: () => c.render(),
    report: (text) => c.messages.push(text),
    schedule: () => c.scheduled++,
  }).animate
  return c
}

test('UI invalidations, rotating spools, playback and sensor pulses share one draw', () => {
  const c = harness()
  c.draw()
  c.draw()
  c.animate()
  assert.equal(c.renders, 1)
  assert.equal(c.scheduled, 1)
  assert.ok(c.advances.at(-1).running)
  c.animate()
  assert.equal(c.renders, 2)
})

test('idle frames do not redraw, but a paused UI change does', () => {
  const c = harness()
  c.store.playing = null
  c.store.paused = true
  c.store.sensorPulse = null
  c.store.displayed = {}
  c.animate()
  assert.equal(c.renders, 0)
  c.draw()
  c.draw()
  c.animate()
  c.animate()
  assert.equal(c.renders, 1)
})

test('reverse-step completion and pulse expiry render their final state once', () => {
  const c = harness()
  c.now = 1100
  c.store.playing.reverse = true
  c.store.playing.targetSeq = 1
  c.seek = () => {
    c.store.playing = null
    c.store.paused = true
    c.store.sensorPulse = null
    c.draw()
  }
  c.animate()
  assert.equal(c.renders, 1)
  assert.equal(c.store.playing, null)
  c.store.sensorPulse = { start: 0 }
  c.animate()
  assert.equal(c.renders, 2)
  assert.equal(c.store.sensorPulse, null)
})

test('spool-only animation updates retained elements without redrawing the scene', () => {
  const c = harness()
  c.store.playing = null
  c.store.sensorPulse = null
  c.store.played = 1
  c.animate()
  c.animate()
  assert.equal(c.renders, 0)
  assert.equal(c.spoolUpdates, 2)
  assert.ok(c.advances.at(-1).running)
})

test('a completed MMU move starts the next animation on the next frame without a hold', () => {
  const c = harness()
  c.now = 1000
  c.store.sensorPulse = null
  c.store.playing.event.kind = 'movement'
  c.store.playing.event.source = 'move_filament'
  c.store.events.push({ seq: 2, kind: 'movement', state: c.store.displayed })
  c.animate()
  assert.equal(c.store.played, 1)
  assert.equal(c.store.playing, null)
  c.now = 1016
  c.animate()
  assert.equal(c.store.playing.event.seq, 2)
  assert.equal(c.store.playing.start, 1016)
})

test('where it is asked for, playback pauses on a stretch of printing, which is played as a step alone', () => {
  const printing = (settings) => {
    const c = harness()
    c.settings = settings
    c.now = 1000
    c.store.sensorPulse = null
    const state = c.store.displayed
    c.store.events.push({ seq: 2, kind: 'state', callout: {}, printing: { gate: 0, tool: 0, use: 1 }, state })
    c.store.events.push({ seq: 3, kind: 'movement', state: c.store.displayed })
    c.animate()
    c.now = 1016
    c.animate()
    assert.equal(c.store.playing.event.seq, 2)
    const stepping = c.store.pauseAfterStep
    c.now = 9000
    c.animate()
    return { stepping, paused: c.store.paused, played: c.store.played }
  }
  // The step is marked as one to pause after from its start, so that its call-out does not fade out and return
  assert.deepEqual(printing({ pauseOnPrinting: true }), { stepping: true, paused: true, played: 2 })
  assert.equal(printing({}).stepping, false)
  assert.equal(printing({}).paused, false)
})

test('a status update jumped to shows the blade where it is, without easing it there', () => {
  const c = harness()
  const at = (action, filament_position_live) => ({ ...c.store.displayed, action, filament_position_live })
  Object.assign(c.store, { viewMode: 'live', playing: null })
  const updates = [at('Cutting Tip', 0), at('Cutting Tip', -5), at('Cutting Tip', -5), at('Idle', -5)]
  updates.forEach((state, i) => c.store.replay.record(state, i < 2 ? i / 4 : i * 2))
  c.store.replay.seek(1)
  c.animate()
  assert.equal(c.store.displayed.cutter_stroke.toolhead, 1)
  c.store.replay.seek(2)
  c.now += 16
  c.animate()
  assert.equal(c.store.displayed.cutter_stroke, undefined)
})
test('a frame that throws is reported once and the loop keeps running', () => {
  const c = harness()
  c.render = () => {
    throw Error('bad value')
  }
  const log = console.error
  console.error = () => {}
  try {
    c.draw()
    c.animate()
    c.draw()
    c.animate()
  } finally {
    console.error = log
  }
  assert.equal(c.scheduled, 2) // Both frames still asked for the next one
  assert.deepEqual(c.messages, ['Drawing failed: bad value'])
})

test('only what was recorded is played faster, and slow motion overrides it', () => {
  const rate = (recorded, speed, slow = false) => animationRate({ recorded, speed, slow })
  assert.deepEqual([rate(true, 1), rate(true, 10), rate(false, 10)], [1, 10, 1])
  assert.deepEqual([rate(true, 10, true), rate(false, 1, true)], [0.1, 0.1])
})
