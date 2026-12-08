/*
 * Happy Hare Console
 * Tests: live-action
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for live-action.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  actionMotion,
  settleMotion,
  withMotion,
  motionActive,
  actionProgress,
  offcutHeld,
  FORM_TRAVEL,
} from './live-action.ts'

test('a cutting action strokes its own blade from clear, through the filament and back, for as long as it lasts', () => {
  assert.deepEqual(
    [0, 210, 420, 700, 910, 1200, 1400 + 210].map((t) => Number(actionMotion('Cutting Tip', t).toolhead.toFixed(3))),
    [0, 0.5, 1, 1, 0.5, 0, 0.5],
  )
  assert.deepEqual(actionMotion('Cutting Filament', 420), { mmu: 1 })
  assert.deepEqual(actionMotion('Loading', 420), {})
})
test('where the filament is followed the blade waits for it to move and then stop, and lifts when it moves again', () => {
  const at = (moved, ms, elapsed = 5000) => actionMotion('Cutting Filament', elapsed, { moved, ms })
  assert.deepEqual(at(false, 0, 100), {}) // The action has begun: the filament has yet to be fed to the blade
  assert.deepEqual(at(true, 0), {}) // Being fed
  assert.deepEqual(at(true, 400), {})
  assert.deepEqual(at(true, 550), { mmu: 0.5 }) // Stopped: the cut
  assert.deepEqual(at(true, 2000), { mmu: 1 })
  assert.deepEqual(actionMotion('Cutting Tip', 5000, { moved: true, ms: 2000 }), { toolhead: 1 })
  // A cut with no move before it still strokes, once it is plain there will be none
  assert.deepEqual(at(false, 3900, 3900), {})
  assert.deepEqual(at(false, 4420, 4420), { mmu: 1 })
  // What moves and when, kept as an action runs: a new action starts afresh
  let p = actionProgress(null, 'Cutting Filament', 10, 1000)
  assert.deepEqual([p.moved, 1000 - p.stillSince], [false, 0])
  p = actionProgress(p, 'Cutting Filament', 10, 1500)
  assert.equal(p.moved, false)
  p = actionProgress(p, 'Cutting Filament', 40, 2000)
  assert.deepEqual([p.moved, p.stillSince], [true, 2000])
  p = actionProgress(p, 'Cutting Filament', 40, 2600)
  assert.deepEqual([p.moved, p.stillSince, p.start], [true, 2000, 1000])
  p = actionProgress(p, 'Unloading', 40, 2700)
  assert.deepEqual([p.moved, p.start], [false, 2700])
  // The update that reports an action may also report where the last one ended: getting there is not the action moving it
  p = actionProgress(null, 'Unloading', -781, 0, -781)
  p = actionProgress(p, 'Cutting Filament', -781, 100, -788)
  assert.equal(p.moved, false)
  p = actionProgress(p, 'Cutting Filament', -785, 200, -788)
  assert.equal(p.moved, false)
  p = actionProgress(p, 'Cutting Filament', -788, 300, -788)
  assert.equal(p.moved, false)
  p = actionProgress(p, 'Cutting Filament', -788, 2300, -788)
  assert.equal(p.moved, false)
  p = actionProgress(p, 'Cutting Filament', -775, 2400, -775)
  assert.deepEqual([p.moved, p.stillSince], [true, 2400])
})
test('the cutter at the MMU holds what it cuts off while it is down, and lets it fall as it lifts', () => {
  const s = {
    gate: 1,
    filament_pos: 0,
    tips: [0, 50],
    tip_shapes: ['cone', 'cone'],
    hair_lengths: [15, 12],
    gate_colors: ['aa0000', '00bb00'],
  }
  let held = offcutHeld(null, {}, s)
  assert.equal(held, null)
  held = offcutHeld(held, { mmu: 0.2 }, s)
  assert.deepEqual(held, { gate: 1, tip_shape: 'cone', hair_length: 12, color: '00bb00', peak: 0.2 })
  held = offcutHeld(held, { mmu: 1 }, { ...s, tip_shapes: ['cone', 'square'] })
  assert.deepEqual([held.tip_shape, held.peak], ['cone', 1]) // As it was when the blade came down
  const down = withMotion(s, { mmu: 1 }, held)
  assert.equal(down.mmu_offcut.color, '00bb00')
  assert.equal(down.cutter_release, undefined)
  held = offcutHeld(held, { mmu: 0.25 }, s)
  const lifting = withMotion(s, { mmu: 0.25 }, held)
  assert.equal(lifting.cutter_release, 0.75)
  assert.equal(lifting.cutter_stroke.mmu, 0.25)
  assert.equal(offcutHeld(held, {}, s), null)
  assert.equal(offcutHeld(null, { mmu: 0.2 }, { ...s, cutters: [{ kind: 'mmu', position: 30, blade: 38 }] }).length, 12)
  // The blade takes longer to lift than the others, for the piece to be seen falling
  assert.ok(settleMotion({ mmu: 1 }, {}, 250).mmu > 0.5)
  assert.equal(motionActive(settleMotion({ toolhead: 1 }, {}, 250)), false)
})
test('tip forming dips the tip and returns it, and only a filament in the nozzle is moved', () => {
  assert.deepEqual(
    [0, 275, 550, 1100].map((t) => Number(actionMotion('Forming Tip', t).tip.toFixed(3))),
    [0, 0.5, 1, 0],
  )
  const s = { gate: 1, filament_pos: 10, tips: [0, 750], tip_shapes: ['square', 'square'] }
  const frame = withMotion(s, { tip: 0.5 })
  assert.equal(frame.tips[1], 750 - FORM_TRAVEL / 2)
  assert.equal(frame.tip_shapes[1], 'cone')
  assert.deepEqual(s.tips, [0, 750])
  assert.equal(withMotion({ ...s, filament_pos: 3 }, { tip: 0.5 }).tips, s.tips)
  // A tip the live position places already moves as it is formed
  assert.equal(withMotion({ ...s, tip_followed: true }, { tip: 0.5 }).tips, s.tips)
  assert.equal(withMotion(s, {}), s)
  assert.deepEqual(withMotion(s, { mmu: 0.4 }).cutter_stroke, { toolhead: 0, mmu: 0.4 })
})
test('motion eases out once its action ends rather than snapping', () => {
  let motion = settleMotion({}, { toolhead: 0.8 }, 16)
  assert.deepEqual(motion, { toolhead: 0.8 })
  motion = settleMotion(motion, {}, 125)
  assert.ok(Math.abs(motion.toolhead - 0.3) < 1e-9)
  assert.ok(motionActive(motion))
  assert.equal(motionActive(settleMotion(motion, {}, 125)), false)
})
test('a status that names no action begins a memory as any other does', () => {
  assert.equal(actionProgress(null, undefined, 5, 100).position, 5)
})
