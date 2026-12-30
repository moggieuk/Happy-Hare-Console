/*
 * Happy Hare Console
 * Tests: live-tip
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for live-tip.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { motorsFrom } from './session.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bypassTip, resolveTip, tipRange, lastingWarnings } from './live-tip.ts'
import { LiveState, liveDuration, liveSteady, liveFrame } from './live-state.ts'
import { bowdenLengthLabel, bowdenProgressLabel } from './trace-text.ts'
import { liveObjects as status } from './live-fixture.mjs'

// A 700mm Bowden from a gate sensor at 0: extruder sensor 690, gears 700, toolhead sensor 730, nozzle 750
const at = (pos) =>
  ({ '-1': -20, 0: -10, 1: 0, 2: 0, 3: 350, 4: 700, 5: 690, 6: 700, 7: 715, 8: 730, 9: 740, 10: 750 })[pos]
const scene = (sensors = {}, extra = {}) => ({
  unit: 'u',
  gate: 0,
  gate_status: [2],
  retained_segment: null,
  encoder_reference: { endstop: 'mmu_exit' },
  sensors: Object.fromEntries(
    Object.entries({ mmu_exit_0: [0], extruder: [690], toolhead: [730], ...sensors })
      .filter(([, v]) => v[1] !== undefined)
      .map(([name, [position, state]]) => [`u:${name}`, { position, state, enabled: true, assumed: false }]),
  ),
  ...extra,
})
const run = (steps, s = scene()) => {
  let memory = null
  return steps.map((step) => {
    const r = resolveTip(memory, { bowden_progress: -1, ...step }, step.scene || s, at, 0)
    memory = r.memory
    return r
  })
}

test('the bypass is carried from the gears by the live position, which restarts where a load or an unload begins', () => {
  let memory = null
  const tips = [
    { filament_pos: 0, filament_position_live: -50, filament_direction: 1 },
    { filament_pos: 0, filament_position_live: 5, filament_direction: 1 },
    { filament_pos: 0, filament_position_live: 30, filament_direction: 1 },
    { filament_pos: 10, filament_position_live: 50, filament_direction: 1 },
    { filament_pos: 9, filament_position_live: -15, filament_direction: -1 },
    { filament_pos: 9, filament_position_live: -10, filament_direction: -1 },
    { filament_pos: 9, filament_position_live: -60, filament_direction: -1 },
    { filament_pos: 0, filament_position_live: -50, filament_direction: -1 },
  ].map((step) => {
    const r = bypassTip(memory, step, scene(), at)
    memory = r.memory
    return r.tip
  })
  assert.deepEqual(tips, [-10, 705, 730, 750, 735, 740, 700, -10])
})

test('each state has a reference place, and a state with a span keeps a tip already inside it', () => {
  assert.deepEqual(
    [0, 1, 3, 5, 6, 8, 10].map((pos) => run([{ filament_pos: pos }])[0].tip),
    [-10, 0, 350, 690, 700, 730, 750],
  )
  assert.deepEqual(tipRange(9, at), [730, 750, 740])
  const tips = run([{ filament_pos: 2 }, { filament_pos: 2, bowden_progress: 90 }, { filament_pos: 4 }]).map(
    (r) => r.tip,
  )
  assert.deepEqual(tips, [0, 630, 630])
})
test('filament_position moves the tip only within a state, never while homing, and not past the state', () => {
  const tips = run([
    { filament_pos: 9, filament_position: -10 },
    { filament_pos: 9, filament_position: -15 },
    { filament_pos: 9, filament_position: 185, homing: { endstops: [], triggered: true } },
    { filament_pos: 9, filament_position: -18 },
    { filament_pos: 9, filament_position: -500 },
    { filament_pos: 3, filament_position: -900 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [740, 735, 735, 732, 730, 350])
})
test('the live position is used in place of the commanded one, and through a homing move', () => {
  const homing = { endstops: [], triggered: false }
  const tips = run([
    { filament_pos: 9, filament_position: 10, filament_position_live: 0 },
    { filament_pos: 9, filament_position: 10, filament_position_live: 4 },
    { filament_pos: 9, filament_position: 200, filament_position_live: 7, homing },
    { filament_pos: 9, filament_position: 10, filament_position_live: 10 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [740, 744, 747, 750])
})
test('a filament homed to a sensor in the extruder is followed on towards the next place by the live position', () => {
  const tips = run([
    { filament_pos: 8, filament_position: 700, filament_position_live: 700 },
    { filament_pos: 8, filament_position: 700, filament_position_live: 712 },
    { filament_pos: 8, filament_position: 700, filament_position_live: 740 },
    { filament_pos: 8, filament_position: 700, filament_position_live: 735 },
    { filament_pos: 10, filament_position: 720, filament_position_live: 720 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [730, 742, 750, 745, 750])
  // Without the live position the state stays where it homed
  assert.deepEqual(
    run([
      { filament_pos: 8, filament_position: 700 },
      { filament_pos: 8, filament_position: 712 },
    ]).map((r) => r.tip),
    [730, 730],
  )
})
test('an unload driven by Bowden progress never moves the tip forward', () => {
  const tips = run([
    { filament_pos: 10 },
    { filament_pos: 9 },
    { filament_pos: 5 },
    { filament_pos: 3, bowden_progress: 100 },
    { filament_pos: 3, bowden_progress: 50 },
    { filament_pos: 3, bowden_progress: 6 },
    { filament_pos: 3 },
    { filament_pos: 1 },
    { filament_pos: 0 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [750, 740, 690, 700, 350, 42, 42, 0, -10])
  assert.ok(tips.slice(4).every((tip, i, all) => i === 0 || tip <= all[i - 1]))
})
// With a calibrated Bowden the live position places the tip: from where a load began, and from the nozzle on an unload
const frame = { calibrated: true, nozzle: 750 }
const follow = (steps, with_ = frame, s = scene(), place = at) => {
  let memory = null
  return steps.map(([filament_pos, filament_position_live, filament_direction = 1, extra = {}, over = {}]) => {
    const r = resolveTip(
      memory,
      { bowden_progress: -1, filament_pos, filament_position_live, filament_direction, ...extra },
      s,
      place,
      0,
      { ...with_, ...over },
    )
    memory = r.memory
    return r
  })
}
test('a load is followed from the gate park by the live position, across its changes of state', () => {
  const tips = follow([
    [0, 0],
    [0, 6],
    [2, 10],
    [3, 360],
    [3, 690],
    [6, 710],
    [7, 725],
    [10, 757],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [-10, -4, 0, 350, 680, 700, 715, 750])
})
test('an unload from the extruder is placed from the nozzle, through the positions Happy Hare re-sets', () => {
  const tips = follow([
    [10, 757],
    [10, 0, -1],
    [9, 0, -1],
    [9, -15, -1],
    [8, -20, -1],
    [6, -50, -1],
    [3, -400, -1],
    [1, -750, -1],
    [0, -760, -1],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [750, 750, 750, 735, 730, 700, 350, 0, -10])
})
test('a loaded filament is drawn back and forth by the live position as its tip is formed or cut', () => {
  const tips = follow([
    [10, 757],
    [10, -5, -1],
    [10, -28, -1],
    [10, -16, -1],
    [9, -38, -1],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [750, 745, 722, 734, 712])
})
test('held in the extruder gears, a move of the gear alone leaves the tip where it is', () => {
  const homing = { endstops: ['u:filament_tension'], triggered: false }
  const tips = follow([
    [6, 700, 1, { sync_mode: 1, filament_position: 720 }],
    [6, 715, 1, { sync_mode: 1, filament_position: 720 }],
    [6, 724, 1, { sync_mode: 0, filament_position: 732, homing }],
    [6, 730, 1, { sync_mode: 0, filament_position: 732 }],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [700, 715, 720, 720])
})
test('a move of the gear alone that leaves the tip where it is still turns the gear, and not the extruder', () => {
  const homing = { endstops: ['u:filament_tension'], triggered: false }
  const [before, after] = follow([
    [6, 700, 1, { sync_mode: 1, filament_position: 720 }],
    [6, 715, 1, { sync_mode: 1, filament_position: 720 }],
    [6, 724, 1, { sync_mode: 0, filament_position: 732, homing }],
    [6, 730, 1, { sync_mode: 0, filament_position: 732 }],
  ])
    .slice(2)
    .map((r) => ({
      unit: 'u',
      gate: 0,
      filament_pos: 6,
      tips: [r.tip],
      motors: { gear: 0, extruder: 0 },
      gear_taken_mm: r.memory.taken,
    }))
  assert.deepEqual(motorsFrom(before, after), { gear: 6, extruder: 0 })
})
test('only the MMU gear draws a loaded filament back out of the extruder gears, a sprung buffer giving up its slack first', () => {
  const geared = { sync_mode: 1 }
  assert.deepEqual(
    follow([
      [10, 757],
      [10, -40, -1, geared],
      [10, -55, -1, geared],
    ]).map((r) => r.tip),
    [750, 710, 695],
  )
  assert.deepEqual(
    follow([
      [10, 757],
      [10, -40, -1, { sync_mode: 2 }],
      [10, -55, -1, { sync_mode: 2 }],
    ]).map((r) => r.tip),
    [750, 710, 700],
  ) // The extruder alone
  const steps = [
    [10, 757],
    [10, -40, -1, geared],
    [10, -52, -1, geared],
    [10, -58, -1, geared],
    [10, -59, -1, geared],
  ]
  assert.deepEqual(
    follow(steps, { ...frame, bufferSlack: 6 }).map((r) => r.tip),
    [750, 710, 700, 698, 697],
  )
})
test('with no toolhead sensor a filament at the extruder gears is followed on to the nozzle', () => {
  const tips = follow([
    [0, 0],
    [3, 690],
    [6, 710],
    [6, 745],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [-10, 680, 700, 735])
})
test('an unloading filament homed at the gate is followed back to its park', () => {
  const tips = follow([
    [10, 757],
    [10, 0, -1],
    [3, -400, -1],
    [1, -750, -1],
    [1, -756, -1],
    [0, -760, -1],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [750, 750, 350, 0, -6, -10])
})
// Parked 4mm back from the nozzle, with a cutter 92mm back, before the gears at 72mm and after a sensor at 96mm
const parked = (pos) => ({ 5: 654, 6: 678, 10: 746 })[pos] ?? at(pos)
test('a loaded filament parked with a retraction is drawn back from where it was parked', () => {
  const tips = follow(
    [
      [10, 757],
      [10, -10, -1],
      [10, -46, -1],
    ],
    frame,
    scene(),
    parked,
  ).map((r) => r.tip)
  assert.deepEqual(tips, [746, 736, 700])
})
test('a cut before the extruder holds the tip as the gear pulls it taut, leaves the end at the blade and pushes on what it cut off', () => {
  const cutting = (sync_mode, filament_position, extra = {}) => ({
    action: 'Cutting Tip',
    sync_mode,
    filament_position,
    ...extra,
  })
  const cut = { blade: 658, before: true, retract: 50, pressed: false }
  const steps = follow(
    [
      [10, 757],
      [10, 0, -1, cutting(3, 0)],
      [10, -46, -1, cutting(3, -46)],
      [10, -50, -1, cutting(0, -56)],
      [10, -56, -1, cutting(3, -56)],
      [10, -56, -1, cutting(3, -56), { cut: { ...cut, pressed: true } }],
      [10, -55, -1, cutting(2, -55)],
      [10, -50, -1, cutting(0, -45)],
      [10, -45, -1, cutting(0, -45)],
      [10, -20, -1, cutting(1, -20)],
      [10, -45, -1, cutting(1, -45)],
      [10, -92, -1, cutting(0, -106, { homing: { endstops: ['u:extruder'], triggered: false } })],
    ],
    { ...frame, cut },
    scene({ extruder: [654, true] }),
    parked,
  )
  assert.deepEqual(
    steps.map((r) => r.tip),
    [746, 746, 700, 700, 700, 658, 658, 658, 658, 683, 658, 658],
  )
  assert.deepEqual(
    steps.map((r) => r.memory.tension ?? 0),
    [0, 0, 0, 4, 10, 10, 10, 5, 0, 0, 0, 0],
  )
  assert.deepEqual(steps.map((r) => r.memory.fragment ?? null).slice(4, 11), [
    null,
    { start: 658, end: 700 },
    { start: 658, end: 700 },
    { start: 658, end: 700 },
    { start: 658, end: 700 },
    { start: 683, end: 725 },
    { start: 683, end: 725 },
  ])
})
test('a cut after the extruder leaves the end at the blade, and the extruder pushes on what it cut off as far as its move went', () => {
  // The extruder moves by G-code while the gear is unsynced: its commanded position carries each move's target
  const moved = (position) => ({ action: 'Cutting Tip', sync_mode: 0, filament_position: position })
  const cut = (extruded, pressed = false) => ({
    cut: { blade: 712.5, before: false, retract: 32.5, pressed, extruded },
  })
  const steps = follow(
    [
      [10, 757, 1, {}, cut(100)],
      [10, 0, -1, moved(0), cut(100)],
      [10, -28.5, -1, moved(-28.5), cut(71.5)],
      [10, -28.6, -1, moved(-28.6), cut(70.5, true)],
      [10, -29.5, -1, moved(-29.5), cut(70.5)],
      [10, -17, -1, moved(-17), cut(85.5)],
      [10, -18.25, -1, moved(-18.25), cut(70.5)],
      [10, -29.5, -1, moved(-29.5), cut(70.5)],
    ],
    frame,
    scene(),
    parked,
  )
  assert.deepEqual(
    steps.map((r) => Math.round(r.tip * 100) / 100),
    [746, 746, 717.5, 712.4, 711.5, 724, 722.75, 711.5],
  )
  assert.deepEqual(steps[3].memory.fragment, { start: 712.5, end: 717.5 })
  assert.deepEqual(steps.at(-1).memory.fragment, { start: 726.5, end: 731.5 })
})
test('a filament drawn back is kept in an encoder that is still measuring it', () => {
  const steps = [
      [3, -300, -1],
      [3, -640, -1],
      [3, -660, -1],
      [3, -680, -1],
    ],
    encoder = 20
  assert.deepEqual(
    follow(steps, { ...frame, encoder }).map((r) => r.tip),
    [350, 20, 20, 20],
  )
  let memory = null
  const tips = steps.map(([filament_pos, filament_position_live, filament_direction], i) => {
    const r = resolveTip(
      memory,
      { bowden_progress: -1, filament_pos, filament_position_live, filament_direction },
      scene(),
      at,
      0,
      i < 2 ? { ...frame, encoder } : frame,
    )
    memory = r.memory
    return r.tip
  })
  assert.deepEqual(tips, [350, 20, 0, 0]) // Once it stops turning the tip goes on back
})
test('a position that restarts from zero keeps the tip and carries on from it', () => {
  assert.deepEqual(
    follow([
      [3, 200],
      [3, 0],
      [3, 100],
    ]).map((r) => r.tip),
    [350, 350, 450],
  )
  // A tip remembered before the position placed it is moved on from where it was
  const old = { unit: 'u', gate: 0, pos: 3, filamentPosition: 100, tip: 350 }
  assert.equal(
    resolveTip(old, { filament_pos: 3, filament_position_live: 110, filament_direction: 1 }, scene(), at, 0, frame).tip,
    360,
  )
})
test('a position Happy Hare re-sets as the filament homes in the extruder places the tip at that sensor, and it is followed on', () => {
  // Homed at the toolhead sensor, the position drops from 753 to 702: the tip is at the sensor, not thrown to the nozzle
  const fitted = (position) => ({ position, state: null, enabled: true, assumed: false })
  const sensors = { 'u:extruder': fitted(690), 'u:toolhead': fitted(730) }
  const tips = follow(
    [
      [4, 730],
      [4, 753],
      [8, 702],
      [8, 712],
      [8, 725],
    ],
    frame,
    scene({}, { sensors }),
  ).map((r) => r.tip)
  assert.deepEqual(tips, [700, 700, 730, 740, 750])
})
test('with no sensor in the toolhead to home to, a load is followed from the end of the Bowden to the nozzle', () => {
  const tips = follow([
    [2, 0],
    [2, 690],
    [4, 705],
    [4, 730],
    [10, 750],
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [0, 690, 705, 730, 750])
})
test('an unload that Happy Hare does not re-set goes on from where the loaded tip was parked', () => {
  const parked = (pos) => (pos === 10 ? 746 : at(pos))
  const tips = follow(
    [
      [10, 750],
      [10, -10, -1],
      [9, -20, -1],
    ],
    frame,
    scene(),
    parked,
  ).map((r) => r.tip)
  assert.deepEqual(tips, [746, 736, 726])
})
test('a stroke of the extruder that turns between two updates is drawn out to its target and back', () => {
  const stroke = (p, extruded) => [10, p, p > 0 ? 1 : -1, { filament_position: p }, { extruded }]
  const drawn = follow([stroke(750, 0), stroke(0, 0), stroke(-20, -30), stroke(-25, -20), stroke(-22, -20)])
  assert.deepEqual(
    drawn.map((r) => [r.tip, r.via]),
    [
      [750, undefined],
      [750, undefined],
      [730, 750],
      [725, 720],
      [728, undefined],
    ],
  )
})
test('a parked filament fed to the cutter at the MMU and drawn back is followed, though it is still reported unloaded', () => {
  let memory = null,
    blade = {},
    trimmed = []
  const follow = () =>
    [
      [0, -788.6, 'Unloading'],
      [0, -788.6, 'Cutting Filament'],
      [0, -787.8, 'Cutting Filament'],
      [0, -730.6, 'Cutting Filament'],
      [0, -731.6, 'Cutting Filament'],
      [2, -742.9, 'Cutting Filament'],
      [2, -776.6, 'Cutting Filament'],
      [2, -786, 'Cutting Filament'],
      [0, -787.5, 'Idle'],
    ].map(([filament_pos, filament_position_live, action]) => {
      const r = resolveTip(
        memory,
        { bowden_progress: -1, filament_pos, filament_position_live, filament_direction: -1, action },
        scene(),
        at,
        0,
        { calibrated: true, nozzle: 750, ...blade },
      )
      memory = r.memory
      trimmed.push(Boolean(r.trimmed))
      return Math.round(r.tip * 10) / 10
    })
  // Drawn back, it is at the start of the Bowden until it is parked again
  assert.deepEqual(follow(), [-10, -10, -9.2, 48, 47, 35.7, 2, -7.4, -10])
  // Where the blade is known, what is past it is cut off as the filament is first drawn back
  memory = null
  blade = { mmuBlade: 38 }
  trimmed = []
  assert.deepEqual(follow(), [-10, -10, -9.2, 48, 37, 25.7, -8, -10, -10])
  assert.deepEqual(trimmed, [false, false, false, false, true, false, false, false, false])
})
test('a homing move that stops short of its target does not trim the filament fed to the cutter at the MMU', () => {
  let memory = null
  // Live position, then the position Happy Hare reports: the homing move aimed further than it went
  const steps = [
    [0, -788.6, -788.6],
    [0, -740, -688.6],
    [2, -700, -720],
    [2, -710, -720],
    [2, -720, -720],
    [2, -722, -736],
  ].map(([filament_pos, filament_position_live, filament_position]) => {
    const r = resolveTip(
      memory,
      {
        bowden_progress: -1,
        filament_pos,
        filament_position_live,
        filament_position,
        filament_direction: -1,
        action: 'Cutting Filament',
      },
      scene(),
      at,
      0,
      { calibrated: true, nozzle: 750, mmuBlade: 48 },
    )
    memory = r.memory
    return [Math.round(r.tip * 10) / 10, Boolean(r.trimmed)]
  })
  assert.deepEqual(steps, [
    [-10, false],
    [38.6, false],
    [78.6, false],
    [68.6, false],
    [58.6, false],
    [46, true],
  ])
})
test('a homing move cut short between two updates does not trim the filament fed to the cutter at the MMU', () => {
  let memory = null
  // The live position is still short of the move's target when the corrected position arrives
  const steps = [
    [0, -788.6, -788.6],
    [0, -698.1, -688.6],
    [2, -699.1, -720],
    [2, -720, -720],
    [2, -726.6, -736],
  ].map(([filament_pos, filament_position_live, filament_position]) => {
    const r = resolveTip(
      memory,
      {
        bowden_progress: -1,
        filament_pos,
        filament_position_live,
        filament_position,
        filament_direction: -1,
        action: 'Cutting Filament',
      },
      scene(),
      at,
      0,
      { calibrated: true, nozzle: 750, mmuBlade: 48 },
    )
    memory = r.memory
    return Boolean(r.trimmed)
  })
  assert.deepEqual(steps, [false, false, false, false, true])
})
test('an uncalibrated gate, and a status with no live position, are resolved as they were', () => {
  const steps = [
    { filament_pos: 2, filament_position_live: 0 },
    { filament_pos: 3, filament_position_live: 300 },
    { filament_pos: 6, filament_position_live: 710 },
  ]
  const plain = run(steps)
  let memory = null
  const uncalibrated = steps.map((step) => {
    const r = resolveTip(memory, { bowden_progress: -1, ...step }, scene(), at, 0, { calibrated: false, nozzle: 750 })
    memory = r.memory
    return r
  })
  assert.deepEqual(uncalibrated, plain)
  const commanded = { filament_pos: 9, filament_position: -10 }
  assert.deepEqual(resolveTip(null, commanded, scene(), at, 0, frame), resolveTip(null, commanded, scene(), at, 0))
})
test('sensors hold the tip and a state they contradict is reported', () => {
  const held = run(
    [{ filament_pos: 3 }],
    scene({ toolhead: [730, false], extruder: [690, false], mmu_exit_0: [0, true] }),
  )[0]
  assert.deepEqual([held.tip, held.warnings], [350, []])
  const early = run([{ filament_pos: 3 }], scene({ toolhead: [730, true] }))[0]
  assert.equal(early.tip, 730)
  assert.deepEqual(early.warnings, [
    'Happy Hare reports IN BOWDEN, but the filament has triggered a sensor beyond that (toolhead)',
  ])
  const late = run([{ filament_pos: 3 }], scene({ mmu_exit_0: [0, false] }))[0]
  assert.equal(late.tip, 0)
  assert.deepEqual(late.warnings, [
    'Happy Hare reports IN BOWDEN, but a sensor the filament should have passed is untriggered (mmu_exit)',
  ])
  assert.deepEqual(run([{ filament_pos: 10 }], scene({ toolhead: [730, false] }))[0].warnings, [
    'Happy Hare reports LOADED IN NOZZLE, but a sensor the filament should have passed is untriggered (toolhead)',
  ])
  // A homing move has yet to report where it has got to: the sensors it passes are not a mismatch
  assert.deepEqual(
    run(
      [{ filament_pos: 10, homing: { endstops: ['extruder'], triggered: false } }],
      scene({ toolhead: [730, false] }),
    )[0].warnings,
    [],
  )
  // Homing back to a sensor leaves it clear; a parked filament says nothing; the retained fragment explains the toolhead sensor
  assert.deepEqual(run([{ filament_pos: 8 }], scene({ toolhead: [730, false] }))[0].warnings, [])
  assert.deepEqual(run([{ filament_pos: 0 }], scene({ mmu_exit_0: [0, false] }))[0].warnings, [])
  assert.deepEqual(
    run([{ filament_pos: 0 }], scene({ toolhead: [730, true] }, { retained_segment: { start: 725, end: 745 } }))[0],
    { tip: -10, warnings: [], memory: { unit: 'u', gate: 0, pos: 0, filamentPosition: undefined, tip: -10 } },
  )
  assert.deepEqual(run([{ filament_pos: 3 }], scene({ toolhead: [730, true], extruder: [690, false] }))[0].warnings, [
    'Happy Hare reports IN BOWDEN, but the filament has triggered a sensor beyond that (toolhead)',
    'Sensors disagree about where the filament is: one is triggered beyond another that is untriggered',
  ])
  assert.deepEqual(run([{ filament_pos: -1 }])[0].warnings, ['Happy Hare does not know where the filament is'])
  assert.deepEqual(run([{ filament_pos: 3 }], scene({}, { gate_status: [0] }))[0].warnings, [
    'Happy Hare reports IN BOWDEN, but the gate is marked empty',
  ])
  assert.deepEqual(run([{ filament_pos: 6, bowden_progress: 40 }])[0].warnings, [
    'Happy Hare reports AT EXTRUDER GEAR, but also reports progress along the Bowden',
  ])
})
test('a gate sensor the gate does not home on has no known place, so only its being clear is evidence', () => {
  const shared = { encoder_reference: { endstop: 'unit0:mmu_shared_exit' } }
  const parked = run([{ filament_pos: 0 }], scene({ mmu_exit_0: [0, true] }, shared))[0]
  assert.deepEqual([parked.tip, parked.warnings], [-10, []])
  assert.deepEqual(run([{ filament_pos: 3 }], scene({ mmu_exit_0: [0, false] }, shared))[0], {
    tip: 350,
    warnings: ['Happy Hare reports IN BOWDEN, but a sensor the filament should have passed is untriggered (mmu_exit)'],
    memory: { unit: 'u', gate: 0, pos: 3, filamentPosition: undefined, tip: 350 },
  })
})
test('a disagreement is shown once it has lasted, at once when idle, and forgotten when it goes', () => {
  const seen = new Map()
  assert.deepEqual(lastingWarnings(seen, ['a'], 0, false), [])
  assert.deepEqual(lastingWarnings(seen, ['a', 'b'], 1000, false), ['a'])
  assert.deepEqual(lastingWarnings(seen, ['b'], 1500, true), ['b'])
  assert.deepEqual(lastingWarnings(seen, ['a'], 1600, false), [])
})
test('a bypass stroke that turns between two updates is drawn out to where the extruder was sent, and back', () => {
  let memory = null
  const steps = [
    [{ filament_pos: 10, filament_position_live: 50, filament_direction: 1 }, -40],
    [{ filament_pos: 9, filament_position_live: -10, filament_direction: -1 }, -50],
    [{ filament_pos: 9, filament_position_live: -6, filament_direction: -1 }, -45],
  ].map(([step, extruded]) => {
    const r = bypassTip(memory, { ...step, filament_position: step.filament_position_live }, scene(), at, extruded)
    memory = r.memory
    return [r.tip, r.via]
  })
  assert.deepEqual(steps, [
    [750, undefined],
    [740, undefined],
    [744, 740],
  ])
  const from = {
    unit: 'u',
    gate: 1,
    bypass_gate: 1,
    tips: [0, 744],
    layout: { extruder_gears: 700 },
    motors: {},
    devices: {},
  }
  const to = { ...from, tips: [0, 742], tip_via: 735 }
  assert.deepEqual(
    [0.25, 0.5, 0.75, 1].map((f) => liveFrame(from, to, f).tips[1]),
    [740, 736, 738, 742],
  )
})
test('a bypass filament offered up to the gears is there at once, for the scene to draw coming from its spool', () => {
  const from = {
    unit: 'u',
    gate: 1,
    bypass_gate: 1,
    tips: [0, -20],
    layout: { extruder_gears: 700 },
    motors: {},
    devices: {},
  }
  const to = { ...from, tips: [0, 704] }
  assert.equal(liveFrame(from, to, 0).tips[1], 700)
  assert.equal(liveDuration(from, to, 250), 300)
})
test("a bypass of its own leaves the unit's filaments parked where they were", () => {
  const r = new LiveState()
  r.accept(status(), 0)
  const a = r.accept({ mmu: { filament_pos: 0 } }, 1)
  const b = r.accept({ mmu: { gate: -2, sensors: {} } }, 2)
  assert.equal(b.gate, b.bypass_gate)
  assert.deepEqual(b.tips.slice(0, b.bypass_gate), a.tips.slice(0, a.bypass_gate))
})
test('the position Happy Hare re-sets as a gate is selected is not a parked filament moved by hand', () => {
  const [selecting, selected] = run([
    { filament_pos: 0, action: 'Selecting', filament_position: -85.1 },
    { filament_pos: 0, action: 'Idle', filament_position: 0 },
  ])
  assert.deepEqual([selecting.tip, selected.tip, selected.memory.byHand], [-10, -10, undefined])
})
test('the sensors reported while a gate is being selected do not place its filament', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const stale = { mmu_entry: true, encoder: false, extruder: true, toolhead: false }
  const a = r.accept({ mmu: { gate: 1, filament_pos: 0, action: 'Selecting', sensors: stale } }, 2)
  assert.deepEqual(a.live_warnings, [])
  assert.ok(a.tips[a.gate] < a.layout.mmu_encoder)
})
test('the live snapshot carries the resolved tip, its warnings and steps of filament_position', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const loaded = { mmu_entry: true, encoder: false, extruder: true, toolhead: true }
  const a = r.accept({ mmu: { filament_pos: 9, filament_position: -20, sensors: loaded } }, 2)
  const b = r.accept({ mmu: { filament_position: -22 } }, 3)
  assert.equal(a.tip_resolved, true)
  assert.deepEqual(b.live_warnings, [])
  assert.equal(b.tips[b.gate], a.tips[a.gate] - 2)
  assert.deepEqual(r.accept({ mmu: { filament_pos: 3, sensors: { ...loaded, extruder: false } } }, 4).live_warnings, [
    'Happy Hare reports IN BOWDEN, but the filament has triggered a sensor beyond that (toolhead)',
    'Sensors disagree about where the filament is: one is triggered beyond another that is untriggered',
  ])
})
test('a movement lasts as long as the updates are apart, a long step sweeps, and an update that moves nothing does not restart it', () => {
  const state = (tip) => ({ unit: 'u', gate: 0, tips: [tip], devices: { b: { travel: 1 } }, motors: {} })
  assert.equal(liveDuration(state(0), state(10), 0), 300)
  assert.equal(liveDuration(state(0), state(10), 500), 600)
  assert.equal(liveDuration(state(0), state(10), 5000), 1200)
  assert.equal(liveDuration(state(0), state(700), 250), 1500)
  assert.equal(liveSteady(state(5), state(5)), true)
  assert.equal(liveSteady(state(5), state(6)), false)
  assert.equal(liveSteady(state(5), { ...state(5), devices: { b: { travel: 2 } } }), false)
})
test('a purge count that starts again, as after a reconnect, is not played as a purge running backwards', () => {
  const state = (extruded_mm, purge_base_mm) => ({
    unit: 'u',
    gate: 0,
    tips: [5],
    devices: {},
    motors: {},
    extruded_mm,
    purge_base_mm,
  })
  assert.equal(liveFrame(state(2, 2), state(0, 0), 0.5).extruded_mm, 0)
  assert.equal(liveSteady(state(2, 2), state(0, 0)), true)
})
test('the Bowden label reports progress only for a status that carries it', () => {
  assert.equal(bowdenProgressLabel({ bowden_progress: 42 }), '42% traveled')
  assert.equal(bowdenProgressLabel({ bowden_progress: -1 }), '')
  assert.equal(bowdenProgressLabel({}), '')
  assert.match(bowdenLengthLabel({ gate: -1 }), /Uncalibrated/)
})

test('with no bowden move the live position carries the filament between its park and the extruder sensor', () => {
  // Parked 250mm back from the extruder sensor it homes on, at 690
  const direct = (pos) => ({ 0: 440, 1: 690, 2: 690, 5: 690, 6: 700, 8: 730, 10: 750 })[pos]
  const steps = (list, state) => {
    let memory = null
    return list.map(([filament_pos, filament_position_live, filament_direction = 1]) => {
      const r = resolveTip(
        memory,
        { bowden_progress: -1, filament_pos, filament_position_live, filament_direction },
        scene({ extruder: [690, state] }, { encoder_reference: { endstop: 'extruder' } }),
        direct,
        0,
        { calibrated: true, directFeed: true, nozzle: 750 },
      )
      memory = r.memory
      return r.tip
    })
  }
  // Fed to the sensor, and held at it until it triggers
  assert.deepEqual(
    steps(
      [
        [0, 0],
        [0, 100],
        [0, 240],
        [0, 270],
      ],
      false,
    ),
    [440, 540, 680, 690],
  )
  // Drawn back from the sensor to the park while still reported homed at it
  assert.deepEqual(
    steps([
      [10, 330],
      [10, 0, -1],
      [6, -50, -1],
      [5, -60, -1],
      [5, -200, -1],
      [0, -310, -1],
    ]),
    [750, 750, 700, 690, 550, 440],
  )
})
test('a parked filament moved by hand follows the commanded position, and stays where it was left', () => {
  const idle = { filament_pos: 0, action: 'Idle' }
  const tips = run([
    { ...idle, filament_position: 0 },
    { ...idle, filament_position: -30 },
    { ...idle, filament_position: -30, filament_position_live: -30 },
    { ...idle, filament_position: 20 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [-10, -40, -40, 10])
})

test('a hand move that ends at a commanded position of zero is followed as any other', () => {
  const idle = { filament_pos: 0, action: 'Idle' }
  const tips = run([
    { ...idle, filament_position: 0 },
    { ...idle, filament_position: -10 },
    { ...idle, filament_position: 0 },
    { ...idle, filament_position: 10 },
  ]).map((r) => r.tip)
  assert.deepEqual(tips, [-10, -20, -10, 0])
})
