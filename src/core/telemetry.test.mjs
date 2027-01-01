/*
 * Happy Hare Console
 * Tests: telemetry
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for telemetry.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { TelemetryReplay, parseTelemetry, applyDelta } from './telemetry.ts'
import { spoolPercentage } from './scene-state.ts'
import { positionLabel } from './util.ts'
import { pathShown } from './toolhead-map.ts'
import {
  EJECT_TAIL_MS,
  EJECT_WITHDRAW_MS,
  EJECT_FADE_MS,
  gateEject,
  interpolate,
  constrainFilament,
} from './filament-motion.ts'
import { orderedSteps, visibleSteps, annotatedStep, timelineMarkers, timelineMarks } from './steps.ts'
import { playbackFrame, duration, paceEject } from './playback-timing.ts'
import { purgeOutletColor } from './purge.ts'
import { selectorNotice, selectorSummary, traceText, toolheadText } from './trace-text.ts'
const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)))
const header = () => structuredClone(fixture('ercf-vvd')[0])
test('spool fill uses known weights, including zero, and rejects unknown weights', () => {
  assert.equal(spoolPercentage(1000, 250), 25)
  assert.equal(spoolPercentage(1000, 0), 0)
  assert.equal(spoolPercentage(1000, 1200), 100)
  for (const pair of [
    [undefined, 100],
    [1000, undefined],
    [-1, 100],
    [0, 0],
    [1000, -1],
    [1000, null],
  ])
    assert.equal(spoolPercentage(...pair), null)
  const h = header(),
    r = new TelemetryReplay()
  h.state.printer.mmu.gate_initial_weight = [1000, 1000, -1]
  h.state.printer.mmu.gate_remaining_weight = [250, 0, -1]
  r.feed(h)
  assert.deepEqual(r.snapshot().spool_percentages.slice(0, 3), [25, 0, null])
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate_remaining_weight'], value: [500, 0, -1] }] })
  assert.equal(r.snapshot().spool_percentages[0], 50)
})
function stream(pos = 10) {
  const h = header()
  h.state.printer.mmu.filament_pos = pos
  h.state.printer.mmu.filament_grip_state = 1
  h.state.printer.mmu.gate_color[0] = 'ff0000'
  for (const u of Object.values(h.state.printer.mmu_machine.units)) {
    u.extruder.filament_remaining_color = '0000ff'
    u.extruder.filament_remaining = 0
  }
  const r = new TelemetryReplay()
  r.feed(h)
  matchPresence(r)
  return r
}
function matchPresence(r) {
  const s = r.snapshot()
  for (const name of s.active_sensors) {
    const sensor = s.sensors[name]
    if (Number.isFinite(sensor.position) && !name.includes('filament_'))
      r.facts.printer.mmu.sensors[name].triggered = s.tips[s.gate] >= sensor.position
  }
}
function event(r, event, fields = {}) {
  r.feed({ sequence: r.sequence + 1, timestamp: r.sequence + 1, event, ...fields })
}
function move(r, d, fields = {}) {
  event(r, 'movement_start', {
    move_id: 1,
    label: 'Test move',
    source: 'move_filament',
    unit: r.facts.printer.mmu.unit,
    gate: 0,
    motor_mode: 'extruder',
    motors: ['extruder'],
    requested_mm: d,
    speed_mm_s: 10,
    homing: false,
    ...fields,
  })
  event(r, 'movement_outcome', { move_id: 1, actual_mm: d, elapsed_s: 0, status: 'submitted', ...fields.outcome })
  return r.events.at(-1)
}
test("the header position is Happy Hare's filament position, followed through a move", () => {
  const r = stream(),
    fields = { position_reference: 'filament_drive', position_mm: 0, outcome: { position_mm: 10 } }
  const e = move(r, 10, fields)
  assert.equal(positionLabel(e.before), 'position 0.0 mm')
  assert.equal(positionLabel(interpolate(e, 0.5)), 'position 5.0 mm')
  assert.equal(positionLabel(e.state), 'position 10.0 mm')
  assert.equal(positionLabel({ filament_position_live: 3.14, filament_position: 9 }), 'position 3.1 mm')
  assert.equal(positionLabel({}), '')
})
test('selector actuator diagnostics never become filament movement', () => {
  const r = stream(),
    before = r.snapshot()
  for (const actuator of ['stepper', 'servo']) {
    event(r, 'selector_movement_start', { move_id: 100, actuator, requested_mm: 100 })
    assert.ok(r.events.at(-1).internal)
    event(r, 'selector_movement_outcome', { move_id: 100, actuator, actual_mm: 100, status: 'completed' })
    assert.equal(r.events.at(-1).kind, 'selector_move')
  }
  const after = r.snapshot()
  assert.deepEqual(after.tips, before.tips)
  assert.equal(after.extruded_mm, before.extruded_mm)
  assert.ok(!r.events.some((e) => e.kind === 'movement'))
  assert.ok(r.events.filter((e) => e.kind === 'selector').every((e) => e.internal))
})
test('a selector start and outcome become one visible step carrying both records', () => {
  const r = stream()
  event(r, 'selector_movement_start', {
    move_id: 7,
    actuator: 'stepper',
    label: 'Positioning selector',
    position_mm: 4.2,
    target_position_mm: 46.2,
  })
  event(r, 'selector_movement_outcome', {
    move_id: 7,
    actuator: 'stepper',
    status: 'submitted',
    position_mm: 46.2,
    elapsed_s: 0.19,
  })
  const step = r.events.at(-1)
  assert.equal(step.kind, 'selector_move')
  assert.equal(step.label, 'Positioning selector')
  assert.equal(step.actuator, 'stepper')
  assert.ok(!step.internal)
  assert.ok(step.before)
  assert.equal(step.telemetry.start.target_position_mm, 46.2)
  assert.equal(step.telemetry.outcome.position_mm, 46.2)
  assert.equal(r.pendingSelectors.size, 0)
})
test('a grip change that settles after a selector move is shown as part of that step', () => {
  const h = header(),
    mmu = h.state.printer.mmu
  mmu.selector = { ...mmu.selector, grip: 'Released', servo: 'Up' }
  for (const u of Object.values(h.state.printer.mmu_machine.units)) u.filament_always_gripped = false
  const r = new TelemetryReplay()
  r.feed(h)
  event(r, 'selector_movement_start', {
    move_id: 5,
    actuator: 'servo',
    label: 'Move selector servo',
    position_angle_deg: 145,
    target_angle_deg: 1,
  })
  event(r, 'selector_movement_outcome', {
    move_id: 5,
    actuator: 'servo',
    status: 'submitted',
    position_angle_deg: 1,
    elapsed_s: 0,
  })
  event(r, 'state_delta', {
    changes: [
      { path: ['printer', 'mmu', 'selector', 'grip'], value: 'Gripped' },
      { path: ['printer', 'mmu', 'selector', 'servo'], value: 'Down' },
    ],
  })
  const steps = visibleSteps(r.events),
    step = steps.at(-1)
  assert.equal(step.kind, 'selector_move') // No separate step for the late status
  assert.equal(step.before.mmu_gripped, false)
  assert.equal(step.state.mmu_gripped, false)
  assert.equal(step.settled_state.mmu_gripped, true)
  assert.equal(interpolate(step, 1).mmu_gripped, true) // The step ends gripped
  assert.equal(interpolate(step, 0).mmu_gripped, false) // Reversing it releases again
  assert.equal(interpolate(step, 0.3).mmu_gripped, false) // The gears change part-way through the step
  assert.equal(interpolate(step, 0.5).mmu_gripped, true)
  assert.equal(duration(step), 650) // Held long enough to be seen when playing on
  assert.equal(duration({ ...step, settled_state: undefined, state: step.before }), 0) // No grip change, no hold
})
test('a recording mode record is internal bookkeeping', () => {
  const r = stream()
  event(r, 'record_mode', { mode: 'toolchange' })
  assert.equal(r.events.at(-1).label, 'Recording toolchange')
  assert.ok(r.events.at(-1).internal)
  assert.equal(visibleSteps(r.events).at(-1).kind, r.events.find((e) => !e.internal).kind)
})
test('where the recording of one toolchange starts and ends is internal bookkeeping', () => {
  const r = stream()
  event(r, 'recording_start', { tool: 1, gate: 1 })
  event(r, 'recording_end', { tool: 1, gate: 1, reason: 'unloaded' })
  assert.deepEqual(
    r.events.slice(-2).map((step) => [step.label, step.internal]),
    [
      ['Recording of one toolchange started', true],
      ['Recording of one toolchange ended: unloaded', true],
    ],
  )
})
test('in a print, a toolchange that ends with a filament loaded is a step saying what is printed with', async () => {
  const { duration, CALLOUT_MS } = await import('./playback-timing.ts')
  const r = stream()
  const mmu = r.facts.printer.mmu
  Object.assign(mmu, { gate: 1, tool: 2, filament_pos: 10 })
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', status: 'completed' })
  assert.equal(r.events.at(-1).label, 'Toolchange ended', 'not in a print')
  assert.equal(r.events.at(-1).internal, true)
  assert.equal(duration(r.events.at(-1)), 0)
  mmu.print_state = 'printing'
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', status: 'completed' })
  const step = r.events.at(-1)
  assert.equal(step.label, 'Printing with T2 (gate 1)')
  assert.ok(!step.internal && step.callout)
  assert.equal(duration(step), CALLOUT_MS, 'held while its box is read')
  mmu.filament_pos = 0
  event(r, 'toolchange_end', { command: 'MMU_UNLOAD', status: 'completed' })
  assert.equal(r.events.at(-1).label, 'Toolchange ended', 'nothing loaded')
  // A print that starts on a loaded filament says its start, then what is printed with: a step each, called out
  mmu.filament_pos = 10
  event(r, 'print_start', { filename: 'cube.gcode' })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'print_state'], value: 'printing' }] })
  assert.deepEqual(
    r.events.slice(-2).map((s) => [s.label, Boolean(s.callout), Boolean(s.printing), Boolean(s.internal)]),
    [
      ['Print started: cube.gcode', true, false, false],
      ['Printing with T2 (gate 1)', true, true, false],
    ],
  )
  // ...once: the updates that follow are bookkeeping again
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'print_state'], value: 'printing' }] })
  assert.equal(r.events.at(-1).internal, true)
  event(r, 'print_end', { print_state: 'complete' })
  assert.ok(r.events.at(-1).callout && !r.events.at(-1).printing)
})
test('what a purge left at the nozzle falls as printing begins', () => {
  const r = stream()
  const mmu = r.facts.printer.mmu
  mmu.print_state = 'printing'
  const purge = move(r, 20, { source: 'mmu_gcode' })
  assert.ok(purge.state.extruded_mm > purge.state.purge_base_mm, 'a pile hangs from the nozzle')
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', status: 'completed' })
  const step = r.events.at(-1)
  assert.ok(step.printing)
  assert.equal(step.state.purge_base_mm, step.state.extruded_mm, 'nothing hangs there once printing')
  // It is seen to fall while the step is played, not gone at once
  assert.ok(playbackFrame(step, duration(step) / 2, duration(step)).state.purge_drop > 0)
  // The next purge starts a pile of its own
  move(r, -2, { source: 'mmu_gcode' })
  const next = move(r, 4, { source: 'mmu_gcode' })
  assert.ok(next.state.extruded_mm > next.state.purge_base_mm)
})
test('each stretch of printing says its gate, tool, toolchange and which use of the gate it is', async () => {
  const { traceParts } = await import('./trace-text.ts')
  const r = stream()
  const mmu = r.facts.printer.mmu
  const said = () => r.events.filter((step) => step.printing).map((step) => traceParts(step).detail)
  Object.assign(mmu, { gate: 0, tool: 0, filament_pos: 10 })
  event(r, 'print_start', { filename: 'cube.gcode' })
  // The sync controller beginning on the filament the print started with is that same stretch
  event(r, 'sync_feedback_reset', { unit: 'unit0', gate: 0, tool: 0, hard: true, columns: [] })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'print_state'], value: 'printing' }] })
  event(r, 'toolchange', { command: 'MMU_CHANGE_TOOL', label: 'MMU_CHANGE_TOOL TOOL=1' })
  Object.assign(mmu, { gate: 1, tool: 1 })
  // Within a toolchange the controller's start is the load's: the toolchange's end says the stretch
  event(r, 'sync_feedback_reset', { unit: 'unit0', gate: 1, tool: 1, hard: true, columns: [] })
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', status: 'completed' })
  // Resumed after a pause: the gate is synced anew, which is another use of it
  event(r, 'sync_feedback_reset', { unit: 'unit0', gate: 1, tool: 1, hard: true, columns: [] })
  // One record is one step: two steps of one sequence number cannot be told apart when stepping through them
  assert.equal(new Set(r.events.map((step) => step.seq)).size, r.events.length)
  assert.deepEqual(said(), [
    'T0 · gate 0 · use 1',
    'T1 · gate 1 · toolchange 1 · use 1',
    'T1 · gate 1 · toolchange 1 · use 2',
  ])
  assert.equal(traceParts(r.events.at(-1)).kind, 'printing')
  // How many toolchanges the print had is said once it has ended
  event(r, 'print_end', { print_state: 'complete' })
  assert.deepEqual(said().slice(1), [
    'T1 · gate 1 · toolchange 1 of 1 · use 1',
    'T1 · gate 1 · toolchange 1 of 1 · use 2',
  ])
  // Outside a print the controller starting is not a stretch of printing
  event(r, 'sync_feedback_reset', { unit: 'unit0', gate: 1, tool: 1, hard: true, columns: [] })
  assert.equal(said().length, 3)
})
test("a print's start and end have a pill of their own in the trace and a mark each on the timeline", async () => {
  const { traceParts } = await import('./trace-text.ts')
  const r = stream()
  event(r, 'print_start', { filename: 'benchy.gcode' })
  event(r, 'toolchange', { command: 'MMU_CHANGE_TOOL', label: 'MMU_CHANGE_TOOL TOOL=1' })
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', status: 'completed' })
  event(r, 'print_end', { print_state: 'complete' })
  const steps = visibleSteps(r.events)
  assert.deepEqual(
    steps.filter((step) => step.print).map((step) => [traceParts(step).kind, traceParts(step).type]),
    [
      ['print', 'print start'],
      ['print', 'print end'],
    ],
  )
  assert.deepEqual(
    timelineMarks(steps).map((mark) => [mark.kind ?? 'toolchange', mark.label]),
    [
      ['print', ''],
      ['toolchange', 'T1'],
      ['print', ''],
    ],
  )
})
test("a print's start and end are steps of their own, named for the file and how it ended", () => {
  const r = stream()
  event(r, 'print_start', { filename: 'benchy.gcode' })
  event(r, 'print_start', { filename: '' })
  event(r, 'print_end', { print_state: 'complete' })
  assert.deepEqual(
    r.events.slice(-3).map((step) => [step.label, Boolean(step.internal)]),
    [
      ['Print started: benchy.gcode', false],
      ['Print started', false],
      ['Print ended: complete', false],
    ],
  )
})
test('a change to and from the bypass is named, and starts from the bypass slot', () => {
  const r = stream(),
    slot = r.facts.printer.mmu_machine.num_gates
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: -2 }] })
  event(r, 'gate_changed', { previous_gate: 0, gate: -2 })
  assert.deepEqual([r.events.at(-1).label, r.events.at(-1).state.gate], ['Gate 0 → Bypass', slot])
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: 1 }] })
  event(r, 'gate_changed', { previous_gate: -2, gate: 1 })
  const step = r.events.at(-1)
  assert.deepEqual([step.label, step.before.gate, step.before.rack_unit], ['Bypass → Gate 1', slot, '(bypass)'])
})
test('a bypass load starts at the extruder gears, and once unloaded the filament is back at its spool', () => {
  const r = stream(),
    slot = r.facts.printer.mmu_machine.num_gates
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: -2 }] })
  event(r, 'gate_changed', { previous_gate: 0, gate: -2 })
  const { extruder_gears: gears, nozzle } = r.snapshot().layout
  assert.equal(r.snapshot().tips[slot], -20)
  // The command takes the filament as offered up to the gears, before anything moves
  event(r, 'toolchange', { command: 'MMU_LOAD', label: 'MMU_LOAD' })
  assert.deepEqual(
    [r.events.at(-1).kind, r.events.at(-1).state.tips[slot], r.events.at(-1).state.gate_status[slot]],
    ['toolchange', gears, 1],
  )
  const load = move(r, 30, { gate: -2 })
  assert.deepEqual([load.before.tips[slot], load.state.tips[slot]], [gears, gears + 30])
  // Tip forming moves it both ways, and the gears let go of it where it leaves them
  assert.equal(move(r, -10, { gate: -2 }).state.tips[slot], gears + 20)
  assert.equal(move(r, 5, { gate: -2 }).state.tips[slot], gears + 25)
  assert.equal(move(r, -60, { gate: -2 }).state.tips[slot], gears)
  event(r, 'filament_pos_changed', { previous: 6, filament_pos: 0, gate: -2 })
  assert.deepEqual([r.snapshot().tips[slot], r.snapshot().gate_status[slot]], [-20, 0])
  // Another gate selected, the bypass stays empty
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: 1 }] })
  event(r, 'gate_changed', { previous_gate: -2, gate: 1 })
  assert.deepEqual([r.snapshot().tips[slot], r.snapshot().gate_status[slot]], [-20, 0])
  assert.ok(nozzle > gears)
})
test('a gate change unsyncs in the same delta, so its animation starts from the synced scene', () => {
  const r = stream()
  r.facts.printer.mmu.sync_mode = 1
  event(r, 'state_delta', {
    changes: [
      { path: ['printer', 'mmu', 'gate'], value: 1 },
      { path: ['printer', 'mmu', 'sync_mode'], value: 0 },
    ],
  })
  event(r, 'gate_changed', { previous_gate: 0, gate: 1, unit: 'unit0' })
  const step = r.events.at(-1)
  assert.equal(step.kind, 'gate_changed')
  assert.equal(step.before.gate, 0)
  assert.equal(step.before.synced, true)
  assert.equal(step.state.synced, false)
})
test('a toolchange end is internal bookkeeping and adds no step', () => {
  const r = stream()
  event(r, 'toolchange', { command: 'MMU_LOAD', label: 'MMU_LOAD' })
  event(r, 'toolchange_end', { command: 'MMU_LOAD', status: 'completed' })
  const steps = visibleSteps(r.events)
  assert.equal(r.events.at(-1).kind, 'state')
  assert.ok(r.events.at(-1).internal)
  assert.equal(steps.at(-1).kind, 'toolchange')
})
test('a toolhead move is a step named for its command, and the path it extends starts again at a toolchange', () => {
  const r = stream(),
    travel = (from, to) =>
      event(r, 'toolhead_move', {
        from,
        to,
        origin: [0, 0, 2],
        command: 'G0',
        commandline: 'G0 X10',
        context: ['MMU_LOAD', '_MMU_PARK'],
        speed_mm_s: 100,
        acceleration_mm_s2: 1000,
        estimated_duration_s: 0.5,
      })
  event(r, 'toolchange', { command: 'MMU_LOAD', label: 'MMU_LOAD' })
  travel([0, 0, 0], [10, 0, 0])
  travel([10, 0, 0], [10, 20, 0])
  const step = visibleSteps(r.events).at(-1)
  assert.equal(step.kind, 'toolhead')
  assert.equal(duration(step), 500)
  assert.equal(
    traceText(step).split(' · ').slice(2).join(' · '),
    'G0 · TOOLHEAD: (10, 0, 0) → (10, 20, 0) · speed=100.0 · accel=1000',
  )
  // 20 mm at 100 mm/s and 1000 mm/s²: halfway through its time it is halfway along
  const shown = pathShown(step, r.moves, 0.5)
  assert.deepEqual([shown.path, shown.head.map((v) => Number(v.toFixed(6)))], [r.moves.slice(0, 2), [10, 10, 2]])
  event(r, 'toolchange', { command: 'MMU_UNLOAD', label: 'MMU_UNLOAD' })
  assert.deepEqual(pathShown(r.events.at(-1), r.moves).path, [])
})
test('a move that extrudes and moves the toolhead is one step, with the path on a line of its own', () => {
  const r = stream()
  event(r, 'movement_start', {
    move_id: 5,
    source: 'mmu_gcode',
    motor_mode: 'extruder',
    requested_mm: 4,
    context: ['MMU_LOAD', 'BLOBIFIER'],
    label: 'Purge',
  })
  event(r, 'movement_outcome', {
    move_id: 5,
    actual_mm: 4,
    status: 'submitted',
    toolhead: {
      from: [10, 350, 9.4],
      to: [10, 350, 9.91],
      origin: [0, 0, 0],
      speed_mm_s: 0.5,
      acceleration_mm_s2: 50,
      estimated_duration_s: 1.03,
    },
  })
  const step = visibleSteps(r.events).at(-1)
  assert.equal(step.kind, 'movement')
  assert.equal(visibleSteps(r.events).filter((e) => e.kind === 'toolhead').length, 0)
  assert.equal(toolheadText(step.toolhead), 'TOOLHEAD: (10, 350, 9.4) → (10, 350, 9.91) · speed=0.5 · accel=50')
  assert.deepEqual(pathShown(step, r.moves, 1).head, [10, 350, 9.91])
  assert.deepEqual(pathShown(step, r.moves, 0).head, [10, 350, 9.4])
})
test('a selector pair inside a filament move stays bookkeeping, and an outcome without a start is tolerated', () => {
  const r = stream()
  event(r, 'movement_start', { move_id: 9, motor_mode: 'gear', requested_mm: 5 })
  event(r, 'selector_movement_start', { move_id: 10, actuator: 'servo', label: 'Move selector servo' })
  event(r, 'selector_movement_outcome', { move_id: 10, actuator: 'servo' })
  assert.ok(r.events.at(-1).internal)
  assert.ok(r.events.at(-1).during_move)
  event(r, 'movement_outcome', { move_id: 9, actual_mm: 5, status: 'completed' })
  event(r, 'selector_movement_outcome', { move_id: 99, actuator: 'servo' })
  assert.equal(r.events.at(-1).kind, 'selector')
  assert.ok(r.events.at(-1).internal)
})
test('a gate selection shows the selector move, then the slide, with the notice kept until the slide ends', () => {
  const r = stream()
  event(r, 'selector_movement_start', {
    move_id: 1,
    actuator: 'stepper',
    label: 'Positioning selector',
    position_mm: 4.2,
    target_position_mm: 46.2,
  })
  event(r, 'selector_movement_outcome', {
    move_id: 1,
    actuator: 'stepper',
    status: 'submitted',
    position_mm: 46.2,
    elapsed_s: 0.19,
  })
  event(r, 'gate_changed', { previous_gate: 0, gate: 1 })
  event(r, 'selector_movement_start', {
    move_id: 2,
    actuator: 'servo',
    label: 'Move selector servo',
    position_angle_deg: 140,
    target_angle_deg: 30,
  })
  event(r, 'selector_movement_outcome', { move_id: 2, actuator: 'servo', status: 'submitted', position_angle_deg: 30 })
  const steps = visibleSteps(r.events),
    [stepper, gate, servo] = steps.slice(-3)
  assert.deepEqual([stepper.kind, gate.kind, servo.kind], ['selector_move', 'gate_changed', 'selector_move'])
  assert.equal(selectorSummary(stepper), 'Positioning selector 4.2 → 46.2 mm (0.19s)')
  assert.equal(selectorSummary(servo), 'Move selector servo 140 → 30°')
  assert.equal(traceText(stepper).split(' · ')[2], 'selector')
  assert.match(traceText(stepper), /Positioning selector 4\.2 → 46\.2 mm/)
  assert.equal(duration(stepper), 0) // No artificial hold: the notice stays up through the slide
  assert.equal(annotatedStep(steps, stepper, false), stepper)
  // The notice is up from the selector move, through the slide, until the console leaves the gate change
  const move = 'Selector: Positioning selector 4.2 → 46.2 mm (0.19s)'
  assert.equal(selectorNotice(steps, stepper, true, true), move)
  assert.equal(selectorNotice(steps, stepper, false, true), move) // At rest, about to slide
  assert.equal(selectorNotice(steps, gate, true, true), move + ' · Gate 0 → 1')
  assert.equal(selectorNotice(steps, gate, false, true), move + ' · Gate 0 → 1') // Resting on the gate change
  assert.equal(selectorNotice(steps, gate, false, false), move + ' · Gate 0 → 1') // Paused on it
  // A servo move shows when played or stepped onto, but a lone one is not left behind while following
  assert.equal(selectorNotice(steps, servo, false, false), 'Selector: Move selector servo 140 → 30°')
  assert.equal(selectorNotice(steps, servo, false, true), null)
  assert.equal(selectorNotice(steps, servo, true, true), 'Selector: Move selector servo 140 → 30°')
  // A gate change not preceded by a stepper move has no notice
  assert.equal(selectorNotice([servo, gate], gate, true, true), null)
})
for (const name of ['ercf-vvd', 'emu']) {
  test(`${name}: batched live updates and offline JSONL reproduce identical animation`, () => {
    const records = fixture(name),
      live = new TelemetryReplay(),
      offline = new TelemetryReplay()
    for (let i = 0; i < records.length; i += 7) live.accept(records.slice(i, i + 7))
    offline.accept(parseTelemetry(records.map((r) => JSON.stringify(r)).join('\n')))
    assert.deepEqual(live.events, offline.events)
    assert.ok(live.events.some((e) => e.kind === 'movement'))
    const s = live.events.at(-1).state
    assert.ok(s.tips[s.gate] > s.layout.extruder_gears)
    assert.ok(live.events.every((e) => e.state.tips.every(Number.isFinite)))
    for (const e of live.events)
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        const drawn = interpolate(e, f)
        assert.ok(drawn.tips.every(Number.isFinite))
      }
  })
}
test('real cut sequence leaves a separate fragment through pushback and unload', () => {
  const r = new TelemetryReplay()
  r.accept(fixture('ercf-vvd'))
  const cut = r.events.find((e) => e.kind === 'cut')
  assert.ok(cut.state.retained_segment)
  assert.equal(cut.state.tip_shapes[cut.state.gate], 'square')
  const unload = r.events.find((e) => e.seq > cut.seq && e.kind === 'movement' && e.label.includes('Fast unloading'))
  assert.ok(unload.state.retained_segment)
  assert.ok(unload.state.tips[unload.state.gate] < unload.state.retained_segment.start)
  assert.equal(r.events.at(-1).state.retained_segment, null)
})
test('a preload that finds no filament feeds from the entry sensor towards the gate sensor and back', () => {
  // A simulator's entry sensor held triggered at an empty gate: two homing moves miss, and the gate is left unknown
  const r = new TelemetryReplay()
  r.accept(fixture('kms-failed-preload'))
  const steps = orderedSteps(r.events).filter((e) => e.kind === 'movement')
  const entry = r.events[0].state.sensors.mmu_entry_1.position,
    exit = r.events[0].state.sensors.mmu_exit_1.position
  const tips = steps.map((e) => [e.before.tips[1], e.state.tips[1]].map((tip) => Math.round(tip) + 0))
  assert.deepEqual(tips, [
    [entry, exit],
    [exit, exit],
    [exit, entry],
  ])
  assert.equal(steps[2].label, 'Preload failed: filament left at the entry sensor')
  assert.ok(!orderedSteps(r.events).some((e) => e.kind === 'gate_emptied'))
})
test('G1 purge changes residual from old to new colour without a release event', () => {
  const r = stream()
  move(r, 20, { source: 'mmu_gcode' })
  assert.equal(r.events.at(-1).state.nozzle_color, 'ff0000')
  assert.ok(r.events.at(-1).state.extruded_mm > 0)
  const retract = move(r, -2, { source: 'mmu_gcode' })
  assert.equal(retract.state.purge_base_mm, retract.state.extruded_mm)
  const before = retract.state.extruded_mm
  move(r, 2, { source: 'mmu_gcode' })
  assert.equal(r.events.at(-1).state.extruded_mm, before)
})
test("the melt is the loaded filament's colour once Happy Hare names it as what remains after a purge, and the outlet keeps its fade", () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  const purge = move(r, 2, { source: 'mmu_gcode' })
  assert.notEqual(purge.state.nozzle_outlet_color, 'ff0000') // Too short a purge to clear the outlet by itself
  r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit].extruder.filament_remaining_color = 'ff0000'
  const after = r.snapshot()
  assert.equal(after.nozzle_color, 'ff0000')
  assert.equal(after.nozzle_outlet_color, purge.state.nozzle_outlet_color)
})
test('free gear motion cannot create excess bowden compression', () => {
  const r = stream(3)
  move(r, 5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(r.events.at(-1).state.bowden_unabsorbed_mm, 0)
})
test('a homing move that runs out over an uncalibrated Bowden is not compression: the end of the Bowden is not known', () => {
  const homed = (length) => {
    const h = header()
    h.state.printer.mmu.filament_pos = 2
    h.state.printer.mmu.filament_grip_state = 1
    h.state.printer.mmu_machine.units[h.state.printer.mmu.unit].bowden_lengths['0'] = length
    const r = new TelemetryReplay()
    r.feed(h)
    const fields = { motor_mode: 'gear', motors: ['gear'], homing: true, endstop: 'collision', trigger_state: true }
    move(r, 2000, { ...fields, outcome: { homed: false } })
    return r.snapshot()
  }
  const uncalibrated = homed(-1)
  assert.equal(uncalibrated.bowden_unabsorbed_mm, 0)
  assert.equal(uncalibrated.tips[0], uncalibrated.layout.extruder_gears)
  // Where the length is known, what was fed past the gears has nowhere else to be
  assert.ok(homed(700).bowden_unabsorbed_mm > 1000)
})
test('a Bowden calibrated by its first load takes the loaded filament with it: the end stays at the residual', () => {
  const r = stream()
  const unit = r.facts.printer.mmu.unit
  const reach = (state) => state.layout.nozzle - state.tips[0]
  const loaded = reach(r.snapshot())
  event(r, 'state_delta', {
    changes: [{ path: ['printer', 'mmu_machine', 'units', unit, 'bowden_lengths', '0'], value: 706 }],
  })
  const calibrated = r.snapshot()
  assert.equal(calibrated.layout.extruder_gears - r.events[0].state.layout.extruder_gears, 6)
  assert.equal(reach(calibrated), loaded)
  // A filament still in the Bowden is where it was: only the far end of the tube has moved
  const parked = stream(0),
    at = parked.tips[0]
  event(parked, 'state_delta', {
    changes: [{ path: ['printer', 'mmu_machine', 'units', unit, 'bowden_lengths', '0'], value: 706 }],
  })
  assert.equal(parked.tips[0], at)
})
test('gripped filament remains at the extruder during gear-only oscillation', () => {
  const r = stream()
  const initial = r.tips[0]
  move(r, -5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(r.tips[0], initial)
  assert.equal(r.events.at(-1).state.bowden_unabsorbed_mm, -5)
  move(r, 5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(r.tips[0], initial)
  assert.equal(r.events.at(-1).state.bowden_unabsorbed_mm, 0)
})
test('successful reverse homing clears the sensor and moves both motors', () => {
  const r = stream()
  const target = r.facts.printer.mmu.active_sensors.find((n) => n.endsWith(':extruder'))
  assert.ok(target)
  for (const name of r.facts.printer.mmu.active_sensors)
    if (name.endsWith(':toolhead')) r.facts.printer.mmu.sensors[name].triggered = false
  const e = move(r, -15, {
    motor_mode: 'gear+extruder',
    homing: true,
    trigger_state: false,
    endstop: target,
    outcome: { homed: true },
  })
  assert.equal(e.state.sensors[target].state, false)
  assert.ok(e.state.tips[0] < e.state.sensors[target].position)
  assert.ok(Object.keys(e.motors).length >= 2)
  assert.equal(interpolate(e, 0.5).synced, true)
})
test('per-move encoder measurement never overwrites absolute encoder status', () => {
  const r = stream()
  const key = `${r.facts.printer.mmu.unit}:encoder`
  const e = move(r, 1, { outcome: { encoder_mm: 123 } })
  assert.notEqual(e.before.devices[key].encoder_pos, 123)
  assert.equal(e.state.devices[key].encoder_pos, e.before.devices[key].encoder_pos)
})
test('gates not yet selected start with their filament parked, as the Live view places them', () => {
  const h = header()
  h.state.printer.mmu.filament_pos = 0
  const r = new TelemetryReplay()
  r.feed(h)
  const s = r.snapshot(),
    other = s.unit_gates.find((g) => g !== s.gate)
  assert.equal(s.tips[other], r.logicalTip({ ...s, gate: other }, 0, true))
  assert.notEqual(s.tips[other], -20)
})
test('a unit with a cutter starts every gate with a cut tip, and one without a formed tip', () => {
  const shapes = (cutter) => {
    const h = header()
    Object.assign(h.state.printer.mmu_machine, { mmu_cutter: cutter, form_tip_macro: '_MMU_FORM_TIP' })
    const r = new TelemetryReplay()
    r.feed(h)
    return new Set(r.snapshot().tip_shapes)
  }
  assert.deepEqual([...shapes({ blade_pos: 35 })], ['square'])
  assert.deepEqual([...shapes(null)], ['cone'])
})
test('a cut at the MMU holds the offcut until the release, which trims the tip at the blade', () => {
  const h = header()
  h.state.printer.mmu.filament_pos = 0
  h.state.printer.mmu_machine.mmu_cutter = { blade_pos: 50 }
  const r = new TelemetryReplay()
  r.feed(h)
  const s = r.snapshot(),
    cutter = s.cutters.find((c) => c.kind === 'mmu'),
    blade = { position: cutter.blade }
  assert.equal(cutter.blade - cutter.position, 15)
  r.tips[s.gate] = blade.position + 10
  event(r, 'cut', { cutter: 'mmu', phase: 'CUT' })
  const cut = r.events.at(-1)
  assert.equal(cut.cutter, 'mmu')
  assert.equal(cut.state.tips[s.gate], blade.position + 10)
  assert.equal(cut.state.mmu_cutter_pressed, true)
  assert.equal(cut.state.cutter_pressed, false)
  assert.equal(cut.state.mmu_offcut.gate, s.gate)
  assert.equal(cut.state.mmu_offcut.length, 10)
  event(r, 'release', { cutter: 'mmu', phase: 'RELEASE' })
  const release = r.events.at(-1)
  assert.equal(release.cutter, 'mmu')
  assert.equal(release.state.tips[s.gate], blade.position)
  assert.equal(release.state.mmu_cutter_pressed, false)
  assert.equal(release.state.mmu_offcut, null)
  assert.equal(release.state.retained_segment, s.retained_segment)
})
test('configuration changes affect subsequent steps, never earlier snapshots', () => {
  const r = stream()
  const initial = structuredClone(r.events[0])
  event(r, 'state_delta', { changes: [{ path: ['macros', '_MMU_CUT_TIP_VARS', 'blade_pos'], value: 12 }] })
  const config = r.events.at(-1)
  move(r, 1)
  assert.equal(config.kind, 'config')
  assert.equal(config.state.layout.nozzle - config.state.cutters[0].position, 12)
  assert.deepEqual(r.events[0], initial)
  assert.deepEqual(r.events.at(-1).before.cutters, config.state.cutters)
})
test('status-only changes fold into a step without navigation stops', () => {
  const r = stream()
  event(r, 'diagnostic_note')
  assert.equal(visibleSteps(r.events).length, 1)
})
test('session and sequence validation rejects unsupported and incomplete captures', () => {
  assert.throws(() => parseTelemetry('{"event":"movement_start"}'), /Expected|session/)
  const h = header()
  h.version = 2
  assert.throws(() => new TelemetryReplay().feed(h), /Unsupported/)
  const r = stream()
  assert.throws(() => r.feed({ event: 'cut', sequence: 99, timestamp: 1 }), /gap/)
  assert.throws(() => event(stream(), 'movement_outcome', { move_id: 4 }), /no start/)
})
test('malicious delta paths cannot modify object prototypes', () => {
  assert.throws(() => applyDelta({}, [{ path: ['__proto__', 'polluted'], value: true }]), /Invalid/)
  assert.throws(() => applyDelta({}, [{ path: ['constructor', 'prototype', 'polluted'], value: true }]), /Invalid/)
  assert.equal({}.polluted, undefined)
})
test('checkpoint accepts orphan outcome and starts inference afresh', () => {
  const h = header()
  h.checkpoint = true
  h.sequence = 99
  const r = new TelemetryReplay()
  r.feed(h)
  event(r, 'movement_outcome', { move_id: 2 })
  assert.match(r.events[0].label, /earlier motion unavailable/)
})

test('proportional compression home persists through equal gear/extruder travel', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_pos = 6
  h.state.printer.mmu.filament_grip_state = 1
  const r = new TelemetryReplay()
  r.feed(h)
  matchPresence(r)
  const target = r.facts.printer.mmu.active_sensors.find((n) => n.endsWith(':filament_compression'))
  assert.ok(target)
  const home = move(r, 4, {
    motor_mode: 'gear',
    homing: true,
    trigger_state: true,
    endstop: target,
    outcome: { homed: true },
  })
  const key = `${home.state.unit}:buffer`,
    device = home.state.devices[key]
  assert.equal(device.value, 1)
  assert.equal(device.travel, (device.maximum + device.range) / 2)
  const next = move(r, 10, { motor_mode: 'gear+extruder' })
  assert.equal(next.state.devices[key].travel, device.travel)
  assert.equal(next.state.devices[key].value, 1)
})

for (const suffix of [':extruder', ':toolhead'])
  for (const direction of [1, -1]) {
    test(`${suffix} preserves modeled travel while constraining display (${direction})`, () => {
      const r = stream(),
        s = r.snapshot()
      const target = s.active_sensors.find((n) => n.endsWith(suffix))
      assert.ok(target)
      const position = s.sensors[target].position
      r.tips[0] = position - direction * 2
      r.facts.printer.mmu.sensors[target].triggered = direction < 0
      const e = move(r, direction * 7, { motor_mode: 'gear+extruder' })
      const expected = position + direction * 5
      assert.ok(Math.abs(e.state.tips[0] - expected) < 1e-8)
      const display = (state) => constrainFilament(state.tips[0], null, [{ ...state.sensors[target], name: target }])
      const blocked = display(e.state)
      assert.equal(blocked.warnings.length, direction > 0 ? 1 : 0)
      assert.ok(direction > 0 ? blocked.tip <= position : blocked.tip >= position)
      event(r, 'state_delta', {
        changes: [{ path: ['printer', 'mmu', 'sensors', target, 'triggered'], value: direction > 0 }],
      })
      const corrected = r.snapshot()
      assert.equal(corrected.tips[0], e.state.tips[0])
      assert.deepEqual(display(corrected), { tip: expected, warnings: [] })
    })
  }

test('a header-only JSONL capture can be loaded before any motion occurs', () => {
  const records = parseTelemetry(JSON.stringify(header()) + '\n')
  assert.equal(records.length, 1)
  const r = new TelemetryReplay()
  r.accept(records)
  assert.equal(r.events[0].kind, 'session')
})

test('encoder loading uses calibrated travel rather than schematic parking distance', () => {
  // Reported load: park -23mm, load 100mm, then feed 602.659mm.
  const h = header()
  h.state.printer.mmu.filament_pos = 0
  h.state.printer.mmu_machine.units.unit0.parameters.gate_parking_distance = -23
  const r = new TelemetryReplay()
  r.feed(h)
  assert.equal(r.tips[0], 20 - 23)
  move(r, 100, { motor_mode: 'gear', motors: ['gear'] })
  event(r, 'filament_pos_changed', {
    filament_pos: 2,
    filament_pos_name: 'START OF BOWDEN',
    homing_overshoot_mm: 77.341,
  })
  const fast = move(r, 602.659, { motor_mode: 'gear', motors: ['gear'] })
  assert.ok(Math.abs(fast.state.tips[0] - 699.659) < 1e-9)
  assert.deepEqual(fast.state.sensor_conflicts, [])
  assert.equal(fast.state.sensors['default:extruder'].state, false)
})

test('in-move bookkeeping cannot attach future sensor readings to the preceding step', () => {
  const r = stream(4),
    name = 'default:extruder'
  r.facts.printer.mmu.sensors[name].triggered = false
  event(r, 'filament_pos_changed', { filament_pos: 4, filament_pos_name: 'END OF BOWDEN' })
  const previous = visibleSteps(r.events).at(-1)
  event(r, 'movement_start', {
    move_id: 17,
    label: 'Next homing move',
    gate: 0,
    unit: 'unit0',
    motor_mode: 'gear+extruder',
    motors: ['gear', 'extruder'],
    requested_mm: 10,
  })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', name, 'triggered'], value: true }] })
  event(r, 'diagnostic_note', { mode: 0 })
  assert.equal(r.events.at(-1).internal, true)
  assert.equal(r.events.at(-1).during_move, true)
  assert.equal(r.events.at(-1).telemetry.event, 'diagnostic_note')
  const during = visibleSteps(r.events).at(-1)
  assert.equal(during.seq, previous.seq)
  assert.equal((during.settled_state || during.state).sensors[name].state, false)
  event(r, 'movement_outcome', { move_id: 17, actual_mm: 10, status: 'completed' })
  assert.equal(r.events.at(-1).state.sensors[name].state, true)
})

test('returning a retract purges only after reaching the retained residual', () => {
  const r = stream()
  const s = r.snapshot()
  r.tips[0] = s.layout.nozzle - s.filament.residual_mm
  const e = move(r, 2, { source: 'mmu_gcode' })
  assert.ok(Math.abs(e.state.extruded_mm - 2) < 1e-8)
  assert.ok(interpolate(e, 0.5).extruded_mm > 0.9)
  move(r, -5, { source: 'mmu_gcode' })
  move(r, 5, { source: 'mmu_gcode' })
  assert.ok(Math.abs(r.snapshot().extruded_mm - 2) < 1e-8)
})
for (const fragment of [false, true])
  test(`UNLOADED resets the tip without hiding sensor contradictions (fragment: ${fragment})`, () => {
    const r = stream(6),
      m = r.facts.printer.mmu,
      u = r.facts.printer.mmu_machine.units[m.unit]
    u.parameters.gate_homing_endstop = 'mmu_shared_exit'
    u.parameters.gate_parking_distance = -30
    const name = `${m.unit}:mmu_shared_exit`
    m.sensors[name] = { triggered: false, enabled: true }
    m.active_sensors.push(name)
    const old = r.snapshot(),
      part = { start: old.layout.nozzle - 20, end: old.layout.nozzle, tip_shape: 'cone', color: '0000ff' }
    if (fragment) r.fragments[old.filament.extruder] = part
    r.overshoot[0] = 12
    const warnings = (s) =>
      constrainFilament(s.tips[0], null, [{ name, position: s.sensors[name].position, state: s.sensors[name].state }])
        .warnings
    assert.ok(warnings(r.snapshot()).length)
    // A status delta can precede the semantic event; neither names the command.
    event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'filament_pos'], value: 0 }] })
    event(r, 'filament_pos_changed', {
      previous: 6,
      filament_pos: 0,
      source: null,
      filament_pos_name: 'UNLOADED AND PARKED',
    })
    const s = r.snapshot()
    assert.equal(s.tips[0], s.sensors[name].position - 30)
    assert.equal(r.overshoot[0], undefined)
    assert.deepEqual(warnings(s), [])
    if (fragment) assert.deepEqual(s.retained_segment, part)
    m.sensors[name].triggered = true
    assert.deepEqual(warnings(r.snapshot()), [], 'a triggered sensor silently advances the visual tip')
  })

for (const always of [false, true])
  test(`extruder-only motion respects MMU grip (always gripped: ${always})`, () => {
    const r = stream()
    const m = r.facts.printer.mmu
    r.facts.printer.mmu_machine.units[m.unit].filament_always_gripped = always
    event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'filament_grip_state'], value: 0 }] })
    move(r, -28.5, { source: 'mmu_gcode' })
    assert.equal(r.snapshot().bowden_unabsorbed_mm, always ? 28.5 : 0)
    move(r, 14.25, { source: 'mmu_gcode' })
    assert.equal(r.snapshot().bowden_unabsorbed_mm, always ? 14.25 : 0)
  })
test('releasing the MMU clears stored excess before the next move', () => {
  const r = stream()
  move(r, 3, { motor_mode: 'gear' })
  assert.equal(r.snapshot().bowden_unabsorbed_mm, 3)
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'filament_grip_state'], value: 0 }] })
  assert.equal(r.events.at(-1).state.bowden_unabsorbed_mm, 0)
})
test('legacy recordings do not invent excess without grip evidence', () => {
  const r = stream()
  delete r.facts.printer.mmu.filament_grip_state
  move(r, -28.5, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().bowden_unabsorbed_mm, 0)
})

test('each unit layout names its buffer so a gate change can tell a shared buffer from a different one', () => {
  const h = structuredClone(fixture('emu')[0])
  const unit = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  unit.buffer.name = 'shared_buffer'
  const r = new TelemetryReplay()
  r.feed(h)
  assert.equal(
    r.snapshot().unit_layouts.find((layout) => layout.name === h.state.printer.mmu.unit).buffer,
    'shared_buffer',
  )
})
test('compression homing reaches the gears before expanding the buffer', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const unit = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(unit.buffer, {
    buffer_maxrange: 12,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.extruder_gears - 18
  matchPresence(r)
  for (const [name, s] of Object.entries(r.facts.printer.mmu.sensors)) {
    if (name.endsWith('filament_compression')) s.triggered = false
    if (name.endsWith('filament_tension')) s.triggered = true
  }
  const target = r.facts.printer.mmu.active_sensors.find((n) => n.endsWith(':filament_compression'))
  const e = move(r, 30, {
    motor_mode: 'gear',
    homing: true,
    trigger_state: true,
    endstop: target,
    outcome: { homed: true, sensors: { [target]: true } },
  })
  const key = `${e.state.unit}:buffer`
  assert.equal(interpolate(e, 0.3).devices[key].travel, 0)
  assert.equal(interpolate(e, 0.6).tips[0], e.state.layout.extruder_gears)
  assert.equal(interpolate(e, 0.6).devices[key].travel, 0)
  assert.ok(interpolate(e, 0.8).devices[key].travel > 0)
  assert.equal(interpolate(e, 0.8).tips[0], e.state.layout.extruder_gears)
  assert.equal(e.state.devices[key].travel, 10)
  assert.equal(interpolate(e, 0.8).sensors[target].state, false)
  assert.equal(e.state.sensors[target].state, true)
})

test('an extruder that homes off the compression switch takes its travel from the buffer: the switch lets go inside its threshold', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const unit = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(unit.buffer, {
    buffer_maxrange: 12,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.extruder_gears - 18
  matchPresence(r)
  const sensors = r.facts.printer.mmu.sensors
  const target = r.facts.printer.mmu.active_sensors.find((n) => n.endsWith(':filament_compression'))
  const tension = Object.keys(sensors).find((n) => n.endsWith('filament_tension'))
  sensors[target].triggered = false
  sensors[tension].triggered = true
  const homing = { homing: true, endstop: target }
  sensors[target].triggered = true
  sensors[tension].triggered = false
  const onto = move(r, 30, { ...homing, motor_mode: 'gear', trigger_state: true, outcome: { homed: true } })
  const key = `${onto.state.unit}:buffer`
  assert.equal(onto.state.devices[key].travel, 10)
  sensors[target].triggered = false
  const off = move(r, 2, { ...homing, motor_mode: 'extruder', trigger_state: false, outcome: { homed: true } })
  assert.equal(off.state.devices[key].travel, 8)
  // Fed back by the gear, the switch closes where it did before: at the end of the buffer's range
  sensors[target].triggered = true
  const fed = move(r, 2, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(fed.state.devices[key].travel, 10)
  // Drawn back with the switch still closed, the piston follows the gear and is not held at the threshold
  const back = move(r, -0.5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(back.state.sensors[target].state, true)
  assert.equal(back.state.devices[key].travel, 9.5)
  assert.equal(interpolate(back, 0.5).devices[key].travel, 9.75)
  move(r, -0.5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(r.snapshot().devices[key].travel, 9)
  // What it was drawn back is fed in again before it passes the threshold
  const again = move(r, 1.5, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(again.state.devices[key].travel, 10.5)
  // A switch that closes afresh has the piston at its threshold whatever was counted before
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', target, 'triggered'], value: false }] })
  r.bufferPositions[0] = 6
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', target, 'triggered'], value: true }] })
  assert.equal(r.snapshot().devices[key].travel, 10)
})

for (const spring of ['tension', 'none'])
  test(`free buffer relaxes at filament speed toward ${spring} rest`, () => {
    const h = structuredClone(fixture('emu')[0])
    h.state.printer.mmu.filament_grip_state = 1
    const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
    Object.assign(u.buffer, {
      buffer_maxrange: 12,
      buffer_range: 8,
      buffer_spring_state: spring,
      proportional: false,
      value: null,
    })
    const r = new TelemetryReplay()
    r.feed(h)
    const gears = r.snapshot().layout.extruder_gears
    r.tips[0] = gears + 5
    r.bufferPositions[0] = 10
    matchPresence(r)
    for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors)) if (n.includes('filament_')) s.triggered = false
    r.bufferPositions[0] = 10
    const e = move(r, -8, { motor_mode: 'gear+extruder' })
    const key = `${e.state.unit}:buffer`
    assert.equal(interpolate(e, 0.5).devices[key].travel, 10)
    assert.equal(interpolate(e, 0.75).devices[key].travel, 9)
    assert.equal(e.state.devices[key].travel, 7)
    const next = move(r, -30, { motor_mode: 'gear' })
    assert.equal(interpolate(next, 0.5).devices[key].travel, spring === 'tension' ? 0 : 6)
    assert.equal(next.state.devices[key].travel, spring === 'tension' ? 0 : 6)
  })

test('gate-homed notification preserves the clear side of a reverse-home endpoint', () => {
  const r = stream(3),
    m = r.facts.printer.mmu,
    u = r.facts.printer.mmu_machine.units[m.unit]
  u.parameters.gate_homing_endstop = 'mmu_shared_exit'
  const target = `${m.unit}:mmu_shared_exit`
  m.sensors[target] = { triggered: true, enabled: true }
  m.active_sensors.push(target)
  u.sensors.push(target)
  r.tips[0] = 50
  matchPresence(r)
  const homed = move(r, -40, {
    motor_mode: 'gear',
    homing: true,
    trigger_state: false,
    endstop: target,
    outcome: { homed: true },
  })
  assert.equal(homed.state.tips[0], 9.999)
  event(r, 'filament_pos_changed', { filament_pos: 1, filament_pos_name: 'HOMED AT GATE' })
  assert.equal(r.events.at(-1).state.tips[0], 9.999)
  assert.equal(r.events.at(-1).state.sensors[target].state, false)
})

test('triggered compression sensor holds a freed buffer against spring return', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, {
    buffer_maxrange: 12,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.extruder_gears - 5
  matchPresence(r)
  const target = r.facts.printer.mmu.active_sensors.find((n) => n.endsWith(':filament_compression'))
  for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors))
    if (n.includes('filament_')) s.triggered = n === target
  r.bufferPositions[0] = 10
  const e = move(r, -30, { motor_mode: 'gear' }),
    key = `${e.state.unit}:buffer`
  for (const f of [0, 0.1, 0.5, 1]) {
    const s = interpolate(e, f)
    assert.equal(s.devices[key].travel, 10)
    assert.equal(s.sensors[target].state, true)
  }
})

test('symbolic MMU sensor spacing cannot block a valid final parking retract', () => {
  const r = stream(3),
    m = r.facts.printer.mmu,
    u = r.facts.printer.mmu_machine.units[m.unit]
  u.parameters.gate_homing_endstop = 'mmu_shared_exit'
  u.parameters.gate_parking_distance = -100
  for (const [n, triggered] of [
    [`${m.unit}:mmu_shared_exit`, false],
    ['mmu_exit_0', true],
  ]) {
    m.sensors[n] = { triggered, enabled: true }
    if (!m.active_sensors.includes(n)) m.active_sensors.push(n)
  }
  r.tips[0] = 9.999
  const e = move(r, -100, { motor_mode: 'gear' })
  assert.ok(Math.abs(e.state.tips[0] + 90.001) < 1e-8)
  assert.deepEqual(e.state.sensor_conflicts, [])
})

test('purging a formed tip keeps its cone while advancing into the residual', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  r.shapes[0] = 'cone'
  const e = move(r, 2, { source: 'mmu_gcode' })
  const frames = [0.1, 0.5, 0.9].map((f) => interpolate(e, f))
  assert.ok(frames.every((s) => s.cone_opacity === undefined))
  assert.ok(frames[0].tips[0] < frames[1].tips[0])
  assert.ok(frames[1].tips[0] < frames[2].tips[0])
  assert.ok(frames.every((s) => s.tip_shapes[0] === 'cone'))
  assert.equal(e.before.tip_shapes[0], 'cone')
  assert.equal(e.state.tip_shapes[0], 'square')
  assert.equal(interpolate(e, 1), e.state)
  assert.ok(Math.abs(e.state.extruded_mm - 2) < 1e-8)
  assert.equal(e.state.tips[0], e.state.layout.nozzle)
})

test('buffer excess survives the settled snapshot and small nonzero values', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, { buffer_maxrange: 12, buffer_range: 8, proportional: false, value: null })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.extruder_gears + 5
  matchPresence(r)
  for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors)) if (n.includes('filament_')) s.triggered = false
  for (const excess of [-2, -0.01, 0.01, 2]) {
    r.bufferPositions[0] = excess < 0 ? excess : 12 + excess
    const a = r.snapshot()
    assert.ok(Math.abs(a.bowden_unabsorbed_mm - excess) < 1e-9)
    const e = move(r, 1, { motor_mode: 'gear+extruder' })
    for (const f of [0, 0.5, 1]) assert.ok(Math.abs(interpolate(e, f).bowden_unabsorbed_mm - excess) < 1e-9)
  }
})

test("with an encoder on each gate, the wheels are before the shared exit and only the loaded gate's turns", () => {
  const r = new TelemetryReplay()
  r.accept(fixture('qidi-plus4-per-gate'))
  const turned = (gate) =>
    Math.max(...r.events.map((e) => Math.abs(e.state.devices[`unit0:gate_encoder:unit0_encoder${gate}`].rotation)))
  assert.ok(turned(0) > 100)
  assert.deepEqual([1, 2, 3].map(turned), [0, 0, 0])
  const { layout } = r.snapshot()
  assert.ok(layout.mmu_encoder < layout.mmu_shared_exit)
})

test('with a buffer, a filament cut while pulled taut stays at the blade as the gear returns the tension', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, { buffer_maxrange: 12, buffer_range: 8, proportional: false, value: null })
  const r = new TelemetryReplay()
  r.feed(h)
  const { nozzle, extruder_gears: gears } = r.snapshot().layout,
    blade = gears - 20
  r.tips[0] = gears + 5
  matchPresence(r)
  move(r, -10, { motor_mode: 'gear', motors: ['gear'] })
  event(r, 'cut', { phase: 'CUT', blade_pos: nozzle - blade })
  move(r, 10, { motor_mode: 'gear', motors: ['gear'] })
  assert.ok(Math.abs(r.tips[0] - blade) < 1e-9)
})

test('the nozzle fill comes down over what the outlet holds by then, not what it held before the purge', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  const unit = r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit]
  unit.extruder.filament_remaining_color = 'ff0000'
  unit.toolhead.parameters.toolhead_residual_filament = 2
  const purge = move(r, 2, { source: 'mmu_gcode' })
  purge.before = { ...purge.before, nozzle_outlet_color: '00ff00' } // Still fading from an earlier purge
  const s = playbackFrame(purge, 450, 100).state
  assert.equal(s.nozzle_outlet_color, 'ff0000')
  assert.equal(s.nozzle_fill_from, 'ff0000')
})

test('nozzle fill dissolves the tip edge without changing filament travel', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  r.shapes[0] = 'cone'
  const unit = r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit]
  unit.extruder.filament_remaining_color = 'ff0000'
  const purge = move(r, 2, { source: 'mmu_gcode' })
  assert.equal(purge.state.nozzle_outlet_color, 'ff0000')
  assert.equal(playbackFrame(purge, 100, 100).state.nozzle_outlet_color, 'ff0000')
  assert.equal(playbackFrame(purge, 450, 100).state.nozzle_fill_fraction, 0.7)
  assert.equal(playbackFrame(purge, 100, 100).state.cone_edge_opacity, 1)
  assert.equal(playbackFrame(purge, 350, 100).state.cone_edge_opacity, 0.5)
  assert.equal(playbackFrame(purge, 800, 100).state.cone_edge_opacity, 0)
  assert.equal(playbackFrame(purge, 800, 100).state.nozzle_outlet_color, 'ff0000')
  for (const elapsed of [100, 450, 800])
    assert.equal(playbackFrame(purge, elapsed, 100).state.tips[0], purge.state.tips[0])
  const retract = move(r, -2, { source: 'mmu_gcode' })
  assert.equal(retract.state.nozzle_outlet_color, 'ff0000')
  assert.equal(interpolate(retract, 0.5).nozzle_outlet_color, 'ff0000')
  assert.equal(interpolate(retract, 0.25).cone_edge_opacity, 0.25)
  assert.equal(interpolate(retract, 0.75).cone_edge_opacity, 0.75)
  assert.deepEqual(retract.state.purge_transition, purge.state.purge_transition)
  assert.equal(retract.state.extruded_mm, purge.state.extruded_mm)
})

test('mid-move buffer switch update does not count gear travel twice', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, { buffer_maxrange: 12, buffer_range: 8, proportional: false, value: null })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.nozzle
  matchPresence(r)
  for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors)) if (n.includes('filament_')) s.triggered = false
  r.bufferPositions[0] = 6
  const tension = Object.keys(r.facts.printer.mmu.sensors).find((n) => n.endsWith('filament_tension'))
  event(r, 'movement_start', {
    move_id: 99,
    source: 'move_filament',
    unit: r.facts.printer.mmu.unit,
    gate: 0,
    motor_mode: 'gear',
    motors: ['gear'],
    requested_mm: -4,
    speed_mm_s: 80,
    homing: false,
  })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', tension, 'triggered'], value: true }] })
  assert.equal(r.snapshot().devices[`${r.facts.printer.mmu.unit}:buffer`].travel, 2)
  event(r, 'movement_outcome', { move_id: 99, actual_mm: -4, elapsed_s: 0.1, status: 'completed' })
  const e = r.events.at(-1),
    key = `${e.state.unit}:buffer`
  assert.equal(e.before.devices[key].displacement, 6)
  assert.equal(e.state.devices[key].displacement, 2)
  assert.equal(e.state.bowden_unabsorbed_mm, 0)
  for (const f of [0, 0.25, 0.5, 0.75, 1]) assert.equal(interpolate(e, f).bowden_unabsorbed_mm, 0)
})

test('cone edge starts dissolving on nozzle arrival inside a longer purge move', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  r.shapes[0] = 'cone'
  const e = move(r, 4, { source: 'mmu_gcode' })
  assert.equal(playbackFrame(e, 400, 1000).state.cone_edge_opacity, 1)
  assert.ok(Math.abs(playbackFrame(e, 750, 1000).state.cone_edge_opacity - 0.5) < 1e-6)
  assert.equal(playbackFrame(e, 1200, 1000).state.cone_edge_opacity, 0)
})

test('manual extrusion after completed purge contacts residual and emits the settled color', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit].extruder.filament_remaining_color = 'ff0000'
  const first = move(r, 2, { source: 'mmu_gcode' })
  move(r, -2, { source: 'mmu_gcode' })
  const next = move(r, 1, { source: 'mmu_gcode' })
  assert.equal(next.purge_approach_mm, 1)
  assert.equal(next.state.extruded_mm, first.state.extruded_mm)
  move(r, 1, { source: 'mmu_gcode' })
  const resumed = move(r, 1, { source: 'mmu_gcode' })
  assert.equal(resumed.purge_approach_mm, 0)
  assert.equal(resumed.state.extruded_mm - first.state.extruded_mm, 1)
  assert.ok(next.state.tips[0] < next.state.layout.nozzle)
  assert.equal(purgeOutletColor(next.state, 2.5), '2800d7')
  assert.equal(purgeOutletColor(next.state, 1), '0000ff')
  assert.equal(first.state.purge_transition.nozzle_arrival_mm, 2)
})

test('Bowden calibration ends at gears; entry offset only moves the entry sensor', () => {
  for (const [endstop, origin] of [
    ['mmu_exit', 0],
    ['mmu_shared_exit', 10],
    ['encoder', 20],
  ]) {
    for (const offset of [0, 8.9, 16.6]) {
      const h = header(),
        m = h.state.printer.mmu,
        u = h.state.printer.mmu_machine.units[m.unit]
      u.parameters.gate_homing_endstop = endstop
      u.bowden_lengths[m.gate] = 700
      u.toolhead.parameters.toolhead_entry_to_extruder = offset
      m.sensors.extruder = { triggered: false, enabled: true }
      const r = new TelemetryReplay()
      r.feed(h)
      const s = r.snapshot()
      assert.equal(s.layout.extruder_gears, origin + 700)
      assert.equal(s.sensors.extruder.position, origin + 700 - offset)
      assert.ok(
        Math.abs(s.layout.nozzle - s.layout.extruder_gears - u.toolhead.parameters.toolhead_extruder_to_nozzle) < 1e-9,
      )
    }
  }
})

test('free Bowden retraction consumes buffer return before tip travel on one acceleration curve', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, {
    buffer_maxrange: 13,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  r.tips[0] = r.snapshot().layout.extruder_gears - 8
  matchPresence(r)
  for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors)) if (n.includes('filament_')) s.triggered = false
  r.bufferPositions[0] = 2.5
  const e = move(r, -20, { motor_mode: 'gear', speed_mm_s: 80, acceleration_mm_s2: 100 })
  assert.equal(e.buffer_takeup_mm, 2.5)
  assert.equal(e.state.tips[0], e.before.tips[0] - 17.5)
  const held = interpolate(e, 0.1),
    moving = interpolate(e, 0.2)
  assert.equal(held.tips[0], e.before.tips[0])
  assert.equal(held.devices[`${e.state.unit}:buffer`].travel, 0.5)
  assert.equal(moving.tips[0], e.before.tips[0] - 1.5)
  assert.equal(moving.devices[`${e.state.unit}:buffer`].travel, 0)
})

test('contact is not grip, and a delayed tension update cannot erase buffer travel', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, {
    buffer_maxrange: 13,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  const gears = r.snapshot().layout.extruder_gears
  r.tips[0] = gears
  matchPresence(r)
  r.bufferPositions[0] = 0
  const tension = Object.keys(r.facts.printer.mmu.sensors).find((n) => n.endsWith('filament_tension'))
  r.facts.printer.mmu.sensors[tension].triggered = true
  const pushed = move(r, 10, { motor_mode: 'gear' }),
    key = `${pushed.state.unit}:buffer`
  assert.equal(pushed.state.tips[0], gears)
  assert.equal(pushed.state.devices[key].modeled_displacement, 10)
  // The switch still reads closed: the piston is drawn a quarter of the range past its threshold and no further
  assert.equal(pushed.state.devices[key].travel, 4.5)
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', tension, 'triggered'], value: false }] })
  assert.equal(r.snapshot().devices[key].travel, 10)
  const partial = move(r, -4, { motor_mode: 'gear' })
  assert.equal(partial.state.tips[0], gears)
  assert.equal(partial.state.devices[key].modeled_displacement, 6)
  const withdrawn = move(r, -16, { motor_mode: 'gear' })
  assert.equal(withdrawn.state.tips[0], gears - 10)
  assert.equal(withdrawn.state.bowden_unabsorbed_mm, 0)
})

test('macro names follow recorded configuration changes', () => {
  const r = stream()
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu_machine', 'purge_macro'], value: 'MY_PURGE' }] })
  assert.equal(r.events.at(-1).kind, 'config')
  assert.equal(r.snapshot().configuration.parameters[0].purge_macro, 'MY_PURGE')
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu_machine', 'purge_macro'], value: '' }] })
  assert.equal(r.snapshot().configuration.parameters[0].purge_macro, '')
})

test('residual contact shortens hair permanently to a 5mm minimum', () => {
  const r = stream(),
    top = r.snapshot().layout.nozzle - r.snapshot().filament.residual_mm
  r.shapes[0] = 'cone'
  r.tips[0] = top - 26
  const e = move(r, 15, { source: 'mmu_gcode' })
  assert.equal(interpolate(e, 0.5).hair_lengths[0], 15)
  assert.equal(e.state.hair_lengths[0], 10)
  move(r, -7, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().hair_lengths[0], 10)
  move(r, 7, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().hair_lengths[0], 10, 'returning to the same depth must not shorten twice')
  move(r, 8, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().hair_lengths[0], 5)
  move(r, -20, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().hair_lengths[0], 5, 'withdrawal preserves the shortened hair')
  event(r, 'cut', { phase: 'CUT', blade_pos: r.snapshot().layout.nozzle - r.tips[0] + 4 })
  assert.equal(r.snapshot().retained_segment.hair_length, 5)
})

test('move outcome sensor correction is animated without changing modeled travel', () => {
  const r = stream(3),
    s = r.snapshot(),
    name = 'default:extruder'
  const position = s.sensors[name].position
  r.tips[0] = position - 100
  r.facts.printer.mmu.sensors[name].triggered = false
  const e = move(r, 96, { motor_mode: 'gear', outcome: { sensors: { [name]: true } } })
  e.acceleration = 100
  const frames = [0, 250, 500, 750, 1000].map((t) => playbackFrame(e, t, 1000))
  assert.equal(frames[0].state.visual_tips[0], position - 100)
  assert.equal(frames.at(-1).state.visual_tips[0], position)
  assert.equal(e.state.tips[0], position - 4)
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].state.visual_tips[0] > frames[i - 1].state.visual_tips[0])
  assert.ok(Math.abs(playbackFrame(e, 999.99, 1000).state.visual_tips[0] - position) < 0.01)
})

test('a filament cut while pulled taut before the extruder stays at the blade until the tension is returned', () => {
  const r = stream(),
    { nozzle, extruder_gears: gears } = r.snapshot().layout,
    blade = gears - 20
  r.tips[0] = nozzle
  move(r, -26, { motor_mode: 'gear+extruder', motors: ['gear', 'extruder'] })
  move(r, -10, { motor_mode: 'gear', motors: ['gear'] })
  event(r, 'cut', { phase: 'CUT', blade_pos: nozzle - blade })
  assert.ok(Math.abs(r.tips[0] - blade) < 1e-9)
  move(r, 1)
  assert.equal(r.snapshot().bowden_unabsorbed_mm, -10)
  move(r, 10, { motor_mode: 'gear', motors: ['gear'] })
  assert.ok(Math.abs(r.tips[0] - blade) < 1e-9)
  assert.equal(r.snapshot().bowden_unabsorbed_mm, 0)
  const fragment = r.snapshot().retained_segment
  move(r, 25, { motor_mode: 'gear+extruder', motors: ['gear', 'extruder'] })
  assert.ok(Math.abs(r.tips[0] - r.snapshot().retained_segment.start) < 1e-9) // The pushback carries the fragment ahead of the end
  assert.ok(Math.abs(r.snapshot().retained_segment.start - fragment.start - 25) < 1e-9)
})
test('a cut end that springs clear of the extruder sensor is drawn back to it, and the gear returns it to the blade', () => {
  const r = stream(),
    { nozzle } = r.snapshot().layout,
    entry = 'default:extruder',
    sensor = r.snapshot().sensors[entry].position,
    blade = sensor + 4
  r.tips[0] = nozzle
  move(r, -26, { motor_mode: 'gear+extruder', motors: ['gear', 'extruder'] })
  move(r, -10, { motor_mode: 'gear', motors: ['gear'] })
  event(r, 'cut', { phase: 'CUT', blade_pos: nozzle - blade })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', entry, 'triggered'], value: false }] })
  assert.ok(Math.abs(r.tips[0] - sensor) < 1e-9)
  assert.equal(r.snapshot().bowden_unabsorbed_mm, -6)
  move(r, 10, { motor_mode: 'gear', motors: ['gear'] })
  assert.ok(Math.abs(r.tips[0] - blade) < 1e-9)
  assert.equal(r.snapshot().bowden_unabsorbed_mm, 0)
})

test('a cut fragment pressed into the melt by the next load joins the filament, so the cycle repeats', () => {
  const r = stream(),
    nozzle = r.snapshot().layout.nozzle
  const unload = () => {
    move(r, -2, { source: 'mmu_gcode' })
    move(r, -28.5, { source: 'mmu_gcode' })
    event(r, 'cut', { blade_pos: 37.5 })
  }
  r.tips[0] = nozzle
  unload()
  move(r, 30.5, { source: 'mmu_gcode' }) // The fragment's far end reaches the residual melt
  assert.ok(Math.abs(r.snapshot().retained_segment.end - (nozzle - 2)) < 1e-9) // Still its own piece: a purge would push it out
  move(r, -2, { source: 'mmu_gcode' }) // Never purged, it has joined the filament drawn back
  assert.equal(r.snapshot().retained_segment, null)
  assert.ok(Math.abs(r.tips[0] - (nozzle - 4)) < 1e-9)
  assert.equal(r.snapshot().tip_shapes[0], 'cone')
  assert.equal(r.snapshot().hair_lengths[0], 15)
  move(r, -28.5, { source: 'mmu_gcode' })
  event(r, 'cut', { blade_pos: 37.5 })
  const fragment = r.snapshot().retained_segment
  assert.ok(Math.abs(fragment.end - fragment.start - 5) < 1e-9)
  assert.equal(fragment.tip_shape, 'cone')
})
test('a cut fragment of the same filament is pushed out when a purge follows the load', () => {
  const r = stream(),
    nozzle = r.snapshot().layout.nozzle
  r.tips[0] = nozzle
  move(r, -2, { source: 'mmu_gcode' })
  move(r, -28.5, { source: 'mmu_gcode' })
  event(r, 'cut', { blade_pos: 37.5 })
  move(r, 30.5, { source: 'mmu_gcode' })
  const before = r.snapshot().extruded_mm
  move(r, 3, { source: 'mmu_gcode' })
  const pushed = r.snapshot().retained_segment
  assert.ok(Math.abs(pushed.end - nozzle) < 1e-9)
  assert.ok(Math.abs(pushed.end - pushed.start - 4) < 1e-9)
  assert.ok(Math.abs(r.snapshot().extruded_mm - before - 3) < 1e-9)
  move(r, 4, { source: 'mmu_gcode' })
  assert.equal(r.snapshot().retained_segment, null)
})
test('a cut fragment of another colour stays its own piece until it is purged', () => {
  const r = stream(),
    nozzle = r.snapshot().layout.nozzle
  r.tips[0] = nozzle
  move(r, -2, { source: 'mmu_gcode' })
  move(r, -28.5, { source: 'mmu_gcode' })
  event(r, 'cut', { blade_pos: 37.5 })
  r.facts.printer.mmu.gate_color[0] = '00ff00'
  move(r, 30.5, { source: 'mmu_gcode' })
  const fragment = r.snapshot().retained_segment
  assert.equal(fragment.color, 'ff0000')
  assert.ok(Math.abs(fragment.end - fragment.start - 5) < 1e-9)
})
test('the encoder wheel turns back when the filament retracts, although its count only rises', () => {
  const r = stream(),
    unit = r.facts.printer.mmu.unit,
    key = `${unit}:encoder`
  const counted = (d, mm) => {
    event(r, 'movement_start', {
      move_id: 1,
      label: 'Test move',
      source: 'move_filament',
      unit,
      gate: 0,
      motor_mode: 'gear',
      motors: ['gear'],
      requested_mm: d,
      speed_mm_s: 10,
      homing: false,
    })
    r.facts.printer.mmu_machine.units[unit].encoder.distance += mm
    event(r, 'movement_outcome', { move_id: 1, actual_mm: d, elapsed_s: 0, status: 'submitted' })
    return r.events.at(-1).state.devices[key].rotation
  }
  assert.equal(counted(20, 19), 19)
  assert.equal(counted(-15, 14), 5)
})
test('a cut with nothing beyond the blade leaves the fragment already there alone', () => {
  const r = stream(),
    nozzle = r.snapshot().layout.nozzle
  r.tips[0] = nozzle
  move(r, -2, { source: 'mmu_gcode' })
  move(r, -28.5, { source: 'mmu_gcode' })
  event(r, 'cut', { blade_pos: 37.5 })
  const fragment = r.snapshot().retained_segment
  event(r, 'cut', { blade_pos: 37.5 + 1e-9 })
  assert.deepEqual(r.snapshot().retained_segment, fragment)
})

for (const fragmentField of ['filament_cut_fragment', 'filament_remaining'])
  test(`initial cut length matches later ${fragmentField} report`, () => {
    const r = stream(),
      nozzle = r.snapshot().layout.nozzle
    r.tips[0] = nozzle
    move(r, -2, { source: 'mmu_gcode' })
    assert.equal(r.tips[0], nozzle - 4)
    move(r, -28.5, { source: 'mmu_gcode' })
    event(r, 'cut', { blade_pos: 37.5 })
    const fragment = r.snapshot().retained_segment
    assert.equal(fragment.end - fragment.start, 5)
    assert.equal(r.snapshot().filament.residual_mm, 2)
    assert.equal(r.tips[0], nozzle - 37.5)
    const unit = r.facts.printer.mmu.unit
    event(r, 'state_delta', {
      changes: [{ path: ['printer', 'mmu_machine', 'units', unit, 'extruder', fragmentField], value: 4.999375 }],
    })
    const reconciled = r.snapshot().retained_segment
    assert.ok(Math.abs(reconciled.end - reconciled.start - 4.999375) < 1e-8)
    event(r, 'state_delta', {
      changes: [{ path: ['printer', 'mmu_machine', 'units', unit, 'extruder', fragmentField], value: 0 }],
    })
    assert.deepEqual(r.snapshot().retained_segment, reconciled)
  })

test('extruder-only unloading stops at the gears and discards ungripped rotation', () => {
  const r = stream(),
    gears = r.snapshot().layout.extruder_gears
  r.tips[0] = gears + 10
  const e = move(r, -30)
  assert.equal(r.tips[0], gears)
  assert.equal(interpolate(e, 0.5).tips[0], gears)
  move(r, -5)
  assert.equal(r.tips[0], gears)
  event(r, 'filament_pos_changed', { filament_pos: 6 })
  assert.equal(r.tips[0], gears)
  move(r, 3)
  assert.equal(r.tips[0], gears + 3)
})
test('synced unloading can continue past the extruder gears', () => {
  const r = stream(),
    gears = r.snapshot().layout.extruder_gears
  r.tips[0] = gears + 10
  move(r, -30, { motor_mode: 'gear+extruder' })
  assert.equal(r.tips[0], gears - 20)
})

test('hidden gate delta does not swap filament before the selection animation', () => {
  const r = stream(0)
  event(r, 'filament_pos_changed', { filament_pos: 0 })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: 2 }] })
  event(r, 'gate_changed', { previous_gate: 0, gate: 2, unit: r.facts.printer.mmu.unit })
  const steps = visibleSteps(r.events),
    selection = steps.at(-1),
    previous = steps.at(-2)
  assert.equal((previous.settled_state || previous.state).gate, 0)
  assert.equal(playbackFrame(selection, 1, 1980).state.gate, 0)
  assert.equal(playbackFrame(selection, 990, 1980).state.gate_focus, 1)
  assert.equal(playbackFrame(selection, 1980, 1980).state.gate, 2)
})

test('nozzle fills downward for half a second after true tip arrival with zero residual', () => {
  const r = stream(),
    unit = r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit]
  unit.toolhead.parameters.toolhead_residual_filament = 0
  const nozzle = r.snapshot().layout.nozzle
  r.tips[0] = nozzle - 2
  const e = move(r, 2)
  for (const [time, fill] of [
    [50, 0],
    [100, 0],
    [225, 0.25],
    [350, 0.5],
    [600, 1],
  ]) {
    const s = playbackFrame(e, time, 100).state
    assert.ok(Math.abs(s.nozzle_fill_fraction - fill) < 1e-6)
    assert.equal(s.nozzle_fill_from, null)
  }
  assert.equal(playbackFrame(e, 600, 100).state.tips[0], nozzle)
})

test('purge strand blends only over the two millimeters extruded beyond zero', () => {
  const r = stream()
  r.tips[0] = r.snapshot().layout.nozzle - 2
  const arrival = move(r, 2, { source: 'mmu_gcode' })
  const atZero = arrival.state.extruded_mm
  assert.equal(arrival.state.purge_transition.nozzle_arrival_mm, atZero)
  for (const elapsed of [100, 350, 1000]) {
    const s = playbackFrame(arrival, elapsed, 100).state
    assert.equal(purgeOutletColor(s, s.extruded_mm), '0000ff')
  }
  const half = move(r, 1, { source: 'mmu_gcode' })
  assert.equal(purgeOutletColor(half.state, half.state.extruded_mm), '800080')
  const full = move(r, 1, { source: 'mmu_gcode' })
  assert.equal(purgeOutletColor(full.state, full.state.extruded_mm), 'ff0000')
  assert.equal(purgeOutletColor(full.state, atZero), '0000ff')
  const retract = move(r, -2, { source: 'mmu_gcode' })
  assert.equal(purgeOutletColor(interpolate(retract, 0.5), atZero), '0000ff')
})

test('residual separation happens once and partial retract returns do not drift', () => {
  const r = stream(),
    nozzle = r.snapshot().layout.nozzle
  r.tips[0] = nozzle
  const retract = move(r, -2, { source: 'mmu_gcode' })
  assert.equal(retract.state.tips[0], nozzle - 4)
  assert.equal(interpolate(retract, 0.5).tips[0], nozzle - 2)
  for (let i = 0; i < 3; i++) {
    move(r, 1, { source: 'mmu_gcode' })
    move(r, -1, { source: 'mmu_gcode' })
    assert.equal(r.tips[0], nozzle - 4)
  }
  const back = move(r, -6, { source: 'mmu_gcode' })
  assert.equal(back.state.tips[0], nozzle - 10)
  move(r, 6, { source: 'mmu_gcode' })
  assert.equal(r.tips[0], nozzle - 4)
  assert.equal(r.snapshot().extruded_mm, retract.state.extruded_mm)
})

test('a new load purges residual instead of inheriting the previous retract contact point', () => {
  const r = stream(),
    s = r.snapshot(),
    nozzle = s.layout.nozzle,
    gears = s.layout.extruder_gears
  r.tips[0] = nozzle
  move(r, -2, { source: 'mmu_gcode' })
  move(r, -(nozzle - gears), { source: 'mmu_gcode' })
  assert.equal(r.tips[0], gears)
  r.facts.printer.mmu.gate_color[0] = '00ff00'
  r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit].extruder.filament_remaining_color = '00ff00'
  move(r, nozzle - gears - 2)
  const before = r.snapshot().extruded_mm
  const purge = move(r, 2, { source: 'mmu_gcode' })
  assert.equal(purge.state.extruded_mm - before, 2)
  const retract = move(r, -2, { source: 'mmu_gcode' })
  assert.equal(retract.state.nozzle_color, '00ff00')
  assert.equal(interpolate(retract, 0.5).nozzle_color, '00ff00')
  assert.notEqual(purgeOutletColor(retract.state, retract.state.extruded_mm), '00ff00')
})

test('unloaded gate selections use the configured parking position for new and revisited gates', () => {
  for (const parking of [-100, -30, 20]) {
    const r = stream(0),
      m = r.facts.printer.mmu,
      u = r.facts.printer.mmu_machine.units[m.unit]
    u.parameters.gate_homing_endstop = 'mmu_shared_exit'
    u.parameters.gate_parking_distance = parking
    const sensor = m.unit + ':mmu_shared_exit'
    m.sensors[sensor] = { triggered: parking >= 0, enabled: true }
    m.active_sensors.push(sensor)
    event(r, 'filament_pos_changed', { filament_pos: 0 })
    const parked = r.tips[0]
    for (const gate of [2, 0]) {
      const previous = m.gate
      event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: gate }] })
      event(r, 'gate_changed', { previous_gate: previous, gate, unit: m.unit })
      assert.equal(r.tips[gate], parked)
      assert.equal(interpolate(r.events.at(-1), 1).tips[gate], parked)
    }
  }
})

test('synced unload reaches the gears before spending travel on sprung buffer recovery', () => {
  const h = structuredClone(fixture('emu')[0])
  h.state.printer.mmu.filament_grip_state = 1
  const u = h.state.printer.mmu_machine.units[h.state.printer.mmu.unit]
  Object.assign(u.buffer, {
    buffer_maxrange: 13,
    buffer_range: 8,
    buffer_spring_state: 'tension',
    proportional: false,
    value: null,
  })
  const r = new TelemetryReplay()
  r.feed(h)
  const gears = r.snapshot().layout.extruder_gears
  r.tips[0] = gears + 29
  matchPresence(r)
  for (const [n, s] of Object.entries(r.facts.printer.mmu.sensors)) if (n.includes('filament_')) s.triggered = false
  r.bufferPositions[0] = 10
  const e = move(r, -37, { motor_mode: 'gear+extruder', motors: ['gear', 'extruder'] }),
    key = `${e.state.unit}:buffer`
  assert.equal(e.buffer_takeup_after_mm, 29)
  assert.equal(e.buffer_takeup_mm, 8)
  assert.equal(e.state.tips[0], gears)
  assert.equal(e.state.devices[key].modeled_displacement, 2)
  const approaching = interpolate(e, 0.5),
    recovering = interpolate(e, 33 / 37)
  assert.equal(approaching.tips[0], gears + 10.5)
  assert.equal(approaching.devices[key].travel, 10)
  assert.equal(recovering.tips[0], gears)
  assert.equal(recovering.devices[key].travel, 6)
  const bowden = move(r, -20, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(bowden.buffer_takeup_mm, 2)
  assert.equal(interpolate(bowden, 0.05).tips[0], gears)
  assert.equal(bowden.state.tips[0], gears - 18)
  assert.equal(bowden.state.devices[key].travel, 0)
})

test('configured gear touch is display-only, not a filament-presence constraint', () => {
  const h = header(),
    m = h.state.printer.mmu
  h.state.printer.mmu_machine.units[m.unit].parameters.extruder_homing_endstop = 'mmu_gear_touch'
  const r = new TelemetryReplay()
  r.feed(h)
  const s = r.snapshot(),
    name = `${m.unit}:mmu_gear_touch`
  assert.deepEqual(s.sensors[name], { state: null, enabled: true, position: null })
  assert.ok(!s.active_sensors.includes(name))
})

test('espooler baseline and per-gate start, power and stop events survive replay', () => {
  const h = header(),
    unit = h.state.printer.mmu.unit
  h.state.printer.mmu_machine.units[unit].espooler = {
    name: 'test',
    operations: { 0: { direction: 'assist', output_power: 0.4 } },
  }
  const r = new TelemetryReplay()
  r.feed(h)
  assert.equal(r.snapshot().espoolers[0].output_power, 0.4)
  event(r, 'espooler_started', { unit, gate: 1, direction: 'rewind', output_power: 0.6 })
  assert.deepEqual(r.snapshot().espoolers[1], { direction: 'rewind', output_power: 0.6 })
  assert.equal(r.snapshot().espoolers[0].direction, 'assist')
  event(r, 'espooler_stopped', { unit, gate: 1, direction: 'stopped', output_power: 0 })
  assert.equal(r.snapshot().espoolers[1].output_power, 0)
  assert.equal(r.events.at(-1).before.espoolers[1].output_power, 0.6)
})

test('espooler stops inside a move do not reveal final sensor states before animation', () => {
  const r = stream(0),
    sensor = Object.keys(r.snapshot().sensors).find((n) => n.includes('toolhead'))
  r.facts.printer.mmu.sensors[sensor].triggered = false
  event(r, 'movement_start', { move_id: 42, motor_mode: 'gear', motors: ['gear'], requested_mm: 100, gate: 0 })
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'sensors', sensor, 'triggered'], value: true }] })
  event(r, 'espooler_stopped', { move_id: 42, unit: r.snapshot().unit, gate: 0, direction: 'stopped', output_power: 0 })
  assert.equal(r.events.at(-1).state.sensors[sensor].state, false)
  assert.equal(r.events.at(-1).internal, true)
  assert.ok(!visibleSteps(r.events).some((e) => e.seq === r.events.at(-1).seq))
  assert.equal(r.facts.printer.mmu.sensors[sensor].triggered, true)
})

test('espooler status delta does not reveal assist on the preceding toolchange', () => {
  const r = stream(0),
    unit = r.snapshot().unit
  r.facts.printer.mmu_machine.units[unit].espooler = { operations: { 0: { direction: 'stopped', output_power: 0 } } }
  event(r, 'toolchange', { command: 'MMU_LOAD', label: 'MMU_LOAD' })
  const command = r.events.at(-1).seq
  event(r, 'state_delta', {
    changes: [
      {
        path: ['printer', 'mmu_machine', 'units', unit, 'espooler', 'operations', '0'],
        value: { direction: 'assist', output_power: 0.2 },
      },
    ],
  })
  event(r, 'espooler_started', { unit, gate: 0, direction: 'assist', output_power: 0.2 })
  const steps = visibleSteps(r.events),
    load = steps.find((e) => e.seq === command)
  assert.equal(load.settled_state.espoolers[0].direction, 'stopped')
  assert.equal(steps.at(-1).state.espoolers[0].direction, 'assist')
})

test('playback exposes start, motion, stop and outcome in raw order without moving twice', () => {
  const r = stream(0),
    unit = r.snapshot().unit
  event(r, 'espooler_started', { unit, gate: 0, direction: 'assist', output_power: 0.5 })
  const assist = r.sequence
  event(r, 'movement_start', {
    move_id: 42,
    unit,
    gate: 0,
    motor_mode: 'gear',
    motors: ['gear'],
    requested_mm: 100,
    speed_mm_s: 50,
  })
  const start = r.sequence
  event(r, 'state_delta', { changes: [] })
  event(r, 'espooler_stopped', { move_id: 42, unit, gate: 0, direction: 'stopped', output_power: 0 })
  const stop = r.sequence
  assert.equal(
    visibleSteps(r.events).at(-1).seq,
    assist,
    'wait for actual distance before publishing the start or stop',
  )
  event(r, 'movement_outcome', { move_id: 42, actual_mm: 100, elapsed_s: 2, status: 'completed' })
  const steps = visibleSteps(r.events).slice(-3)
  assert.deepEqual(
    steps.map((e) => e.seq),
    [assist, start, stop],
  )
  assert.deepEqual(
    steps.map((e) => e.kind),
    ['espooler', 'movement', 'espooler'],
  )
  const motion = steps[1],
    stopped = steps[2]
  assert.equal(interpolate(motion, 0.5).espoolers[0].direction, 'assist')
  assert.equal(interpolate(motion, 1).espoolers[0].direction, 'assist')
  assert.equal(stopped.state.espoolers[0].direction, 'stopped')
  assert.equal(motion.state.tips[0], motion.before.tips[0] + 100)
  assert.deepEqual(stopped.state.tips, motion.state.tips)

  assert.deepEqual(stopped.state.motors, motion.state.motors)
})

test('successful encoder unloading anchors the tip behind the encoder; failed steps keep moving', () => {
  const r = stream(3)
  const e = move(r, -15, {
    source: 'move_filament',
    label: 'Unloading step #1 from encoder',
    motor_mode: 'gear',
    outcome: { encoder_mm: 2.937, encoder_delta_mm: 12.063 },
  })
  assert.equal(e.encoder_rehome, true)
  assert.ok(Math.abs(e.state.tips[0] - (e.state.layout.mmu_encoder - 12.063)) < 1e-8)
  const failed = move(r, -15, {
    source: 'move_filament',
    label: 'Unloading step #2 from encoder',
    motor_mode: 'gear',
    outcome: { encoder_mm: 14, encoder_delta_mm: 1 },
  })
  assert.equal(failed.encoder_rehome, undefined)
  assert.equal(failed.state.tips[0], e.state.tips[0] - 15)
})
test('a filament the encoder still measures on an unloading step is not drawn out of it', () => {
  const r = stream(3),
    encoder = r.snapshot().layout.mmu_encoder
  r.tips[0] = encoder + 9
  const step = (n) =>
    move(r, -15, {
      source: 'move_filament',
      label: `Unloading step #${n} from encoder`,
      motor_mode: 'gear',
      outcome: { encoder_mm: 14.7, encoder_delta_mm: 0.3 },
    })
  assert.equal(step(1).state.tips[0], encoder)
  assert.equal(step(2).state.tips[0], encoder)
  const clear = move(r, -15, {
    source: 'move_filament',
    label: 'Unloading step #3 from encoder',
    motor_mode: 'gear',
    outcome: { encoder_mm: 0, encoder_delta_mm: 15 },
  })
  assert.equal(clear.state.tips[0], encoder - 15)
})

for (const residual of [0, 2, 10])
  test(`cut preserves the existing endpoint with ${residual}mm residual`, () => {
    const r = stream(),
      unit = r.facts.printer.mmu_machine.units[r.snapshot().unit]
    unit.toolhead.parameters.toolhead_residual_filament = residual
    const nozzle = r.snapshot().layout.nozzle
    r.tips[0] = nozzle - 30
    event(r, 'cut', { phase: 'CUT', blade_pos: 37 })
    const fragment = r.snapshot().retained_segment
    assert.equal(fragment ? fragment.end - fragment.start : 0, 7)
    assert.equal(r.tips[0], nozzle - 37)
    assert.equal(r.snapshot().tip_shapes[0], 'square')
  })

test('per-gate heater capability follows the active unit and defaults off for old captures', () => {
  const h = header(),
    r = new TelemetryReplay()
  r.feed(h)
  assert.equal(r.snapshot().has_per_gate_heaters, false)
  const units = r.facts.printer.mmu_machine.units
  const active = r.facts.printer.mmu.unit
  units[active].has_per_gate_heaters = true
  assert.equal(r.snapshot().has_per_gate_heaters, true)
  units[active].has_per_gate_heaters = false
  assert.equal(r.snapshot().has_per_gate_heaters, false)
})
test('a selector move is anchored at its start, like a filament move, with its completion internal', () => {
  const r = stream()
  event(r, 'selector_movement_start', {
    move_id: 5,
    actuator: 'stepper',
    label: 'Positioning selector',
    position_mm: 4.2,
    target_position_mm: 46.2,
  })
  const start = r.events.at(-1)
  assert.ok(!orderedSteps(r.events).some((e) => e.seq >= start.seq)) // An unfinished start is held back
  event(r, 'diagnostic_note', { mode: 0 })
  event(r, 'selector_movement_outcome', {
    move_id: 5,
    actuator: 'stepper',
    status: 'submitted',
    position_mm: 46.2,
    elapsed_s: 0.19,
  })
  const ordered = orderedSteps(r.events).filter((e) => e.seq >= start.seq)
  assert.deepEqual(
    ordered.map((e) => e.kind),
    ['selector_move', 'state', 'selector_completed'],
  )
  const [step, , done] = ordered
  assert.equal(step.seq, start.seq)
  assert.equal(step.time, start.time)
  assert.equal(step.telemetry.outcome.position_mm, 46.2)
  assert.ok(!step.internal)
  assert.ok(done.internal && done.during_move)
  assert.ok(done.seq > step.seq)
  assert.equal(traceText(done).split(' · ')[2], 'selector')
  const visible = visibleSteps(r.events)
  assert.equal(visible.filter((e) => e.kind === 'selector_move').length, 1)
  assert.ok(visible.every((e) => e.kind !== 'selector_completed'))
})

test('the gears are gripped according to the recorded mmu.selector.grip', () => {
  const h = header(),
    r = new TelemetryReplay()
  h.state.printer.mmu.selector = { grip: 'Released' }
  r.feed(h)
  assert.equal(r.snapshot().mmu_gripped, false)
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'selector', 'grip'], value: 'Gripped' }] })
  assert.equal(r.snapshot().mmu_gripped, true)
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'selector', 'grip'], value: 'Unknown' }] })
  assert.equal(r.snapshot().mmu_gripped, false)
})

test('a recording with a non-integer gate number is rejected before it reaches any markup', () => {
  const h = header()
  const unit = Object.values(h.state.printer.mmu_machine.units)[0]
  unit.gates = [0, '1" onmouseover="alert(1)', 2]
  assert.throws(() => new TelemetryReplay().feed(h), /unit configuration/)
})

test('a recording with too many records is refused before it is replayed', () => {
  const line = JSON.stringify({ event: 'x' })
  assert.throws(() => parseTelemetry(Array(20001).fill(line).join('\n')), /Expected a telemetry/)
})
test('an unload seen in the recording parks at the unloaded park before Happy Hare marks the gate buffered', () => {
  const r = new TelemetryReplay(),
    start = header()
  r.accept([start])
  r.facts.printer.mmu.gate_status = r.tips.map(() => 1)
  const gate = r.facts.printer.mmu.gate,
    change = (sequence, value) => ({
      event: 'state_delta',
      sequence,
      timestamp: start.timestamp + sequence,
      changes: [{ path: ['printer', 'mmu', 'filament_pos'], value }],
    })
  r.accept([change(start.sequence + 1, 3)])
  assert.deepEqual(r.snapshot().unloaded_gates, [])
  r.accept([change(start.sequence + 2, 0)])
  assert.deepEqual(r.snapshot().unloaded_gates, [gate])
  r.facts.printer.mmu.gate_status[gate] = 0
  assert.deepEqual(r.snapshot().unloaded_gates, []) // An emptied gate starts again
})
test("a preload's park is not an unload: the gate stays at the preload park", () => {
  const r = new TelemetryReplay(),
    start = header()
  r.accept([start])
  r.facts.printer.mmu.gate_status = r.tips.map(() => 1)
  const change = (sequence, changes) => ({
    event: 'state_delta',
    sequence,
    timestamp: start.timestamp + sequence,
    changes: Object.entries(changes).map(([key, value]) => ({ path: ['printer', 'mmu', key], value })),
  })
  r.accept([change(start.sequence + 1, { filament_pos: 1 }), change(start.sequence + 2, { filament_pos: 0 })]) // homed at the gate, then parked
  assert.deepEqual(r.snapshot().unloaded_gates, [])
  // Another gate's loaded position is carried onto the gate being preloaded
  r.accept([
    change(start.sequence + 3, { filament_pos: 3 }),
    change(start.sequence + 4, { gate: 1 }),
    change(start.sequence + 5, { filament_pos: 1 }),
    change(start.sequence + 6, { filament_pos: 0 }),
  ])
  assert.deepEqual(r.snapshot().unloaded_gates, [])
})
test('filament that homes forward onto a sensor is drawn starting that far short of it', () => {
  const r = new TelemetryReplay()
  r.feed(header())
  const m = r.facts.printer.mmu,
    known = r.snapshot().sensors
  const target = m.active_sensors.find(
    (n) => !/filament_(compression|tension)|encoder/.test(n) && Number.isFinite(known[n]?.position),
  )
  const at = known[target].position
  m.sensors[target].triggered = false
  r.tips[0] = at + 10 // thought to be past the sensor, as a filament drawn parked is when a preload starts
  const e = move(r, 40, {
    motor_mode: 'gear',
    homing: true,
    trigger_state: true,
    endstop: target,
    outcome: { homed: true },
  })
  assert.equal(e.before.tips[0], e.state.tips[0] - 40)
  assert.equal(interpolate(e, 0.5).tips[0], e.state.tips[0] - 20)
})
test('an eject from the preload park only ever draws the filament back, and leaves an empty spool', async () => {
  const { spoolFill } = await import('../scene/model/context.ts')
  const r = new TelemetryReplay()
  r.accept(fixture('boxturtle-eject'))
  const moves = r.events.filter((e) => e.kind === 'movement')
  // Homing back off the gate's own sensor, which a preload parks beyond, is the 10mm it travelled: not a jump to the sensor's nominal place
  assert.deepEqual(
    moves.map((e) => [Math.round(e.before.tips[0]), Math.round(e.state.tips[0])]),
    [
      [-100, -110],
      [-110, -150],
    ],
  )
  for (const e of moves) for (const f of [0.25, 0.5, 0.75]) assert.ok(interpolate(e, f).tips[0] <= e.before.tips[0])
  const before = moves[0].before,
    after = r.events.at(-1).state
  assert.equal(Math.round(spoolFill(before, 0)), 84)
  assert.equal(after.gate_status[0], 0)
  assert.equal(after.spool_percentages[0], null)
  assert.equal(spoolFill(after, 0), 0) // Happy Hare cleared the gate's weight with the eject
  assert.equal(spoolFill({ spool_percentages: [null], gate_status: [1] }, 0), 100)
})
test('a gate reported empty is its own step: the move before it ends with the filament still there, then it is withdrawn and the spool fades', () => {
  const r = new TelemetryReplay()
  r.accept(fixture('boxturtle-eject'))
  const steps = visibleSteps(r.events)
  assert.deepEqual(
    steps.map((e) => `${e.seq}:${e.kind}`),
    [
      '0:session',
      '2:espooler',
      '3:movement',
      '5:espooler',
      '8:espooler',
      '9:movement',
      '10:gate_emptied',
      '11:espooler',
    ],
  )
  const eject = steps[5],
    emptied = steps[6]
  // The move ends at the entry sensor with the gate as it was: Happy Hare's reset of the gate arrived part-way through it
  const end = playbackFrame(eject, duration(eject), duration(eject)).state
  assert.equal(Math.round(end.tips[0]), -150)
  assert.equal(end.gate_status[0], 1)
  assert.equal(end.gate_colors[0], 'cac60c')
  assert.equal(Math.round(end.spool_percentages[0]), 84)
  assert.equal(duration(eject), duration({ ...eject, kind: 'movement' }))
  // The emptying: withdrawn first, then faded, the gate keeping its colour and weight until it is over
  assert.equal(emptied.label, 'Gate 0 emptied')
  assert.equal(duration(emptied), EJECT_TAIL_MS)
  assert.deepEqual(emptied.gate_transition, { gate: 0, kind: 'ejected' })
  assert.ok(EJECT_WITHDRAW_MS > 2 * EJECT_FADE_MS)
  const at = (t) => playbackFrame(emptied, t, EJECT_TAIL_MS).state
  const frames = [
    EJECT_WITHDRAW_MS * 0.2,
    EJECT_WITHDRAW_MS + EJECT_FADE_MS * 0.2,
    EJECT_WITHDRAW_MS + EJECT_FADE_MS * 0.8,
  ].map(at)
  for (const f of frames) {
    assert.equal(f.gate_status[0], 1)
    assert.equal(f.gate_colors[0], 'cac60c')
    assert.equal(f.gate_eject.gate, 0)
  }
  assert.ok(frames[0].gate_eject.withdraw > 0 && frames[0].gate_eject.withdraw < 1 && frames[0].gate_eject.fade === 0)
  assert.equal(frames[1].gate_eject.withdraw, 1)
  assert.ok(frames[2].gate_eject.fade > frames[1].gate_eject.fade && frames[2].gate_eject.fade < 1)
  const done = at(EJECT_TAIL_MS)
  assert.equal(done.gate_status[0], 0)
  assert.equal(done.gate_eject, undefined)
  assert.equal(done.spool_percentages[0], null)
  // The espooler step that follows shows the gate empty
  assert.equal(steps[7].state.gate_status[0], 0)
})

test('an emptied gate is withdrawn in the time the filament left to take back needs', () => {
  const emptied = (px) => {
    const event = { kind: 'gate_emptied', gate_transition: { gate: 0, kind: 'ejected' } }
    paceEject(event, () => px)
    return event
  }
  assert.equal(duration(emptied(null)), EJECT_TAIL_MS)
  assert.equal(duration(emptied(500)), EJECT_TAIL_MS)
  const short = emptied(16)
  assert.equal(duration(short), 800 + EJECT_FADE_MS)
  assert.deepEqual(gateEject(short.gate_transition, 400 / duration(short)), { gate: 0, withdraw: 0.5, fade: 0 })
})
test('with no move under way a gate map change is an edit, not an eject or a preload: it just switches', () => {
  const h = () => structuredClone(fixture('boxturtle-eject')[0])
  const mmu = h().state.printer.mmu,
    set = (list, value, gate = 2) => list.map((v, g) => (g === gate ? value : v))
  const play = (changes) => {
    const r = new TelemetryReplay()
    r.accept([
      h(),
      {
        sequence: 1,
        event: 'state_delta',
        timestamp: h().timestamp + 1,
        changes: changes.map(([key, value]) => ({ path: ['printer', 'mmu', key], value })),
      },
    ])
    return visibleSteps(r.events)
  }
  assert.equal(mmu.gate_status[2], 1)
  assert.equal(mmu.gate_status[1], 0)
  const coloured = play([['gate_color', set(mmu.gate_color, 'ff0000')]])
  assert.deepEqual(
    coloured.map((e) => e.kind),
    ['session'],
  )
  assert.equal(coloured[0].settled_state.gate_colors[2], 'ff0000')
  // Marked empty with its attributes cleared, as MMU_GATE_MAP AVAILABLE=0 leaves it, and an empty gate marked available
  const emptied = play([
    ['gate_status', set(mmu.gate_status, 0)],
    ['gate_initial_weight', set(mmu.gate_initial_weight, -1)],
    ['gate_remaining_weight', set(mmu.gate_remaining_weight, -1)],
  ])
  assert.deepEqual(
    emptied.map((e) => e.kind),
    ['session'],
  )
  assert.equal(emptied[0].settled_state.gate_status[2], 0)
  const filled = play([
    ['gate_status', set(mmu.gate_status, 1, 1)],
    ['gate_color', set(mmu.gate_color, 'ff0000', 1)],
  ])
  assert.deepEqual(
    filled.map((e) => e.kind),
    ['session'],
  )
  assert.equal(filled[0].settled_state.gate_status[1], 1)
  assert.equal(filled[0].settled_state.gate_colors[1], 'ff0000')
})
test("holding an ejected gate as it was for the move leaves the other gates' changes showing", () => {
  const records = structuredClone(fixture('boxturtle-eject'))
  const colours = records[10].changes.find((c) => c.path.join('.') === 'printer.mmu.gate_color')
  colours.value[5] = '123456'
  const r = new TelemetryReplay()
  r.accept(records)
  const eject = visibleSteps(r.events).find((e) => e.seq === 9)
  assert.equal(eject.state.gate_colors[0], 'cac60c')
  assert.equal(eject.state.gate_status[0], 1)
  assert.equal(eject.state.gate_colors[5], '123456')
})
test('an eject that reports its gate empty just after its move is still an emptying step', () => {
  const steps = () => {
    const r = new TelemetryReplay()
    r.accept(structuredClone(fixture('ercf-eject')))
    return visibleSteps(r.events)
  }
  const all = steps(),
    emptied = all.findIndex((e) => e.kind === 'gate_emptied')
  assert.equal(all[emptied - 1].label, 'Ejecting filament out of gate')
  assert.deepEqual(all[emptied].gate_transition, { gate: 2, kind: 'ejected' })
  assert.equal(all[emptied].before.gate_status[2], 1)
  assert.equal(all[emptied].state.gate_status[2], 0)
})

test('whether a unit makes a bowden move comes from the units the Console saved with the recording', () => {
  const state = (h) => {
    const r = new TelemetryReplay()
    r.feed(h)
    return r.events.at(-1).state
  }
  const h = header(),
    name = h.state.printer.mmu.unit
  assert.equal(state(h).no_bowden_move, false)
  h.console_units = { num_units: 1, unit_0: { name, require_bowden_move: false } }
  assert.equal(state(h).no_bowden_move, true)
})
test('a config row names the Klipper objects that changed, not their variables', () => {
  const r = stream()
  event(r, 'state_delta', {
    changes: [
      { path: ['printer', 'mmu_machine', 'purge_macro'], value: 'MY_PURGE' },
      { path: ['printer', 'mmu_machine', 'form_tip_macro'], value: 'MY_TIP' },
      { path: ['macros', '_MMU_CUT_TIP_VARS', 'blade_pos'], value: 12 },
    ],
  })
  assert.deepEqual(traceText(r.events.at(-1)).split(' · ').slice(2), [
    'config',
    'mmu_machine',
    'gcode_macro _MMU_CUT_TIP_VARS',
  ])
})
test('a change to a gate is labeled with its tool only once that tool is known', () => {
  const r = stream(),
    was = r.snapshot().tool,
    label = () => timelineMarkers(visibleSteps(r.events)).at(-1).label
  event(r, 'toolchange', { command: 'MMU_CHANGE_TOOL', label: 'MMU_CHANGE_TOOL GATE=4', tool: was, gate: 0 })
  assert.equal(label(), 'T?')
  event(r, 'toolchange_end', { command: 'MMU_CHANGE_TOOL', tool: was + 3, gate: 4, status: 'completed' })
  assert.equal(label(), `T${was + 3}`)
})

test('a parked filament moved back by hand is where it was left when its gate is selected again', () => {
  const r = stream(0)
  const select = (previous, gate) => {
    event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate'], value: gate }] })
    event(r, 'gate_changed', { previous_gate: previous, gate, unit: 'unit0' })
  }
  const parked = r.snapshot().tips[0]
  move(r, -30, { motor_mode: 'gear', motors: ['gear'] })
  assert.equal(r.snapshot().tips[0], parked - 30)
  select(0, 1)
  select(1, 0)
  assert.equal(r.snapshot().tips[0], parked - 30)
  // So is one fed by hand into a gate that is still marked empty
  const status = Array(r.facts.printer.mmu_machine.num_gates).fill(1)
  status[0] = 0
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate_status'], value: status }] })
  move(r, 20, { motor_mode: 'gear', motors: ['gear'] })
  const left = r.snapshot().tips[0]
  select(0, 1)
  select(1, 0)
  assert.equal(r.snapshot().tips[0], left)
})

// A BoxTurtle gate that homes on the shared exit, its filament parked by a preload behind it
function parkedGate() {
  const r = new TelemetryReplay()
  r.feed(structuredClone(fixture('boxturtle-eject')[0]))
  return r
}
const handMove = (r, id, d, fields = {}) =>
  event(r, 'movement_start', {
    move_id: id,
    label: 'Test move',
    source: 'move_filament',
    unit: r.facts.printer.mmu.unit,
    gate: 0,
    motor_mode: 'gear',
    motors: ['gear'],
    requested_mm: d,
    speed_mm_s: 10,
    homing: false,
    ...fields,
  })
test('a parked filament fed by hand is within the move of a sensor it sets off', () => {
  const r = parkedGate(),
    home = r.snapshot().sensors['unit0:mmu_shared_exit'].position
  const fed = (triggered) => {
    handMove(r, 1, 30)
    event(r, 'movement_outcome', { move_id: 1, actual_mm: 30, sensors: { 'unit0:mmu_shared_exit': triggered } })
    return r.tips[0]
  }
  // Further than the scene has the sensor, which stays clear: the filament has not reached it
  for (let i = 0; i < 6; i++) assert.ok(fed(false) <= home)
  assert.ok(fed(true) >= home && r.tips[0] <= home + 30)
})
test('a move begun inside another ends that one where it had got to', () => {
  const r = parkedGate(),
    parked = r.tips[0]
  handMove(r, 1, 10)
  handMove(r, 2, 10, { label: 'Final parking' })
  event(r, 'movement_outcome', { move_id: 2, actual_mm: 10 })
  event(r, 'movement_outcome', { move_id: 1, actual_mm: 10 })
  assert.equal(r.tips[0], parked + 20)
  const moves = visibleSteps(r.events).filter((step) => step.kind === 'movement')
  assert.deepEqual(
    moves.map((step) => [step.label, step.state.tips[0]]),
    [
      ['Test move', parked + 10],
      ['Final parking', parked + 20],
    ],
  )
})
test('a filament a sensor already has is moved on by hand from where it is, in a gate still marked empty', () => {
  const r = parkedGate(),
    parked = r.tips[0]
  assert.equal(r.snapshot().sensors.mmu_exit_0.state, true)
  const status = [...r.facts.printer.mmu.gate_status]
  status[0] = 0
  event(r, 'state_delta', { changes: [{ path: ['printer', 'mmu', 'gate_status'], value: status }] })
  handMove(r, 1, 30)
  event(r, 'movement_outcome', { move_id: 1, actual_mm: 30 })
  assert.equal(r.tips[0], parked + 30)
})
test('a homing move that never triggers its sensor leaves the filament short of it, with nothing compressed', () => {
  const name = 'default:extruder',
    outcome = { homed: false, status: 'not_homed', sensors: { [name]: false } }
  const fields = { motor_mode: 'gear', motors: [], homing: true, trigger_state: true, endstop: name, outcome }
  const r = stream(0),
    parked = r.snapshot().tips[0]
  move(r, 1000, fields)
  assert.ok(r.snapshot().tips[0] < r.snapshot().sensors[name].position)
  assert.equal(r.snapshot().bowden_unabsorbed_mm, 0)
  // An empty gate has no filament for the gear to move
  const empty = stream(0)
  empty.facts.printer.mmu.gate_status = [0]
  move(empty, 1000, fields)
  assert.equal(empty.snapshot().tips[0], parked)
})
