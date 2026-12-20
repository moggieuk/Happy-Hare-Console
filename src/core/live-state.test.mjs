/*
 * Happy Hare Console
 * Tests: live-state
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for live-state.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LiveState, liveFrame, liveMmuFields, purged, liveDuration } from './live-state.ts'
import { liveObjects as status } from './live-fixture.mjs'
import { qualifySensors } from './live-config.ts'
import { bowdenLengthLabel } from './trace-text.ts'
test('live status needs no telemetry session or movement records', () => {
  const r = new LiveState(),
    s = r.accept(status(), 1)
  assert.equal(s.filament_pos, 0)
  assert.equal(s.extruder_target_temperature, 210)
  assert.equal(r.events, undefined)
  assert.equal(r.tips, undefined)
  assert.equal(s.devices[`${s.unit}:buffer`].value, -1)
})
test('live spool fill follows subscribed gate weights', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  assert.deepEqual(
    r
      .accept({ mmu: { gate_initial_weight: [1000, 1000, -1], gate_remaining_weight: [750, 0, -1] } }, 2)
      .spool_percentages.slice(0, 3),
    [75, 0, null],
  )
  assert.equal(r.accept({ mmu: { gate_remaining_weight: [500, 0, -1] } }, 3).spool_percentages[0], 50)
})
test('Bowden progress sets the target, and a step of filament_position across a state change does not', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const s = r.accept({ mmu: { filament_pos: 3, bowden_progress: 50, filament_position: 99999 } }, 2)
  const length = r.objects.save_variables.variables[`mmu_${s.unit}_bowden_lengths`][s.gate]
  assert.equal(s.tips[s.gate], s.layout.extruder_gears - length / 2)
  const end = r.accept(
    {
      mmu: {
        filament_pos: 6,
        bowden_progress: -1,
        sensors: { mmu_entry: true, encoder: false, extruder: true, toolhead: false },
      },
    },
    3,
  )
  assert.equal(end.tips[end.gate], end.layout.extruder_gears)
})
test('with a calibrated Bowden the live position carries the tip on from the gate park', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const parked = r.accept({ mmu: { filament_position_live: 0, filament_direction: 1 } }, 2)
  const s = r.accept(
    {
      mmu: {
        filament_pos: 3,
        filament_position_live: 300,
        sensors: { mmu_entry: true, encoder: true, extruder: false, toolhead: false },
      },
    },
    3,
  )
  assert.equal(s.tips[s.gate], parked.tips[parked.gate] + 300)
})
test('an uncalibrated gate is labelled as one, drawn at a nominal length and not placed by the live position', () => {
  const objects = status(),
    key = Object.keys(objects.save_variables.variables)[0]
  objects.save_variables.variables[key] = objects.save_variables.variables[key].map(() => -1)
  const r = new LiveState()
  r.accept(objects, 1)
  const parked = r.accept({ mmu: { filament_position_live: 0, filament_direction: 1 } }, 2)
  assert.match(bowdenLengthLabel(parked), /Uncalibrated/)
  assert.ok(parked.layout.extruder_gears >= 700 && parked.layout.extruder_gears <= 720)
  const s = r.accept(
    {
      mmu: {
        filament_pos: 3,
        filament_position_live: 300,
        sensors: { mmu_entry: true, encoder: true, extruder: false, toolhead: false },
      },
    },
    3,
  )
  assert.notEqual(s.tips[s.gate], parked.tips[parked.gate] + 300)
})
test('the extruder following the gear is shown as synced, where Happy Hare reports the drive mode', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  assert.equal(r.accept({ mmu: { sync_drive: false, sync_mode: 1 } }, 2).synced, true)
  assert.equal(r.accept({ mmu: { sync_mode: 2 } }, 3).synced, false)
  assert.equal(r.accept({ mmu: { sync_drive: true, sync_mode: 3 } }, 4).synced, true)
  // An older Happy Hare reports only the gear following the extruder
  const old = new LiveState(),
    objects = status()
  delete objects.mmu.sync_mode
  old.accept(objects, 1)
  assert.equal(old.accept({ mmu: { sync_drive: true } }, 2).synced, true)
})
test('dictionary fields replace rather than retain removed sensors', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const s = r.accept({ mmu: { sensors: {} } }, 2)
  assert.deepEqual(s.sensors, {})
  assert.equal(r.accept({ mmu: { gate: 9 } }, 1), null)
  assert.notEqual(r.objects.mmu.gate, 9)
})
test('homing target and direction survive status adaptation', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const homing = { endstops: ['unit0:filament_compression'], triggered: false }
  assert.deepEqual(r.accept({ mmu: { homing } }, 2).homing, homing)
  assert.equal(r.accept({ mmu: { homing: null } }, 3).homing, null)
})
test('shared toolhead sensors are named for the unit toolhead', () => {
  assert.deepEqual(Object.keys(qualifySensors({ extruder: false, toolhead: true }, 'u0', 0, 'b', 'head2')), [
    'head2:extruder',
    'head2:toolhead',
  ])
  assert.ok('default:extruder' in qualifySensors({ extruder: false }, 'u0', 0, 'b'))
  const objects = status(),
    section = Object.keys(objects.configfile.settings).find(
      (k) => k.startsWith('mmu_unit ') && !k.includes('parameters'),
    )
  const old = objects.configfile.settings[section].toolhead
  objects.configfile.settings[section].toolhead = 'head2'
  objects.configfile.settings['mmu_toolhead head2'] = objects.configfile.settings[`mmu_toolhead ${old}`]
  const s = new LiveState().accept(objects, 1)
  assert.ok('head2:extruder' in s.sensors)
  assert.ok(!('default:extruder' in s.sensors))
})
test('grip comes from the selector status', () => {
  for (const [selector, gripped] of [
    [{ grip: 'Gripped' }, true],
    [{ grip: 'Released' }, false],
    [{ grip: 'Unknown' }, false],
  ]) {
    const r = new LiveState()
    const s = r.accept({ ...status(), mmu: { ...status().mmu, selector } }, 1)
    assert.equal(s.mmu_gripped, gripped, JSON.stringify(selector))
  }
})
test('active sensors are requalified from the short names Klipper reports', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const s = r.accept(
    { mmu: { gate: 0, sensors: { mmu_entry: true, encoder: false, extruder: null, toolhead: false } } },
    2,
  )
  assert.deepEqual(Object.keys(s.sensors).sort(), [
    'default:extruder',
    'default:toolhead',
    'mmu_entry_0',
    'unit0:encoder',
  ])
  assert.equal(s.sensors['mmu_entry_0'].state, true)
  assert.equal(s.sensors['mmu_entry_0'].enabled, true)
  assert.equal(s.sensors['default:extruder'].enabled, false)
  assert.equal(s.homing, null)
})
test('runtime edits arrive in config_changes keyed by section and override startup values', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const section = `mmu_toolhead ${r.objects.configfile.settings['mmu_unit unit0'].toolhead}`
  const s = r.accept({ mmu: { config_changes: { [section]: { toolhead_extruder_to_nozzle: 120 } } } }, 2)
  assert.equal(s.layout.nozzle - s.layout.extruder_gears, 120)
})
test('the nozzle is the size Klipper has for the extruder, and 0.4mm where it has none', () => {
  const r = new LiveState(),
    s = r.accept(status(), 1)
  assert.equal(s.nozzle_diameter, 0.4)
  r.objects.configfile.settings[s.filament.extruder] = { nozzle_diameter: 0.6 }
  assert.equal(r.accept({ mmu: { filament_position_live: 1 } }, 2).nozzle_diameter, 0.6)
  r.objects.configfile.settings[s.filament.extruder] = { nozzle_diameter: 'none' }
  assert.equal(r.accept({ mmu: { filament_position_live: 2 } }, 3).nozzle_diameter, 0.4)
})
test('cosmetic frames land exactly on reported state and do not mutate it', () => {
  const r = new LiveState(),
    a = r.accept(status(), 1)
  const b = r.accept({ mmu: { filament_pos: 6, bowden_progress: -1 } }, 2)
  const before = structuredClone(b),
    half = liveFrame(a, b, 0.5)
  assert.equal(half.tips[b.gate], (a.tips[a.gate] + b.tips[b.gate]) / 2)
  assert.deepEqual(b, before)
  assert.equal(liveFrame(a, b, 1), b)
})
test('a fragment pushed on between two updates is drawn getting there', () => {
  const r = new LiveState(),
    a = { ...r.accept(status(), 1), retained_segment: { start: 10, end: 15 } }
  const b = { ...a, retained_segment: { start: 20, end: 25 } }
  assert.deepEqual(liveFrame(a, b, 0.5).retained_segment, { start: 15, end: 20 })
})
test('a cut takes its piece off at once, and the end moves on only from the blade', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1)
  const at = (tip, retained_segment) => ({
    ...base,
    tips: base.tips.map((t, g) => (g === base.gate ? tip : t)),
    retained_segment,
  })
  const half = liveFrame(at(30, null), at(8, { start: 10, end: 30 }), 0.5)
  assert.equal(half.tips[base.gate], 9)
})
test('a filament about to be cut is whole and its end as it was until the blade is down, then square at the blade', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1)
  const at = (tip, retained_segment, shape) => ({
    ...base,
    tips: base.tips.map((t, g) => (g === base.gate ? tip : t)),
    tip_shapes: base.tips.map(() => shape),
    retained_segment,
  })
  const [before, after] = [at(30, null, 'cone'), at(8, { start: 10, end: 30 }, 'square')]
  const whole = liveFrame(before, after, 0, false)
  assert.deepEqual([whole.tips[base.gate], whole.retained_segment, whole.tip_shapes[base.gate]], [30, null, 'cone'])
  const cut = liveFrame(before, after, 0)
  assert.deepEqual([cut.tips[base.gate], cut.tip_shapes[base.gate]], [10, 'square'])
})
test('the filament that follows a cut fragment pushes it on ahead of its end', () => {
  const r = new LiveState(),
    before = r.accept(status(), 1),
    nozzle = before.layout.nozzle
  const sensors = { mmu_entry: true, encoder: true, extruder: true, toolhead: false }
  r.accept({ mmu: { filament_pos: 3, filament_direction: 1, filament_cut_fragment: 65, filament_position_live: 0 } }, 2)
  const gears = r.accept({ mmu: { filament_pos: 6, sensors, filament_position_live: 100 } }, 3)
  const on = r.accept({ mmu: { filament_position_live: 120 } }, 4)
  const tip = on.tips[on.gate]
  assert.ok(tip > gears.retained_segment.start)
  assert.deepEqual([on.retained_segment.start, on.retained_segment.end], [tip, nozzle])
})
test('a fragment is not moved until the end that pushes it has reached it', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1)
  const at = (tip, start) => ({
    ...base,
    tips: base.tips.map((t, g) => (g === base.gate ? tip : t)),
    retained_segment: { start, end: start + 5 },
  })
  const a = at(5, 10),
    b = at(20, 20)
  assert.deepEqual(liveFrame(a, b, 1 / 3).retained_segment, { start: 10, end: 15 })
  assert.deepEqual(liveFrame(a, b, 2 / 3).retained_segment, { start: 15, end: 20 })
})
test('an end that pushed its fragment further than it finishes is drawn going that far and coming back', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1)
  const at = (tip, start) => ({
    ...base,
    tips: base.tips.map((t, g) => (g === base.gate ? tip : t)),
    retained_segment: { start, end: start + 5 },
  })
  const a = at(10, 10),
    b = at(12, 16),
    peak = liveFrame(a, b, 0.6)
  assert.equal(peak.tips[base.gate], 16)
  assert.deepEqual(peak.retained_segment, { start: 16, end: 21 })
  assert.deepEqual(liveFrame(a, b, 0.3).retained_segment, { start: 13, end: 18 })
  assert.equal(liveFrame(a, b, 0.8).tips[base.gate], 14)
})
test('a purge begun as the end was still closing on the nozzle comes out only once it gets there', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1),
    nozzle = base.layout.nozzle
  const at = (back, extruded_mm) => ({
    ...base,
    extruded_mm,
    tips: base.tips.map((t, g) => (g === base.gate ? nozzle - back : t)),
    retained_segment: { start: nozzle - back, end: nozzle - back + 5 },
  })
  const a = at(12, 2),
    b = at(7, 2.5)
  assert.equal(liveFrame(a, b, 0.5).extruded_mm, 2)
  assert.ok(liveFrame(a, b, 0.95).extruded_mm > 2)
})
test('the end of a purge pushes out the last of a fragment before the retraction that follows it', () => {
  const r = new LiveState(),
    base = r.accept(status(), 1),
    nozzle = base.layout.nozzle
  const a = {
    ...base,
    extruded_mm: 8.6,
    purge_base_mm: 2,
    retained_segment: { start: nozzle - 0.4, end: nozzle },
  }
  const b = { ...a, extruded_mm: 9, purge_base_mm: 9, retained_segment: null }
  assert.ok(liveFrame(a, b, 0.1).retained_segment.start > nozzle - 0.4)
  assert.equal(liveFrame(a, b, 0.5).retained_segment, null)
})
test('a tip keeps its shape until the step that changes it begins to move', () => {
  const r = new LiveState(),
    a = r.accept(status(), 1)
  const b = { ...r.accept({ mmu: { filament_position_live: 1 } }, 2), tip_shapes: a.tip_shapes.map(() => 'square') }
  assert.equal(liveFrame(a, b, 0).tip_shapes[a.gate], a.tip_shapes[a.gate])
  assert.equal(liveFrame(a, b, 0.5).tip_shapes[a.gate], 'square')
})

test('proportional position remains authoritative with released gears', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const s = r.accept({ mmu: { filament_pos: 6 }, 'unit0:filament_proportional': { value: 0.6 } }, 2)
  const d = s.devices['unit0:buffer']
  assert.equal(d.displacement, d.maximum / 2 + (0.6 * d.range) / 2)
  assert.equal(d.excess, 0)
})

test('a gate change slides to the new gate as the telemetry view does, and a late frame still draws the result', async () => {
  const { liveDuration, liveProgress } = await import('./live-state.ts')
  const a = { unit: 'unit0', gate: 7, tips: [], devices: {}, motors: {} },
    b = { unit: 'unit1', gate: 9, tips: [], devices: {}, motors: {} }
  assert.ok(liveDuration(a, b) > liveDuration(a, { ...a }))
  const half = liveFrame(a, b, 0.5)
  assert.equal(half.gate_focus, 8)
  assert.equal(half.gate_from, 7)
  assert.equal(half.gate_to, 9)
  assert.equal(liveFrame(a, b, 1), b)
  assert.deepEqual(liveProgress(1000, 350, false), { fraction: 1, draw: true, settled: true })
  assert.equal(liveProgress(1000, 350, true).draw, false)
})
test('configuration read at startup is kept when a status update arrived first', () => {
  const { configfile, ...objects } = status(),
    r = new LiveState()
  assert.equal(r.accept(objects, 5), null)
  r.seed({ configfile })
  assert.equal(r.accept({ mmu: { gate: 1 } }, 5).gate, 1)
})
test('the snapshot carries the filament position Happy Hare reports, for the heading', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  assert.equal(r.accept({ mmu: { filament_position_live: 715 } }, 2).filament_position_live, 715)
})
test('the mmu subscription asks for every field except the encoder, which has its own object', () => {
  assert.deepEqual(liveMmuFields({ gate: 1, encoder: { encoder_pos: 1 }, operation: '' }), ['gate', 'operation'])
})
test('a loaded filament parked with a retraction is drawn back from the melt it left in the nozzle', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const loaded = {
    mmu: { filament_pos: 10, sensors: { mmu_entry: true, encoder: false, extruder: true, toolhead: true } },
  }
  const full = r.accept(loaded, 2),
    melt = full.layout.nozzle - full.filament.residual_mm // Not purged: it stops at the melt
  assert.equal(full.tips[full.gate], melt)
  const parked = r.accept({ 'gcode_macro _MMU_PARK': { retracted_length: 4 } }, 3)
  assert.equal(parked.tips[parked.gate], parked.layout.nozzle - parked.filament.residual_mm - 4)
  assert.equal(parked.tip_shapes[parked.gate], 'cone')
  assert.equal(parked.filament.retracted_length, 4)
  assert.equal(r.accept({ 'gcode_macro _MMU_PARK': { retracted_length: 0 } }, 4).tips[parked.gate], melt)
})
test('a purge is counted from the live position, else from the suggested volume, and falls when the filament leaves', () => {
  const area = Math.PI * (1.75 / 2) ** 2,
    start = { extruded: 0, base: 0, start: 0, active: false, from: 0, amount: 0, position: null, origin: null }
  const run = (steps) => steps.reduce((all, step) => [...all, purged(all.at(-1), step)], [start]).slice(1)
  // The extruder is not the stepper followed: the volume is taken from the second update of the purge
  const told = run([
    { action: 'Idle', filament_pos: 10 },
    { action: 'Purging', filament_pos: 10, toolchange_purge_volume: 20 * area },
    { action: 'Purging', filament_pos: 10, toolchange_purge_volume: 20 * area },
    { action: 'Idle', filament_pos: 10, toolchange_purge_volume: 0 },
    { action: 'Unloading', filament_pos: 9 },
  ])
  assert.deepEqual(
    told.map((p) => [Math.round(p.extruded), Math.round(p.base)]),
    [
      [0, 0],
      [0, 0],
      [20, 0],
      [20, 0],
      [20, 20],
    ],
  )
  // The live position moves: it is counted as it happens, and nothing is added at the end
  // and a suggestion larger than what was seen to move is not made up
  // a suggestion larger than what was seen to move is not made up, and priming again after a retraction adds nothing
  const seen = run([
    { action: 'Idle', filament_pos: 10, filament_position_live: 100 },
    { action: 'Purging', filament_pos: 10, toolchange_purge_volume: 40 * area, filament_position_live: 104 },
    { action: 'Purging', filament_pos: 10, filament_position_live: 112 },
    { action: 'Purging', filament_pos: 10, filament_position_live: 110 },
    { action: 'Purging', filament_pos: 10, filament_position_live: 125 },
    { action: 'Idle', filament_pos: 10, filament_position_live: 127 },
    { action: 'Idle', filament_pos: 10, filament_position_live: 130 },
  ])
  assert.deepEqual(
    seen.map((p) => Math.round(p.extruded)),
    [0, 0, 8, 8, 21, 23, 23],
  )
  // A live position that has yet to move, as while the toolhead travels to where it purges, is waited for
  const waited = run([
    { action: 'Purging', filament_pos: 10, toolchange_purge_volume: 40 * area, filament_position_live: 100 },
    { action: 'Purging', filament_pos: 10, filament_position_live: 100 },
    { action: 'Purging', filament_pos: 10, filament_position_live: 106 },
    { action: 'Idle', filament_pos: 10, filament_position_live: 106 },
  ])
  assert.deepEqual(
    waited.map((p) => Math.round(p.extruded)),
    [0, 0, 6, 6],
  )
  const at = (extruded_mm, purge_base_mm = 0) => ({
    unit: 'u',
    gate: 0,
    tips: [750],
    devices: {},
    extruded_mm,
    purge_base_mm,
  })
  assert.equal(liveDuration(at(0), at(5), 250), 2000)
})
test('a purge whose first and last movement fall between updates is still counted in full', () => {
  const start = {
    extruded: 0,
    base: 0,
    start: 0,
    active: false,
    from: 0,
    amount: 0,
    position: null,
    commanded: null,
    origin: null,
  }
  const at = (action, filament_position, filament_position_live) => ({
    action,
    filament_pos: 10,
    filament_position,
    filament_position_live,
  })
  // The load was commanded to end at 100; the purge of 7 has begun by its first update and has parked by its last
  const steps = [
    [at('Loading Ext', 100, 98), 0],
    [at('Purging', 100.3, 100.3), 0],
    [at('Purging', 106.6, 106.6), 0],
    [at('Idle', 105, 105), 2],
  ]
  const run = steps.reduce((all, step) => [...all, purged(all.at(-1), ...step)], [start]).slice(1)
  assert.deepEqual(
    run.map((p) => p.extruded),
    [0, 0.3, 6.6, 7],
  )
})
test('a park retraction reported an update after the purge ended is still added back', () => {
  const at = (action, position) => ({
    action,
    filament_pos: 10,
    filament_position: position,
    filament_position_live: position,
  })
  const steps = [
    [at('Loading Ext', 100), 0],
    [at('Purging', 100.3), 0],
    [at('Purging', 106.6), 0],
    [at('Loading', 105), 0],
    [at('Idle', 105), 2],
  ]
  const start = { extruded: 0, base: 0, start: 0, active: false, from: 0, amount: 0, position: null, commanded: null }
  const run = steps.reduce((all, step) => [...all, purged(all.at(-1), ...step)], [{ ...start, origin: null }]).slice(1)
  assert.deepEqual(
    run.map((p) => p.extruded),
    [0, 0.3, 6.6, 6.6, 7],
  )
})
test('Happy Hare naming the loaded filament as what remains marks it purged through, and the colour that was there is kept for the fade', () => {
  const start = {
    extruded: 0,
    base: 0,
    start: 0,
    active: false,
    from: 0,
    amount: 0,
    position: null,
    commanded: null,
    origin: null,
    old: null,
    loaded: null,
    fragment: 0,
  }
  const at = (action, filament_pos, filament_position_live) => ({
    action,
    filament_pos,
    filament_position: filament_position_live,
    filament_position_live,
  })
  // A short purge is counted as it was, not as a nozzle's worth, and the colour follows what Happy Hare reports
  const steps = [
    [at('Loading Ext', 8, 98), 'aa0000'],
    [at('Purging', 10, 100.5), 'aa0000'],
    [at('Purging', 10, 102), 'aa0000'],
    [at('Idle', 10, 102), '00bb00'],
    [at('Unloading', 9, 60), '00bb00'],
  ]
  const run = steps
    .reduce((all, [step, remaining]) => [...all, purged(all.at(-1), step, 0, remaining, 0, '00bb00')], [start])
    .slice(1)
  assert.deepEqual(
    run.map((p) => [p.extruded, p.old, Boolean(p.flushed)]),
    [
      [0, 'aa0000', false],
      [2.5, 'aa0000', false],
      [4, 'aa0000', false],
      [4, 'aa0000', true],
      [4, '00bb00', false],
    ],
  )
})
test('a purge Happy Hare reports through has reached the outlet, however much of it was counted', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const sensors = { mmu_entry: true, encoder: false, extruder: true, toolhead: true }
  const at = (mm) => ({ filament_position: mm, filament_position_live: mm })
  const purging = r.accept(
    { mmu: { filament_pos: 10, action: 'Purging', filament_remaining_color: 'aa0000', sensors, ...at(100) } },
    2,
  )
  const short = r.accept({ mmu: at(100 + purging.filament.residual_mm / 2) }, 3)
  assert.equal(short.purge_transition.nozzle_arrival_mm, undefined)
  const through = r.accept({ mmu: { action: 'Idle', filament_remaining_color: purging.filament.incoming_color } }, 4)
  assert.equal(through.purge_transition.nozzle_arrival_mm, through.extruded_mm)
})
test('the nozzle keeps the colour that was in it until the purge, and the pile falls at the park retraction, even one reported as the purge ends', () => {
  const area = Math.PI * (1.75 / 2) ** 2,
    start = {
      extruded: 0,
      base: 0,
      start: 0,
      active: false,
      from: 0,
      amount: 0,
      position: null,
      origin: null,
      old: null,
      loaded: null,
    }
  const steps = [
    [{ action: 'Loading Ext', filament_pos: 8 }, 2, 'aa0000'],
    [{ action: 'Purging', filament_pos: 10, toolchange_purge_volume: 20 * area }, 0, '00bb00'],
    [{ action: 'Purging', filament_pos: 10 }, 0, '00bb00'],
    [{ action: 'Idle', filament_pos: 10 }, 2, '00bb00'],
    [{ action: 'Unloading', filament_pos: 9 }, 2, '00bb00'],
  ]
  const run = steps.reduce((all, step) => [...all, purged(all.at(-1), ...step)], [start]).slice(1)
  assert.deepEqual(
    run.map((p) => [p.old, Math.round(p.extruded), Math.round(p.base)]),
    [
      ['aa0000', 0, 0],
      ['aa0000', 0, 0],
      ['aa0000', 20, 0],
      ['aa0000', 20, 20],
      ['00bb00', 20, 20],
    ],
  )
})
test('a cut fragment left in the extruder stops the loaded filament short, and the purge pushes it out', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const cut = r.accept({ mmu: { filament_cut_fragment: 5 } }, 2),
    nozzle = cut.layout.nozzle,
    residual = cut.filament.residual_mm,
    area = Math.PI * (1.75 / 2) ** 2
  assert.deepEqual([cut.retained_segment.start, cut.retained_segment.end], [nozzle - residual - 5, nozzle - residual])
  // Happy Hare forgets the fragment once the filament is loaded, before the purge that pushes it out
  const loaded = r.accept(
    {
      mmu: {
        filament_pos: 10,
        action: 'Purging',
        filament_cut_fragment: 0,
        toolchange_purge_volume: (5 + residual) * area,
        sensors: { mmu_entry: true, encoder: false, extruder: true, toolhead: true },
      },
    },
    3,
  )
  assert.equal(loaded.tips[loaded.gate], nozzle - residual - 5)
  assert.deepEqual(
    [loaded.retained_segment.start, loaded.retained_segment.end],
    [nozzle - residual - 5, nozzle - residual],
  )
  const purged = r.accept({ mmu: { action: 'Purging' } }, 4)
  assert.equal(purged.tips[purged.gate], nozzle)
  assert.equal(purged.retained_segment, null)
  const half = liveFrame(loaded, purged, 0.5)
  assert.equal(half.tips[half.gate], nozzle - (residual + 5) / 2)
  assert.deepEqual([half.retained_segment.start, half.retained_segment.end], [half.tips[half.gate], nozzle])
})
test('a cut fragment Happy Hare forgets as the next filament reaches it is still there to be pushed out', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const cut = r.accept({ mmu: { filament_cut_fragment: 5 } }, 2)
  const reached = r.accept({ mmu: { filament_pos: 6, filament_direction: 1, filament_cut_fragment: 0 } }, 3)
  assert.deepEqual(reached.retained_segment, cut.retained_segment)
})
test('a sprung buffer stays at its end while its switch is set, and is at the switch once homed off it', () => {
  const r = new LiveState()
  r.accept(status('boxturtle-eject'), 1)
  const sensors = { mmu_entry: true, filament_tension: true, filament_compression: false, extruder: false }
  const buffer = (s) => s.devices['unit0:buffer']
  const fed = buffer(r.accept({ mmu: { filament_pos: 3, sensors } }, 2))
  assert.equal(fed.travel, 0)
  const homing = { endstops: ['unit0:filament_tension'], triggered: false }
  const off = r.accept({ mmu: { filament_pos: 6, homing, sensors: { ...sensors, filament_tension: false } } }, 3)
  assert.equal(buffer(off).travel, (fed.maximum - fed.range) / 2)
  assert.equal(buffer(r.accept({ mmu: { homing: null } }, 4)).travel, fed.maximum / 2)
})
test('a sprung buffer with no switch at its sprung end is there while the filament is free of the extruder', () => {
  const r = new LiveState()
  r.accept(status('boxturtle-eject'), 1)
  const sensors = { mmu_entry: true, filament_tension: null, filament_compression: false, extruder: false }
  assert.equal(r.accept({ mmu: { filament_pos: 3, sensors } }, 2).devices['unit0:buffer'].travel, 0)
})
test('a cut fragment lies where the pushback left it, as telemetry shows it, until the next filament pushes it to the melt', () => {
  const r = new LiveState(),
    before = r.accept(status(), 1),
    nozzle = before.layout.nozzle,
    residual = before.filament.residual_mm
  const macro = before.configuration.parameters[before.units.indexOf(before.unit)].form_tip_macro.trim().split(/\s+/)[0]
  const cut = r.accept(
    {
      mmu: { filament_pos: 3, filament_cut_fragment: 5 },
      [`gcode_macro ${macro}_VARS`]: { blade_pos: 38.5, pushback_length: 15, retract_length: 28.5 },
    },
    2,
  )
  assert.deepEqual([cut.retained_segment.start, cut.retained_segment.end], [nozzle - 38.5 + 15, nozzle - 38.5 + 20])
  const loaded = r.accept(
    {
      mmu: {
        filament_pos: 10,
        action: 'Purging',
        filament_cut_fragment: 0,
        sensors: { mmu_entry: true, encoder: false, extruder: true, toolhead: true },
      },
    },
    3,
  )
  assert.deepEqual(
    [loaded.retained_segment.start, loaded.retained_segment.end],
    [nozzle - residual - 5, nozzle - residual],
  )
})
test('a filament purged only through the melt leaves the outlet what it was when it retracts, as telemetry draws it', () => {
  const r = new LiveState(),
    before = r.accept(status(), 1)
  r.accept({ mmu: { gate_color: before.gate_colors.map(() => '00bb00') } }, 1)
  const started = r.accept(
    {
      mmu: {
        filament_pos: 10,
        action: 'Purging',
        toolchange_purge_volume: before.filament.residual_mm * Math.PI * (1.75 / 2) ** 2,
        sensors: { mmu_entry: true, encoder: false, extruder: true, toolhead: true },
      },
    },
    2,
  )
  const purging = r.accept({ mmu: { action: 'Purging' } }, 3)
  // Until the filament being pushed through has got there, the outlet is not drawn as reached
  assert.equal(liveFrame(started, purging, 0.5).purge_transition.nozzle_arrival_mm, undefined)
  assert.equal(liveFrame(started, purging, 1).purge_transition.nozzle_arrival_mm, purging.extruded_mm)
  const parked = r.accept({ mmu: { action: 'Idle' }, 'gcode_macro _MMU_PARK': { retracted_length: 4 } }, 4)
  assert.notEqual(before.nozzle_outlet_color, '00bb00')
  assert.equal(parked.nozzle_color, '00bb00')
  assert.equal(parked.nozzle_outlet_color, before.nozzle_outlet_color)
  assert.equal(liveFrame(purging, parked, 0.5).nozzle_outlet_color, before.nozzle_outlet_color)
  // Unloaded, the outlet still holds it; another filament chosen, it is what the melt was
  const unloaded = r.accept({ mmu: { filament_pos: 0, action: 'Idle' } }, 5)
  assert.equal(unloaded.nozzle_outlet_color, before.nozzle_outlet_color)
  assert.equal(parked.purge_transition.nozzle_arrival_mm, parked.extruded_mm) // The outlet's fade is drawn from here
})
test('an eject and a preload play in the live view as they do from telemetry, and a gate marked empty just switches', async () => {
  const { EJECT_TAIL_MS, EJECT_WITHDRAW_MS, PRELOAD_FADE_MS, PRELOAD_FEED_MS } = await import('./filament-motion.ts'),
    { liveSteady } = await import('./live-state.ts')
  const at = (status, percent, homing = null) => ({
    unit: 'u',
    gate: 1,
    filament_pos: 0,
    tips: [0, 0],
    devices: {},
    motors: {},
    homing,
    gate_status: status,
    spool_percentages: percent,
    gate_colors: ['aa0000', '00bb00'],
  })
  const homing = { endstops: ['mmu_entry_0'], triggered: false }
  const full = at([1, 1], [80, 60], homing),
    ejected = at([0, 1], [null, 60], homing),
    marked = at([0, 1], [80, 60])
  // The same change with nothing moving is the gate map edited by hand: it just switches
  assert.equal(liveDuration(at([1, 1], [80, 60]), at([0, 1], [null, 60]), 250), 300)
  assert.equal(liveFrame(at([0, 1], [null, 60]), at([1, 1], [80, 60]), 0.5).gate_eject, undefined)
  assert.equal(liveDuration(full, ejected, 250), EJECT_TAIL_MS)
  assert.equal(liveSteady(full, ejected), false)
  const frame = liveFrame(full, ejected, EJECT_WITHDRAW_MS / 2 / EJECT_TAIL_MS)
  assert.equal(frame.gate_status[0], 1)
  assert.deepEqual(frame.gate_eject, { gate: 0, withdraw: 0.5, fade: 0 })
  assert.equal(liveFrame(full, ejected, 1), ejected)
  // Back again: drawn on the new state, the spool fading in before the filament comes up
  assert.equal(liveDuration(ejected, full, 250), PRELOAD_FADE_MS + PRELOAD_FEED_MS)
  const back = liveFrame(ejected, full, 0.1)
  assert.equal(back.gate_status[0], 1)
  assert.equal(back.gate_eject.withdraw, 1)
  assert.ok(back.gate_eject.fade > 0 && back.gate_eject.fade < 1)
  // Marked empty, its spool's weight kept
  assert.equal(liveDuration(full, marked, 250), 300)
  assert.equal(liveFrame(full, marked, 0.5).gate_eject, undefined)
  assert.equal(liveFrame(full, marked, 0.5).gate_status[0], 0)
})
test('a unit with a cutter starts every gate with a cut tip, until a filament has been to the nozzle', () => {
  const shapes = (cutter) => {
    const o = status()
    if (cutter)
      o.configfile.settings['gcode_macro _mmu_sequence_vars'] = {
        variable_user_post_unload_extension: "'SERVO_CUTTER_ACTION'",
      }
    const r = new LiveState(),
      first = r.accept(o, 1),
      loaded = r.accept({ mmu: { filament_pos: 10 } }, 2),
      back = r.accept({ mmu: { filament_pos: 4 } }, 3)
    return [
      new Set(first.tip_shapes).size === 1 && first.tip_shapes[0],
      loaded.tip_shapes[loaded.gate],
      back.tip_shapes[back.gate],
    ]
  }
  // Loaded, it is still the cut end: the tip is formed as it leaves
  assert.deepEqual(shapes(true), ['square', 'square', 'cone'])
  assert.deepEqual(shapes(false), ['cone', 'cone', 'cone'])
})
test('the blade position of a cutter at the MMU is the macro variable as it is now, else as configured', async () => {
  const { liveMachine } = await import('./live-config.ts')
  const o = status()
  o.configfile.settings['gcode_macro _mmu_sequence_vars'] = {
    variable_user_post_unload_extension: "'SERVO_CUTTER_ACTION'",
  }
  o.configfile.settings['gcode_macro _mmu_servo_cutter_vars'] = { variable_blade_pos: '35' }
  assert.equal(liveMachine(o).mmu_cutter.blade_pos, 35)
  o['gcode_macro _MMU_SERVO_CUTTER_VARS'] = { blade_pos: 42, cut_length: 10 }
  assert.equal(liveMachine(o).mmu_cutter.blade_pos, 42)
  assert.equal(liveMachine(o).mmu_cutter.cut_length, 10)
})
test('a purge that begins as the tip arrives comes out only once the tip has reached what the nozzle holds', () => {
  const at = (tip, extruded_mm) => ({
    unit: 'u',
    gate: 0,
    filament_pos: 10,
    tips: [tip],
    devices: {},
    motors: {},
    extruded_mm,
    layout: { nozzle: 805 },
  })
  const arriving = at(799, 2),
    purging = at(803.4, 2.4)
  // 4mm to the residual, then 0.4mm pushed out
  assert.equal(liveFrame(arriving, purging, 0.5).extruded_mm, 2)
  assert.ok(Math.abs(liveFrame(arriving, purging, 4 / 4.4).extruded_mm - 2) < 1e-9)
  assert.ok(Math.abs(liveFrame(arriving, purging, 4.2 / 4.4).extruded_mm - 2.2) < 1e-9)
  assert.ok(Math.abs(liveFrame(at(803.4, 2.4), at(804, 3), 0.5).extruded_mm - 2.7) < 1e-9)
})
test('a parked filament moved by hand is where it was left when its gate is selected again', () => {
  const r = new LiveState(),
    first = status()
  Object.assign(first.mmu, { action: 'Idle', filament_position: 0, gate_status: [1, 1, 1, 1, 1] })
  let time = 1
  const update = (mmu) => r.accept({ mmu }, time++)
  const parked = r.accept(first, time++).tips[0]
  assert.equal(update({ filament_position: -30 }).tips[0], parked - 30)
  update({ gate: 1, tool: 1 })
  update({ filament_position: -50 })
  assert.equal(update({ gate: 0, tool: 0 }).tips[0], parked - 30)
  assert.equal(update({ filament_position: -40 }).tips[0], parked - 20)
  // A gate that has been emptied since is not
  update({ gate: 1, tool: 1 })
  update({ gate_status: [0, 1, 1, 1, 1] })
  update({ gate_status: [1, 1, 1, 1, 1] })
  assert.equal(update({ gate: 0, tool: 0 }).tips[0], parked)
})
test('a gate left before its filament was seen to park shows the park finish, then changes gate', async () => {
  const { duration } = await import('./playback-timing.ts')
  const at = (gate, tips) => ({
    unit: 'u',
    gate,
    filament_pos: gate ? 0 : 2,
    tips,
    devices: {},
    motors: {},
    gate_status: [1, 1],
    gate_colors: ['aa0000', '00bb00'],
  })
  const leaving = at(0, [9, -3]),
    arrived = at(1, [-3, -3])
  const change = duration({ kind: 'gate_changed', before: leaving, state: arrived }),
    total = change + 300
  assert.equal(liveDuration(leaving, arrived, 250), total)
  const parking = liveFrame(leaving, arrived, 150 / total)
  assert.equal(parking.gate, 0)
  assert.equal(parking.tips[0], 3)
  assert.equal(parking.gate_slide, undefined)
  const sliding = liveFrame(leaving, arrived, (300 + change * 0.4) / total)
  assert.equal(sliding.gate, 0)
  assert.equal(sliding.tips[0], -3)
  assert.ok(sliding.gate_slide > 0)
  assert.equal(liveDuration(at(0, [-3, -3]), arrived, 250), change)
})
test('a gate ejected and then left plays the eject in full before the gate changes', async () => {
  const { EJECT_TAIL_MS, EJECT_WITHDRAW_MS } = await import('./filament-motion.ts'),
    { duration } = await import('./playback-timing.ts')
  const at = (gate, status, percent) => ({
    unit: 'u',
    gate,
    filament_pos: 0,
    tips: [0, 0],
    devices: {},
    motors: {},
    homing: { endstops: ['mmu_entry_0'], triggered: false },
    gate_status: status,
    spool_percentages: percent,
    gate_colors: ['aa0000', '00bb00'],
  })
  const full = at(0, [1, 1], [80, 60]),
    left = at(1, [0, 1], [null, 60])
  const change = duration({ kind: 'gate_changed', before: full, state: left }),
    total = change + EJECT_TAIL_MS
  assert.equal(liveDuration(full, left, 250), total)
  const frame = liveFrame(full, left, EJECT_WITHDRAW_MS / 2 / total)
  assert.equal(frame.gate, 0)
  assert.deepEqual(frame.gate_eject, { gate: 0, withdraw: 0.5, fade: 0 })
  const after = liveFrame(full, left, (EJECT_TAIL_MS + change / 2) / total)
  assert.equal(after.gate_eject, undefined)
  assert.equal(after.gate_status[0], 0)
})
test('a gate change between units plays in the live view as it does from telemetry', async () => {
  const { playbackFrame, duration } = await import('./playback-timing.ts')
  const at = (unit, gate) => ({
    unit,
    gate,
    filament_pos: 0,
    tips: [0, 0],
    devices: {},
    motors: {},
    gate_status: [1, 1],
    gate_colors: ['aa0000', '00bb00'],
  })
  const from = at('a', 0),
    to = at('b', 1),
    event = { kind: 'gate_changed', before: from, state: to },
    ms = duration(event)
  assert.equal(liveDuration(from, to, 250), ms)
  for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9])
    assert.deepEqual(liveFrame(from, to, fraction), playbackFrame(event, fraction * ms, ms).state)
  assert.equal(liveFrame(from, to, 0.5).gate_full_opacity, 0) // The Bowden is faded out while the rack slides
})
test('a gate on another unit is shown on that unit before Happy Hare reports the unit itself', async () => {
  const { liveObjects } = await import('./live-fixture.mjs')
  const live = new LiveState(),
    first = live.accept(liveObjects('ercf-vvd'), 1)
  const other = first.unit_layouts.find((layout) => layout.name !== first.unit)
  const moved = live.accept({ mmu: { gate: other.gates[0] } }, 2)
  assert.equal(moved.unit, other.name)
})
test('a bypass filament cut in the toolhead leaves its fragment at the blade, and pushes it on', async () => {
  const { liveObjects } = await import('./live-fixture.mjs')
  const objects = liveObjects('ercf-vvd')
  objects.configfile.settings.mmu_parameters = { form_tip_macro: '_MMU_CUT_TIP' }
  objects['gcode_macro _MMU_CUT_TIP_VARS'] = {
    blade_pos: 37.5,
    retract_length: 32.5,
    pushback_length: 15,
    rip_length: 1,
    pin_loc_compressed_xy: [0.5, 250],
  }
  const live = new LiveState()
  live.accept(objects, 1)
  live.accept({ mmu: { gate: -2, sensors: {} } }, 2)
  const step = (position, head, extra = {}) => {
    const s = live.accept(
      {
        mmu: { filament_position: position, filament_position_live: position, ...extra },
        toolhead: { position: head },
      },
      live.eventtime + 1,
    )
    const from = (at) => s.layout.nozzle - at
    return [from(s.tips[s.gate]), s.retained_segment && [from(s.retained_segment.start), from(s.retained_segment.end)]]
  }
  step(83.1, [175, 175, 10, 0], { filament_pos: 10, filament_direction: 1 })
  const cutting = { filament_pos: 9, action: 'Cutting Tip', filament_direction: -1 }
  assert.deepEqual(step(-28.5, [175, 175, 10, -28.5], cutting), [30.5, null])
  assert.deepEqual(step(-29.5, [0.5, 250, 10, -29.5]), [38.5, [37.5, 30.5]])
  assert.deepEqual(step(-14.5, [49, 250, 10, -14.5]), [23.5, [23.5, 16.5]])
})
test('leaving the bypass, the toolhead sensors are clear before the next gate is selected', () => {
  const r = new LiveState()
  r.accept(status(), 1)
  const bypass = r.accept({ mmu: { gate: -2, sensors: { extruder: true, toolhead: false } } }, 2)
  const selecting = r.accept({ mmu: { gate: 1, action: 'Selecting' } }, 3)
  const extruder = (s) => Object.entries(s.sensors).find(([name]) => name.endsWith(':extruder'))[1].state
  assert.deepEqual(
    [extruder(bypass), extruder(liveFrame(bypass, selecting, 0)), extruder(selecting)],
    [true, false, false],
  )
  assert.equal(extruder(r.accept({ mmu: { action: 'Idle' } }, 4)), true) // As reported once the selection is done
})
test("the reported position reaches an update's value as its frame does", () => {
  const at = (tip, filament_position_live) => ({
    unit: 'u',
    gate: 0,
    tips: [tip],
    devices: {},
    motors: {},
    filament_position_live,
  })
  assert.equal(liveFrame(at(0, 100), at(0, 120), 0).filament_position_live, 100)
  assert.equal(liveFrame(at(0, 100), at(0, 120), 0.5).filament_position_live, 110)
  assert.equal(liveFrame(at(0, 100), at(0, 120), 1).filament_position_live, 120)
  assert.equal(liveFrame(at(0, null), at(0, 140), 0.5).filament_position_live, 140)
  assert.equal(liveFrame(at(0, 786), at(0, 0), 0.5).filament_position_live, 0) // Re-set, not travelled
  assert.equal(liveFrame(at(0, 100), at(80, 180), 0.5).filament_position_live, 140)
})

test("the Live view takes a translucent filament's alpha from the colour Happy Hare reports", () => {
  const r = new LiveState(),
    before = r.accept(status(), 1)
  const colours = before.gate_colors.map((_, gate) => (gate === 0 ? 'ff000080' : gate === 1 ? '0000cc' : '00bb00'))
  const after = r.accept({ mmu: { gate_color: colours, gate_color_rgb: null } }, 2)
  assert.deepEqual(after.gate_color_alpha.slice(0, 3), ['80', '', ''])
  assert.equal(after.gate_colors[0], 'ff0000')
})
