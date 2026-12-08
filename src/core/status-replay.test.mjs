/*
 * Happy Hare Console
 * Tests: status-replay
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for status-replay.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StatusReplay, stepDuration } from './status-replay.js'

const state = (tip, extra = {}) => ({
  unit: 'u',
  gate: 0,
  tool: 0,
  num_toolchanges: 0,
  tips: [tip],
  devices: {},
  motors: {},
  ...extra,
})
const recorded = () => {
  const r = new StatusReplay()
  r.record(state(0), 10)
  r.record(state(100), 10.25)
  r.record(state(100, { tool: 1, num_toolchanges: 1 }), 11)
  r.record(state(300, { tool: 1, num_toolchanges: 1 }), 20)
  return r
}
test('status is followed until a step is chosen, and playing to the end follows again', () => {
  const r = recorded()
  assert.equal(r.frame(0), null)
  assert.equal(r.index, 3)
  r.seek(1)
  assert.equal(r.frame(0).tips[0], 100)
  assert.equal(r.index, 1)
  r.play(1000)
  assert.equal(r.frame(1000 + 375).tips[0], 100) // Half way through a 750ms step between equal tips
  assert.equal(r.frame(1000 + 750), r.entries[2].state) // That step done, the next under way
  assert.equal(r.index, 2)
  // The 9s gap is played in 1.5s: nothing was reported in it, so nothing moves until the end of it
  assert.equal(r.frame(1000 + 750 + 750).tips[0], 100)
  assert.equal(r.frame(1000 + 750 + 1350).tips[0], 200)
  assert.equal(r.frame(1000 + 750 + 1500), r.entries[3].state) // The last step done: nothing left to replay
  assert.equal(r.following, true)
  assert.equal(r.frame(5000), null)
  assert.equal(r.index, 3)
})
test('a step being played is named by the update it applies, as a telemetry step is', () => {
  const r = recorded()
  r.seek(1)
  assert.equal(r.applying, 1)
  r.play(0, { once: true })
  assert.deepEqual([r.index, r.applying], [1, 2])
  r.frame(750)
  assert.deepEqual([r.index, r.applying], [2, 2])
})
test('one step can be played forwards or back, and pausing lets the step under way finish', () => {
  const r = recorded()
  r.seek(1)
  r.play(0, { reverse: true })
  assert.equal(r.frame(125).tips[0], 50)
  assert.equal(r.frame(250).tips[0], 0)
  assert.equal(r.index, 0)
  assert.equal(r.playing, null)
  r.play(1000)
  r.pause()
  r.frame(1250)
  assert.equal(r.index, 1)
  assert.equal(r.playing, null)
  r.follow()
  r.pause()
  assert.equal(r.following, false)
  assert.equal(r.index, 3)
})
test('toolchanges are marked where the count rises or the tool changes, and can be jumped between', () => {
  const r = recorded()
  assert.deepEqual(r.markers(), [{ index: 2, label: 'T1' }])
  r.seek(0)
  assert.equal(r.toolchange(1), 2)
  assert.equal(r.toolchange(-1), -1)
  r.seek(3)
  assert.equal(r.toolchange(-1), 2)
})
test('a load, an unload and a toolchange are each marked where they start, labelled as telemetry labels them', () => {
  const r = new StatusReplay(),
    at = (action, filament_pos, extra = {}) => state(0, { action, filament_pos, ...extra })
  ;[
    at('Idle', 0),
    at('Loading', 2),
    at('Loading Ext', 8),
    at('Idle', 10), // MMU_LOAD
    at('Idle', 10),
    at('Cutting Tip', 10),
    at('Unloading', 3),
    at('Idle', 0), // MMU_UNLOAD
    at('Selecting', 0),
    at('Idle', 0), // Moves no filament
    at('Loading', 3),
    at('Idle', 10),
    at('Unloading', 3),
    at('Loading', 3, { tool: 2 }),
    at('Idle', 10, { tool: 2, num_toolchanges: 1 }), // A toolchange
    at('Unloading', 4, { tool: 2, num_toolchanges: 1 }),
  ].forEach((s, i) => r.record(s, i)) // Under way
  assert.deepEqual(r.markers(), [
    { index: 1, label: 'T0' },
    { index: 5, label: 'U' },
    { index: 10, label: 'T0' },
    { index: 12, label: 'T2' },
    { index: 15, label: 'U' },
  ])
  // Selecting another tool with nothing loaded is not a toolchange: the load that follows is what is marked
  const select = new StatusReplay()
  ;[
    at('Idle', 0),
    at('Selecting', 0),
    at('Idle', 0, { tool: 4 }),
    at('Loading', 2, { tool: 4 }),
    at('Idle', 10, { tool: 4 }),
  ].forEach((s, i) => select.record(s, i))
  assert.deepEqual(select.markers(), [{ index: 3, label: 'T4' }])
  r.seek(6)
  assert.equal(r.toolchange(1), 10)
  assert.equal(r.toolchange(-1), 5)
  r.record(at('Loading', 3, { tool: 3, num_toolchanges: 1 }), 16)
  assert.equal(r.markers().at(-1).label, 'T3')
})
test('steps whose capture rows have gone are dropped, keeping the place in the replay', () => {
  const r = recorded()
  r.seek(2)
  r.trim(3)
  assert.deepEqual(
    r.entries.map((entry) => entry.seq),
    [3, 4],
  )
  assert.equal(r.index, 0)
  assert.equal(r.record(state(300), 21).seq, 5)
})
test('a homing move is shown until the update that ends it has played, and then the sensor it found', () => {
  const homing = { endstops: ['toolhead'], triggered: true },
    r = new StatusReplay()
  r.record({ ...state(0), homing, sensors: { toolhead: { state: false } } }, 1)
  r.record({ ...state(10), homing: null, sensors: { toolhead: { state: true } } }, 1.5)
  r.seek(0)
  r.play(0, { once: true })
  assert.deepEqual(r.frame(250).homing, homing)
  assert.equal(r.homed, null)
  assert.equal(r.frame(500).homing, null)
  assert.deepEqual(r.homed, { sensor: 'toolhead', reverse: false })
})
test('a gap with no updates replays as a pause and then the movement, and backwards as the movement and then the pause', () => {
  const r = new StatusReplay()
  r.record(state(0), 10)
  r.record(state(100), 12)
  r.record(state(100), 12.25)
  r.record(state(150), 12.5)
  r.seek(0)
  r.play(0, { once: true })
  assert.equal(r.playing.duration, 1500)
  assert.deepEqual(
    [0, 600, 1199, 1350].map((t) => r.frame(t).tips[0]),
    [0, 0, 0, 50],
  )
  assert.equal(r.frame(1500).tips[0], 100)
  r.play(2000, { reverse: true })
  assert.deepEqual(
    [2150, 2400, 2900].map((t) => r.frame(t).tips[0]),
    [50, 0, 0],
  )
  // Updates that follow one another are one movement, as before
  r.seek(2)
  r.play(5000, { once: true })
  assert.equal(r.frame(5000 + 125).tips[0], 125)
})
test('a step lasts as long as its updates were apart, within limits', () => {
  const at = (time, tip = 0) => ({ time, state: state(tip) })
  assert.deepEqual(
    [stepDuration(at(1), at(1.01)), stepDuration(at(1), at(1.5)), stepDuration(at(1), at(60))],
    [150, 500, 1500],
  )
  // A purge is given the time it takes to come out, and a pile the time it takes to fall
  const purged = (time, extruded_mm, purge_base_mm = 0) => ({
    time,
    state: { ...state(0), extruded_mm, purge_base_mm },
  })
  assert.equal(stepDuration(purged(1, 0), purged(1.25, 2)), 800)
  assert.equal(stepDuration(purged(1, 2), purged(1.25, 2, 2)), 650)
})
test('only the latest updates are kept, however many rows the capture panel still lists', () => {
  const r = new StatusReplay(3)
  for (let i = 0; i < 5; i++) r.record(state(i), i)
  assert.deepEqual(
    r.entries.map((e) => e.seq),
    [3, 4, 5],
  )
})
test('lowering the history limit lets the oldest updates go and keeps the one being shown', () => {
  const replay = new StatusReplay(10)
  for (let i = 1; i <= 10; i++) replay.record({ tool: 0, num_toolchanges: 0 }, i)
  replay.seek(8)
  replay.resize(4)
  assert.deepEqual(
    replay.entries.map((e) => e.seq),
    [7, 8, 9, 10],
  )
  assert.equal(replay.index, 2)
  replay.record({ tool: 0, num_toolchanges: 0 }, 11)
  assert.equal(replay.count, 4)
})
test('a replay that arrives at the latest update follows the printer again, unless it was paused', () => {
  const r = recorded()
  r.seek(2)
  r.play(0, { once: true })
  r.frame(1500)
  assert.equal(r.following, true)
  r.seek(1)
  r.seek(3)
  assert.equal(r.following, true)
  r.seek(2)
  r.play(0)
  r.pause()
  r.frame(1500)
  assert.equal(r.following, false)
  assert.equal(r.index, 3)
})
test('a toolchange under way is marked with the tool being changed to from its first update', () => {
  const r = new StatusReplay(),
    at = (action, filament_pos, extra = {}) => state(0, { action, filament_pos, tool: 1, next_tool: -1, ...extra })
  ;[at('Idle', 10), at('Unloading', 4, { next_tool: 3 })].forEach((s, i) => r.record(s, i))
  assert.deepEqual(r.markers(), [{ index: 1, label: 'T3' }])
})

test('a step is under way from when it is played until its last frame, so its buttons can wait for it', () => {
  const replay = new StatusReplay(),
    at = (tip) => ({ unit: 'u', gate: 0, tips: [tip], devices: {}, motors: {} })
  ;[0, 10, 20].forEach((tip, i) => replay.record(at(tip), i))
  replay.seek(0)
  assert.equal(replay.stepping, false)
  replay.play(0, { once: true })
  assert.equal(replay.stepping, true)
  replay.frame(1)
  assert.equal(replay.stepping, true)
  replay.frame(1e6)
  assert.equal(replay.stepping, false)
})

test('a step played backward is the forward step run backward, and is named by the update it undoes', () => {
  const replay = new StatusReplay(),
    at = (tip, extruded_mm) => ({
      unit: 'u',
      gate: 0,
      tips: [tip],
      devices: {},
      motors: {},
      extruded_mm,
      purge_base_mm: 0,
      layout: { nozzle: 20 },
    })
  ;[at(0, 0), at(10, 0), at(10, 5)].forEach((state, i) => replay.record(state, i))
  replay.seek(2)
  replay.pause()
  replay.play(0, { reverse: true })
  assert.equal(replay.applying, 2)
  const duration = replay.playing.duration,
    back = replay.frame(duration * 0.25)
  replay.seek(1)
  replay.play(0, { once: true })
  assert.equal(back.extruded_mm, replay.frame(duration * 0.75).extruded_mm) // The purge goes back in as it came out
  assert.ok(back.extruded_mm > 0 && back.extruded_mm < 5)
})
test('a step being played reports the action of the update it applies, and a paused replay none', () => {
  const r = new StatusReplay()
  r.record(state(0, { action: 'Idle' }), 10)
  r.record(state(0, { action: 'Cutting Tip' }), 10.25)
  r.record(state(0, { action: 'Idle' }), 11)
  r.seek(0)
  assert.equal(r.action, null)
  r.play(0, { once: true })
  assert.equal(r.action, 'Cutting Tip')
  r.frame(1500)
  assert.equal(r.action, null)
})
test('a replayed step knows whether its action had moved the filament before it, and how long the filament rests in it', () => {
  const r = new StatusReplay(),
    at = (filament_position_live, action, time) => r.record(state(0, { filament_position_live, action }), time)
  // The unload ends as the cut is reported; a pause, the feed to the blade, a pause for the cut, the retraction
  at(-781, 'Unloading', 10)
  at(-788, 'Cutting Filament', 10.25)
  at(-787, 'Cutting Filament', 12.25)
  at(-730, 'Cutting Filament', 12.5)
  at(-731, 'Cutting Filament', 14.5)
  r.seek(0)
  r.play(0, { once: true })
  assert.equal(r.still(100).moved, false) // Arriving where the unload ended
  r.frame(1e6)
  r.play(0, { once: true })
  assert.deepEqual(r.still(600), { moved: false, ms: 600 }) // The pause before the feed: nothing has moved yet
  r.frame(1e6)
  r.play(0, { once: true })
  r.frame(1e6)
  // Stopped before the pause the cut is made in: the blade is down there, and stays down as the step on begins
  assert.equal(r.cutAt(), true)
  assert.equal(r.action, 'Cutting Filament')
  assert.deepEqual(r.still(0), { moved: true, ms: Infinity })
  r.play(0, { once: true })
  assert.deepEqual(r.still(600), { moved: true, ms: Infinity })
  assert.deepEqual(r.still(1350), { moved: true, ms: 0 }) // Moving again
  r.frame(1e6)
  assert.equal(r.still(0), null) // Nothing is being played
  r.seek(2)
  r.play(0)
  r.frame(1e6)
  assert.deepEqual(r.still(1e6 + 600), { moved: true, ms: 600 }) // Played through, the blade comes down in the pause
  r.frame(2e6)
  r.seek(4)
  r.play(0, { reverse: true })
  assert.deepEqual(r.still(900), { moved: true, ms: 600 }) // Backwards the movement comes first, then the rest
})
