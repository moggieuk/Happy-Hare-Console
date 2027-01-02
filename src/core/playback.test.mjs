/*
 * Happy Hare Console
 * Tests: playback
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for playback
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
  parkedTipShown,
  syncIndicatorSide,
  bowdenAttachment,
  BOWDEN_EXIT_X,
  EXTRUDER_X,
  bowdenLane,
  bowdenLaneOffset,
  gateSelectionLit,
  tweenTo,
  rackGrid,
  rackIdleReturn,
  rackReturnsFor,
  bufferFade,
} from './scene-geometry.ts'
import {
  clearLabelY,
  parkedSpan,
  dimensionFollowsTip,
  filamentAbsent,
  sceneLinksActive,
  directFeedDistance,
} from './parking.ts'
import { timelineMarkers, nfcScan, scanMove } from './steps.ts'
import { homingHold } from './playback-timing.ts'
import { spoolTooltip } from './trace-text.ts'
import {
  movingTip,
  drawnStart,
  withdrawTip,
  pastHomeDistance,
  bladeDrawnPosition,
  heldAtGears,
  heldByGateSensors,
} from './filament-motion.ts'

test('a position past the gate homing endstop is drawn from where that endstop is drawn', () => {
  const path = (mm) => mm * 2
  assert.equal(pastHomeDistance(55, 20, 300, path), 370)
  assert.equal(pastHomeDistance(20, 20, 300, path), 300)
  assert.equal(pastHomeDistance(55, 20, 300, path, 720), 357) // faded out by the extruder entry, as an encoder gate's filament is
})
test('timeline labels distinguish loads, unloads and requested toolchanges', () => {
  const marker = (command, tool, label = command) => ({ kind: 'toolchange', telemetry: { command, tool, label } })
  const events = [
    marker('MMU_LOAD', 1),
    { kind: 'movement' },
    marker('MMU_UNLOAD', 1),
    marker('MMU_CHANGE_TOOL', 1, 'MMU_CHANGE_TOOL TOOL="5"'),
    marker('MMU_CHANGE_TOOL', 5, 'MMU_CHANGE_TOOL GATE=2'),
    { kind: 'state', state: { tool: 3 } },
  ]
  assert.deepEqual(timelineMarkers(events), [
    { index: 0, label: 'T1' },
    { index: 2, label: 'U' },
    { index: 3, label: 'T5' },
    { index: 4, label: 'T3' },
  ])
})
test('timeline retains ticks but omits labels at thirty operations', () => {
  const events = Array.from({ length: 31 }, () => ({ kind: 'toolchange', telemetry: { command: 'MMU_LOAD', tool: 0 } }))
  assert.ok(timelineMarkers(events.slice(0, 29)).every((marker) => marker.label === 'T0'))
  for (const count of [30, 31]) {
    const markers = timelineMarkers(events.slice(0, count))
    assert.equal(markers.length, count)
    assert.ok(markers.every((marker) => marker.label === ''))
  }
})
import {
  coneSeat,
  offcutSpan,
  gateTransition,
  motionFraction,
  syncForDisplay,
  interpolate,
  constrainFilament,
  homingTarget,
  homingPulse,
  bladeStroke,
} from './filament-motion.ts'
import {
  parkedAnchor,
  parkingDimensions,
  parkingSpanEnd,
  encoderParkOffset,
  separatedPark,
  sensorParkReach,
  preloadReach,
  sharedParkReach,
  switchFilamentDistance,
  encoderFilamentDistance,
  toolheadReferences,
  coolingTubeMeasurements,
  cutMeasurements,
  dimensionParameter,
  lastEncoderReading,
  encoderReference,
  gateDevicePositions,
  mergedDevicePositions,
  exitReference,
} from './parking.ts'
import {
  changeRows,
  stepHeading,
  excessFilamentLabel,
  traceText,
  bowdenLengthLabel,
  bowdenMaxLabel,
} from './trace-text.ts'
import {
  virtualSelectorLayout,
  toolheadProgress,
  toolheadDrawingRange,
  bufferSpringPath,
  bufferPiston,
  gearAngle,
  branchFade,
} from './scene-geometry.ts'
import { playbackFrame, duration } from './playback-timing.ts'
import { visibleSteps, toolchangeIndex, annotatedStep } from './steps.ts'
import { CommandHistory } from './command-history.ts'
import { purgeColor, purgeOutletColor, purgeCoils, purgeStrandLength } from './purge.ts'
const state = (tip, on) => ({
  gate: 0,
  tips: [tip],
  tails: [null],
  motors: { gear: tip },
  devices: { encoder: { distance: tip } },
  buffers: {},
  sensors: { toolhead: { state: on, position: 5 } },
})
test('sensor crosses at geometric position with exact endpoints', () => {
  const e = { before: state(0, false), state: state(10, true) }
  assert.equal(interpolate(e, 0.4).sensors.toolhead.state, false)
  assert.equal(interpolate(e, 0.6).sensors.toolhead.state, true)
  assert.equal(interpolate(e, 0.6).tips[0], 6)
  assert.equal(interpolate(e, 0.6).devices.encoder.distance, 6)
  assert.strictEqual(interpolate(e, 0), e.before)
  assert.strictEqual(interpolate(e, 1), e.state)
})
test('reverse homing clears the sensor and disabled/overridden states stay authoritative', () => {
  const e = { before: state(10, true), state: state(0, false) }
  assert.equal(interpolate(e, 0.6).sensors.toolhead.state, false)
  e.before.sensors.toolhead.state = null
  e.state.sensors.toolhead.state = null
  assert.equal(interpolate(e, 0.5).sensors.toolhead.state, null)
  e.before.sensors.toolhead.state = false
  e.state.sensors.toolhead.state = false
  assert.equal(interpolate(e, 0.1).sensors.toolhead.state, false)
})
test('duration follows recorded time or travel and speed', () => {
  assert.equal(duration({ kind: 'movement', duration: 2 }), 2000)
  assert.equal(duration({ kind: 'movement', distance: 300, speed: 100 }), 3000)
  assert.equal(duration({ kind: 'state' }), 0)
})

test('speed controls playback independently of console pacing', () => {
  const event = { kind: 'movement', distance: 200, speed: 100, duration: 99 }
  assert.equal(duration(event), 2000)
  assert.equal(duration({ ...event, speed: 200 }), 1000)
})
test('only fast Bowden travel plays two or four times faster when compressed, in either direction', () => {
  const before = { ...state(0, false), layout: { extruder_entry: 1000, toolhead: 1060 } }
  const after = { ...before, tips: [1000] }
  const e = { kind: 'movement', distance: 1000, speed: 200, fast_bowden: true, before, state: after }
  const expected = 5000 / 4
  assert.ok(Math.abs(duration(e, 4) - expected) < 1e-9)
  assert.ok(Math.abs(duration({ ...e, distance: -1000, before: after, state: before }, 4) - expected) < 1e-9)
  assert.ok(Math.abs(duration(e, 2) - 2500) < 1e-9)
  assert.equal(duration(e), 5000)
  assert.equal(duration({ ...e, homing: 1 }, 4), 5000)
  assert.equal(duration({ ...e, fast_bowden: false }), 5000)
})

test('collision reaches hard stop at travel pace and holds while motors continue', () => {
  const e = {
    before: state(0, false),
    state: state(4, false),
    raw_before: state(0, false),
    raw_state: state(20, false),
  }
  e.state.motors.gear = 20
  assert.equal(interpolate(e, 0.1).tips[0], 2)
  assert.equal(interpolate(e, 0.5).tips[0], 4)
  assert.equal(interpolate(e, 0.5).motors.gear, 10)
  assert.equal(interpolate(e, 1).tips[0], 4)
  assert.equal(interpolate(e, 0.5).sensors.toolhead.state, false)
})

test('purge starts after nozzle contact', () => {
  const e = {
    before: { ...state(0, false), extruded_mm: 0 },
    state: { ...state(5, false), layout: { nozzle: 5 }, extruded_mm: 10 },
  }
  assert.equal(interpolate(e, 0.2).extruded_mm, 0)
  assert.equal(interpolate(e, 0.5).extruded_mm, 2.5)
})

test('nozzle retract releases coil while preserving deposited amount', () => {
  const a = { ...state(5, false), extruded_mm: 10, purge_base_mm: 0, nozzle_color: 'ff00ff' }
  const b = { ...state(3, false), extruded_mm: 10, purge_base_mm: 10, nozzle_color: '00ffff' }
  const mid = interpolate({ before: a, state: b }, 0.5)
  assert.equal(mid.purge_drop, 0.5)
  assert.equal(mid.extruded_mm, 10)
  assert.equal(mid.purge_base_mm, 0)
  assert.equal(mid.nozzle_color, 'ff00ff')
})

test('reverse homing reconciles schematic offset without passing the sensor', () => {
  const e = {
    before: state(22.9, true),
    state: state(4.999, false),
    raw_before: state(35, true),
    raw_state: state(4.999, false),
    homing_anchor: true,
  }
  let previous = 22.9
  for (let i = 0; i <= 100; i++) {
    const tip = interpolate(e, i / 100).tips[0]
    assert.ok(tip >= 4.999 && tip <= previous)
    previous = tip
  }
  assert.ok(Math.abs(interpolate(e, 0.5).tips[0] - 13.9495) < 1e-9)
})

test('gear rim travel matches local filament travel rather than an arbitrary angle', () => {
  assert.ok(Math.abs(gearAngle((2 * Math.PI * 19) / 3, 3) - 360) < 1e-9)
  assert.equal(gearAngle(0, 3), 0)
  assert.ok(Math.abs(gearAngle(-10, 2) + gearAngle(10, 2)) < 1e-9)
})

test('purge playback is half speed without changing ordinary movement pacing', () => {
  const move = { kind: 'movement', distance: 10, speed: 5, before: { extruded_mm: 2 }, state: { extruded_mm: 12 } }
  assert.equal(duration(move), 4000)
  move.state.extruded_mm = 2
  assert.equal(duration(move), 2000)
})

test('command history traverses commands and restores the unfinished draft', () => {
  const h = new CommandHistory()
  assert.equal(h.navigate(-1, 'draft'), 'draft')
  h.add('MMU_HOME')
  h.add('MMU_LOAD')
  h.add('MMU_LOAD')
  assert.equal(h.navigate(-1, 'MMU_TEST '), 'MMU_LOAD')
  assert.equal(h.navigate(-1, ''), 'MMU_HOME')
  assert.equal(h.navigate(-1, ''), 'MMU_HOME')
  assert.equal(h.navigate(1, ''), 'MMU_LOAD')
  assert.equal(h.navigate(1, ''), 'MMU_TEST ')
  h.add('MMU_UNLOAD')
  assert.equal(h.navigate(-1, ''), 'MMU_UNLOAD')
})
test('trace describes homing results and requested motion without losing the endstop', () => {
  const e = {
    seq: 29,
    time: 1444.505,
    kind: 'movement',
    telemetry: { start: { motor_mode: 'gear' } },
    homing: 1,
    homed: true,
    distance: 14.5,
    requested: 25,
    speed: 80,
    acceleration: 400,
    endstop: 'extruder',
  }
  assert.equal(
    traceText(e),
    '29 · 1444.51s · homing move · GEAR: Homed after 14.5mm | requested: dist=25.0 · speed=80.0 · accel=400.0 · endstop=extruder',
  )
  assert.match(traceText({ ...e, homed: false, distance: 25 }), /Did not home after 25.0mm/)
  assert.match(traceText({ ...e, homed: null }), /result unknown/)
})
test('trace formats synced, extruder, fallback and state events', () => {
  const e = {
    seq: 31,
    time: 1444.705,
    kind: 'movement',
    telemetry: { start: { motor_mode: 'synced' } },
    distance: 25,
    speed: 80,
    acceleration: 400,
  }
  assert.equal(traceText(e), '31 · 1444.70s · move · SYNCED GEAR+EXTRUDER: dist=25.0mm · speed=80.0 · accel=400.0')
  assert.equal(
    traceText({ ...e, telemetry: null, motors: { extruder: 2.5 }, distance: 2.5, speed: 5, acceleration: null }),
    '31 · 1444.70s · move · EXTRUDER: dist=2.5mm · speed=5.0',
  )
  assert.equal(
    traceText({ seq: 33, time: 1445.105, kind: 'state', label: 'IN BOWDEN' }),
    '33 · 1445.11s · state changed · IN BOWDEN',
  )
})

test('sensor pulses only successful homes and distinguishes reverse travel', () => {
  const e = {
    kind: 'movement',
    homing: 1,
    homed: true,
    endstop: 'extruder',
    requested: 25,
    state: { sensors: { 'unit0:mmu_extruder': { position: 700 } }, active_sensors: ['unit0:mmu_extruder'] },
  }
  assert.equal(homingTarget({ ...e, homed: null }), 'unit0:mmu_extruder')
  assert.equal(homingTarget({ ...e, homed: false }), 'unit0:mmu_extruder')
  assert.equal(homingTarget({ ...e, homing: 0 }), null)
  assert.equal(homingTarget(null), null)
  assert.deepEqual(homingPulse(e), { sensor: 'unit0:mmu_extruder', reverse: false })
  assert.equal(homingPulse({ ...e, requested: -25 }).reverse, true)
  assert.equal(homingPulse({ ...e, homed: false }), null)
  assert.equal(homingPulse({ ...e, homed: null }), null)
  assert.equal(homingPulse({ ...e, homing: 0 }), null)
  assert.equal(homingPulse({ ...e, endstop: 'encoder' }), null)
})

test('blade crosses and retracts only for its explicit cut event', () => {
  const e = { kind: 'cut', cutter: 'toolhead' }
  assert.equal(duration(e), 650)
  assert.equal(bladeStroke(e, 0, 'toolhead'), 0)
  assert.equal(bladeStroke(e, 0.5, 'toolhead'), 1)
  assert.equal(bladeStroke(e, 1, 'toolhead'), 0)
  assert.equal(bladeStroke(e, 0.5, 'mmu'), 0)
  assert.equal(bladeStroke({ kind: 'movement' }, 0.5, 'toolhead'), 0)
})

test('Bowden label follows recorded unit, gate and calibration', () => {
  const s = {
    unit: 'unit0',
    gate: 0,
    configuration: {
      calibration: {
        unit0: { bowden_lengths: { 0: 550, 1: 625.25 } },
        unit1: { bowden_lengths: { 2: 700 } },
      },
    },
  }
  assert.equal(bowdenLengthLabel(s), 'Bowden · 550mm')
  assert.equal(bowdenLengthLabel({ ...s, gate: 1 }), 'Bowden · 625.3mm')
  assert.equal(bowdenLengthLabel({ ...s, unit: 'unit1', gate: 2 }), 'Bowden · 700mm')
  const updated = structuredClone(s)
  updated.configuration.calibration.unit0.bowden_lengths['0'] = 560
  assert.equal(bowdenLengthLabel(updated), 'Bowden · 560mm')
  assert.equal(bowdenLengthLabel(s), 'Bowden · 550mm')
  for (const length of [0, -1, null, undefined]) {
    updated.configuration.calibration.unit0.bowden_lengths['0'] = length
    assert.equal(bowdenLengthLabel(updated), 'Bowden · Uncalibrated')
  }
  assert.equal(bowdenLengthLabel({ ...s, gate: -1 }), 'Bowden · Uncalibrated')
  assert.equal(bowdenLengthLabel({}), 'Bowden · Uncalibrated')
})

test('toolhead measurements use nozzle zero and recorded geometry', () => {
  const s = {
    layout: { nozzle: 780, extruder_entry: 700, extruder_gears: 708 },
    cutters: [
      { kind: 'toolhead', position: 728 },
      { kind: 'mmu', position: 10 },
    ],
    active_sensors: ['extruder', 'toolhead'],
    sensors: { extruder: { position: 700 }, toolhead: { position: 718 }, 'unit1:toolhead': { position: 720 } },
  }
  const refs = toolheadReferences(s)
  assert.deepEqual(
    refs.map((r) => [r.label, r.distance]),
    [
      ['Nozzle', 0],
      ['Extruder entry', 72],
      ['Blade', 52],
      ['Extruder sensor', 80],
      ['Toolhead sensor', 62],
    ],
  )
  assert.equal(refs.find((r) => r.label === 'Extruder sensor').gap, 8)
  assert.deepEqual(toolheadReferences({}), [])
  const changed = structuredClone(s)
  changed.cutters[0].position = 695
  assert.equal(toolheadReferences(changed).find((r) => r.label === 'Blade').distance, 85)
  assert.equal(toolheadReferences(s).find((r) => r.label === 'Blade').distance, 52)
})

test('cooling tube length starts at the configured cooling position', () => {
  const s = {
    unit: 'unit0',
    units: ['unit0'],
    layout: { nozzle: 780 },
    configuration: {
      parameters: { 0: { form_tip_macro: '_MMU_FORM_TIP' } },
      macros: {
        'macro:_MMU_FORM_TIP_VARS:cooling_tube_position': 35,
        'macro:_MMU_FORM_TIP_VARS:cooling_tube_length': 15,
      },
    },
  }
  assert.deepEqual(coolingTubeMeasurements(s), { position: 35, length: 15, start: 745, end: 730 })
  s.configuration.parameters[0].form_tip_macro = '_MMU_CUT_TIP'
  assert.equal(coolingTubeMeasurements(s), null)
  // Another macro with the same variables is not measured
  s.configuration.macros = { 'macro:MY_TIP:cooling_tube_position': 35, 'macro:MY_TIP:cooling_tube_length': 15 }
  s.configuration.parameters[0].form_tip_macro = 'MY_TIP'
  assert.equal(coolingTubeMeasurements(s), null)
  assert.equal(coolingTubeMeasurements({}), null)
})

test("how far a cut draws the filament back and pushes its fragment on is worked out as Happy Hare's cut macro does", () => {
  const cut = (vars, parameters = {}, retracted = 0) =>
    cutMeasurements({
      unit: 'unit0',
      units: ['unit0'],
      layout: { nozzle: 780 },
      filament: { retracted_length: retracted },
      configuration: {
        parameters: {
          0: {
            form_tip_macro: '_MMU_CUT_TIP',
            toolhead_extruder_to_nozzle: 72,
            toolhead_residual_filament: 2,
            ...parameters,
          },
        },
        macros: Object.fromEntries(
          Object.entries(vars).map(([name, value]) => [`macro:_MMU_CUT_TIP_VARS:${name}`, value]),
        ),
      },
    })
  // Before the gears: pushed the whole pushback from the blade
  const before = { blade_pos: 92, retract_length: 50, pushback_length: 25, rip_length: 1, cutter_before_extruder: true }
  assert.deepEqual(cut(before), {
    fragment: 42,
    pushback: 25,
    retract: 50,
    nozzle: 780,
    blade: 688,
    drawn: 730,
    pushed: 713,
    rest: 755,
  })
  // Past the gears: the rip is taken from the push
  const past = { blade_pos: 37.5, retract_length: 32.5, pushback_length: 15, rip_length: 1 }
  assert.deepEqual(cut(past), {
    fragment: 5,
    pushback: 15,
    retract: 32.5,
    nozzle: 780,
    blade: 742.5,
    drawn: 747.5,
    pushed: 756.5,
    rest: 761.5,
  })
  // Drawn back further than the retract already: the fragment is what is left above that, and nothing is pushed
  assert.deepEqual(cut(past, {}, 35), {
    fragment: 0.5,
    pushback: 0,
    retract: 32.5,
    nozzle: 780,
    blade: 742.5,
    drawn: 747.5,
    pushed: 742.5,
    rest: 743,
  })
  // A blade set beyond the gears it is said to be past, and another macro with the same variables
  assert.equal(cut({ ...past, blade_pos: 80 }), null)
  assert.equal(cut(past, { form_tip_macro: 'MY_CUT' }), null)
})

test('dimension shortcuts select the parameter or configured macro variable', () => {
  const s = {
    unit: 'unit0',
    units: ['unit0'],
    configuration: {
      parameters: { 0: { form_tip_macro: '_MMU_FORM_TIP' } },
      macros: {
        'macro:_MMU_FORM_TIP_VARS:cooling_tube_length': 10,
        'macro:_MMU_FORM_TIP_VARS:cooling_tube_position': 35,
      },
    },
  }
  assert.equal(dimensionParameter(s, 'cooling-tube-length'), 'macro:_MMU_FORM_TIP_VARS:cooling_tube_length')
  assert.equal(dimensionParameter(s, 'cooling-tube'), 'macro:_MMU_FORM_TIP_VARS:cooling_tube_position')
  assert.equal(dimensionParameter(s, 'extruder-sensor'), 'toolhead_entry_to_extruder')
  assert.equal(dimensionParameter(s, 'bowden'), 'calibrated_bowden_length')
  assert.equal(dimensionParameter(s, 'nozzle'), null)
  s.configuration.parameters[0].form_tip_macro = '_MMU_CUT_TIP'
  s.configuration.macros['macro:_MMU_CUT_TIP:blade_pos'] = 52
  assert.equal(dimensionParameter(s, 'blade'), 'macro:_MMU_CUT_TIP:blade_pos')
  s.configuration.macros['macro:_MMU_CUT_TIP:retract_length'] = 30
  s.configuration.macros['macro:_MMU_CUT_TIP:pushback_length'] = 15
  assert.equal(dimensionParameter(s, 'cut-fragment'), 'macro:_MMU_CUT_TIP:retract_length')
  assert.equal(dimensionParameter(s, 'pushback'), 'macro:_MMU_CUT_TIP:pushback_length')
  assert.equal(dimensionParameter(s, 'blade-position'), null)
  s.configuration.macros['macro:_MMU_SERVO_CUTTER_VARS:blade_pos'] = 35
  assert.equal(dimensionParameter(s, 'blade-position'), 'macro:_MMU_SERVO_CUTTER_VARS:blade_pos')
  assert.equal(dimensionParameter(s, 'cut-length'), null)
  s.configuration.macros['macro:_MMU_SERVO_CUTTER_VARS:cut_length'] = 10
  assert.equal(dimensionParameter(s, 'cut-length'), 'macro:_MMU_SERVO_CUTTER_VARS:cut_length')
  assert.equal(dimensionParameter(s, 'cooling-tube-length'), null)
})

test('encoder reading persists through states and respects replay and unit', () => {
  const events = [
    {
      state: { unit: 'unit0', devices: { 'unit0:encoder': { encoder_pos: 12.3 } } },
      telemetry: { outcome: { encoder_mm: 2 } },
    },
    { state: { unit: 'unit0' } },
    {
      state: { unit: 'unit0', devices: { 'unit0:encoder': { encoder_pos: 15.3 } } },
      telemetry: { outcome: { encoder_mm: 3 } },
    },
  ]
  assert.equal(lastEncoderReading(events, events[1], 'unit0'), 12.3)
  assert.equal(lastEncoderReading(events, events[2], 'unit0'), 15.3)
  assert.equal(lastEncoderReading(events, events[0], 'unit1'), null)
})
test('a status subscription shows the encoder reading its current state holds', () => {
  assert.equal(
    lastEncoderReading([], undefined, 'unit0', { unit: 'unit0', devices: { 'unit0:encoder': { encoder_pos: 41.5 } } }),
    41.5,
  )
  assert.equal(lastEncoderReading([], undefined, 'unit0', { unit: 'unit0', devices: {} }), null)
})
test('cut fragment stays on retraction and moves only after contact', () => {
  const a = { ...state(60, false), layout: { nozzle: 100 }, retained_segment: { start: 70, end: 100, color: 'ff0000' } }
  const b = { ...a, tips: [40] }
  assert.deepEqual(interpolate({ before: a, state: b }, 0.5).retained_segment, a.retained_segment)
  const c = { ...a, tips: [80], retained_segment: { start: 80, end: 100, color: 'ff0000' } }
  assert.equal(interpolate({ before: a, state: c }, 0.25).retained_segment.start, 70)
  assert.equal(interpolate({ before: a, state: c }, 0.75).retained_segment.start, 75)
})

test('cut shortening happens at the blade stroke rather than sliding the fragment out', () => {
  const before = state(100, false),
    after = { ...state(60, false), retained_segment: { start: 60, end: 100 } }
  const event = { kind: 'cut', before, state: after }
  assert.strictEqual(interpolate(event, 0.2), before)
  assert.strictEqual(interpolate(event, 0.5), after)
})

test('purge blends through the final retained volume and deposited coils retain their colors', () => {
  const s = {
    purge_transition: { start_mm: 0, retained_mm: 7, mix_mm: 2, old_color: 'ff0000', new_color: '0000ff' },
    extruded_mm: 8,
  }
  assert.equal(purgeColor(s, 5), 'ff0000')
  assert.equal(purgeColor(s, 6), '800080')
  assert.equal(purgeColor(s, 7), '0000ff')
  const before = purgeCoils(s, 1.75),
    after = purgeCoils({ ...s, extruded_mm: 20 }, 1.75)
  assert.equal(before.coils[0].color, after.coils[0].color)
  assert.equal(after.coils.at(-1).color, '0000ff')
  assert.equal(purgeCoils({ ...s, extruded_mm: 0.6 }, 1.75).coils.length, 0)
})

test('nozzle diameter converts feed length by volume without moving color boundaries', () => {
  assert.equal(purgeStrandLength(4), 76.5625)
  assert.equal(purgeStrandLength(4, 0.8), 19.140625)
  assert.equal(purgeStrandLength(4, 0.1), 1225)
  const s = {
    extruded_mm: 4,
    purge_transition: { start_mm: 0, retained_mm: 7, mix_mm: 2, old_color: 'ff0000', new_color: '0000ff' },
  }
  for (const diameter of [0.1, 0.2, 0.4, 0.6, 0.8]) {
    assert.ok(purgeCoils(s, diameter).coils.every((coil) => coil.color === 'ff0000'))
  }
  assert.notEqual(purgeCoils(s, 0.4).layers, purgeCoils(s, 0.8).layers)
})

test('G1 extrusions have their own trace type while MMU moves retain move', () => {
  const event = { seq: 1, time: 0, kind: 'movement', distance: 2, speed: 5 }
  assert.match(traceText({ ...event, source: 'mmu_gcode' }), / · G1 · /)
  assert.match(traceText(event), / · move · /)
})
test('tip shape follows retraction and cut switches ownership at blade contact', () => {
  const a = { ...state(100, false), tip_shapes: ['square'] }
  const b = { ...state(90, false), tip_shapes: ['cone'] }
  assert.deepEqual(interpolate({ before: a, state: b }, 0.5).tip_shapes, ['cone'])
  const cut = {
    kind: 'cut',
    before: b,
    state: { ...b, tip_shapes: ['square'], retained_segment: { tip_shape: 'cone' } },
  }
  assert.deepEqual(interpolate(cut, 0.3).tip_shapes, ['cone'])
  assert.deepEqual(interpolate(cut, 0.5).tip_shapes, ['square'])
  assert.equal(interpolate(cut, 0.5).retained_segment.tip_shape, 'cone')
})

test('explicit CUT holds the blade until RELEASE', () => {
  assert.equal(bladeStroke({ kind: 'cut', cutter: 'toolhead', state: { cutter_pressed: true } }, 1, 'toolhead'), 1)
  assert.equal(bladeStroke({ kind: 'cut', cutter: 'mmu', state: { mmu_cutter_pressed: true } }, 1, 'mmu'), 1)
  assert.equal(bladeStroke({ kind: 'release', cutter: 'mmu', state: {} }, 1, 'mmu'), 0)
  assert.equal(bladeStroke({ kind: 'release', cutter: 'toolhead' }, 0.5, 'toolhead'), 0.5)
  assert.equal(bladeStroke({ kind: 'release', cutter: 'toolhead' }, 1, 'toolhead'), 0)
  assert.equal(duration({ kind: 'release' }), 650)
})

test('residual finishes changing color when its volume is replaced, including replay', () => {
  const plan = { start_mm: 10, retained_mm: 2, mix_mm: 2, old_color: '00ff00', new_color: 'ff0000' }
  const a = { ...state(100, true), layout: { nozzle: 100 }, extruded_mm: 10, purge_transition: plan }
  const b = { ...a, extruded_mm: 12, nozzle_color: 'ff0000' }
  assert.equal(purgeColor(a, 10), '00ff00')
  assert.equal(interpolate({ before: a, state: b }, 0.5).nozzle_color, '808000')
  assert.equal(purgeColor(b, 12), 'ff0000')
  assert.equal(purgeColor({ ...b, purge_transition: { ...plan, retained_mm: 0, mix_mm: 0 } }, 10), 'ff0000')
})

test('retained fragment starts purge only when its front reaches the residual', () => {
  const a = {
    ...state(10, false),
    layout: { nozzle: 50 },
    filament: { residual_mm: 2 },
    extruded_mm: 0,
    retained_segment: { start: 20, end: 30, color: 'ff0000' },
  }
  const b = { ...a, tips: [50], extruded_mm: 12, retained_segment: null }
  assert.equal(interpolate({ before: a, state: b }, 0.5).extruded_mm, 0)
  assert.equal(interpolate({ before: a, state: b }, 0.75).extruded_mm, 2)
  assert.equal(interpolate({ before: a, state: b }, 1).extruded_mm, 12)
})

test('stationary extruder holds the nozzle tip through both gear wiggle directions', () => {
  for (const delta of [0.8, -0.8]) {
    const a = state(100, true),
      b = state(100, true)
    const event = { before: a, state: b, raw_before: state(110, true), raw_state: state(110 + delta, true) }
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) assert.equal(interpolate(event, fraction).tips[0], 100)
  }
})

test('buffer consumes overtravel before leaving its stop', () => {
  const snapshot = (total) => ({
    ...state(800, false),
    unit: 'unit0',
    bowden_unabsorbed_mm: Math.max(0, total - 12),
    devices: {
      'unit0:buffer': {
        displacement: total,
        travel: Math.min(12, total),
        maximum: 12,
        excess: Math.max(0, total - 12),
        value: 1,
      },
    },
  })
  const e = { before: snapshot(15), state: snapshot(9) }
  assert.equal(interpolate(e, 0.25).devices['unit0:buffer'].travel, 12)
  assert.equal(interpolate(e, 0.25).bowden_unabsorbed_mm, 1.5)
  assert.equal(interpolate(e, 0.5).devices['unit0:buffer'].travel, 12)
  assert.equal(interpolate(e, 0.75).devices['unit0:buffer'].travel, 10.5)
  assert.equal(interpolate(e, 0.75).bowden_unabsorbed_mm, 0)
})

test('buffer piston honors centered switches, spring rest, analog readings and stops', () => {
  const d = { maximum: 12, range: 8, rest: 0, travel: 6, displacement: 6, occupied: true }
  assert.equal(bufferPiston(d, true, false).position, 2)
  assert.equal(bufferPiston(d, false, true).position, 10)
  for (const rest of [0, 6, 12]) assert.equal(bufferPiston({ ...d, occupied: false, rest }).position, rest)
  assert.equal(bufferPiston({ ...d, proportional: true, value: 0.5 }).position, 8)
  assert.equal(bufferPiston({ ...d, proportional: true, value: -1 }).position, 2)
  assert.equal(bufferPiston({ ...d, proportional: true, value: 1, displacement: 11 }).position, 11)
  const beyond = bufferPiston({ ...d, travel: 12, displacement: 15 })
  assert.equal(beyond.position, 12)
  assert.equal(beyond.excess, 3)
  assert.equal(bufferPiston({ ...d, proportional: true, value: -1, displacement: -3 }).position, 0)
})

test('spring coils keep attached endpoints and finite geometry at either travel limit', () => {
  for (const [wall, edge] of [
    [428, 441.2],
    [428, 498.8],
    [512, 441.2],
    [512, 498.8],
    [428, 429],
    [428, 428],
  ]) {
    const path = bufferSpringPath(wall, edge)
    assert.ok(path.startsWith(`M${wall} 52.5 H`))
    assert.ok(path.endsWith(` H${edge}`))
    assert.equal((path.match(/ C/g) || []).length, 10)
    assert.ok(!/NaN|Infinity/.test(path))
  }
})

test('purge coil spacing scales with strand diameter while pile height stays bounded', () => {
  let previousCount = Infinity
  for (const diameter of [0.1, 0.2, 0.4, 0.6, 0.8]) {
    // Compare the same point in the pile cycle for each nozzle.
    const feed = 25 / purgeStrandLength(1, diameter)
    const pile = purgeCoils({ extruded_mm: feed }, diameter)
    assert.ok(pile.coils.length < previousCount)
    assert.ok(Math.abs(pile.pitch - 4 * diameter * 1.15) < 1e-9)
    assert.ok(pile.layers * pile.pitch <= 32)
    previousCount = pile.coils.length
  }
})

test('gate selection eases between lanes without interpolating physical filament travel', () => {
  const before = { gate: 0, tips: [-20, -30], gate_colors: ['ff0000', '0000ff'] }
  const state = { ...before, gate: 1 }
  const event = { kind: 'gate_changed', before, state }
  assert.equal(duration(event), 1980)
  const frame = (t) => playbackFrame(event, t, duration(event)).state
  assert.equal(frame(370).gate_full_opacity, 0.5)
  assert.equal(frame(370).gate_focus, 0)
  assert.equal(frame(990).gate_full_opacity, 0)
  assert.equal(frame(990).gate_focus, 0.5)
  assert.equal(frame(1610).gate_full_opacity, 0.5)
  assert.equal(frame(1610).gate_focus, 1)
  assert.equal(frame(1610).gate_retraction, 1)
  assert.equal(frame(1880).gate_full_opacity, 1)
  assert.equal(frame(1880).gate_retraction, 0.5)
  assert.equal(frame(1).gate_retraction > 0, true)
  assert.equal(frame(1979).gate_retraction > 0, true)
  assert.equal(frame(1980).gate, 1)
  assert.equal(interpolate(event, 0), before)
  assert.equal(interpolate(event, 1), state)
  assert.equal(interpolate(event, 0.5).gate_focus, 0.5)
  assert.deepEqual(interpolate(event, 0.5).tips, before.tips)
  assert.equal(interpolate(event, 0.125).gate_focus, 0)
  assert.equal(interpolate(event, 0.125).gate_retraction, 0.5)
  assert.equal(interpolate(event, 0.5).gate_retraction, 1)
  assert.equal(interpolate(event, 0.875).gate_focus, 1)
  assert.equal(interpolate(event, 0.875).gate_retraction, 0.5)
  assert.deepEqual(interpolate(event, 0.875).tips, state.tips)
})

test('encoder reference follows configured endstop and signed offset', () => {
  const sensors = [
    ['unit0:mmu_shared_exit', { position: 0 }],
    ['unit0:mmu_exit_2', { position: -20 }],
  ]
  const state = { gate: 2, encoder_reference: { endstop: 'mmu_shared_exit', offset: 15 } }
  assert.deepEqual(encoderReference(state, sensors), { name: 'unit0:mmu_shared_exit', offset: 15 })
  state.encoder_reference = { endstop: 'mmu_exit', offset: -12 }
  assert.deepEqual(encoderReference(state, sensors), { name: 'unit0:mmu_exit_2', offset: -12 })
  assert.equal(encoderReference(state, sensors.slice(0, 1)), null)
  state.encoder_reference.endstop = 'encoder'
  assert.equal(encoderReference(state, sensors), null)
  assert.equal(dimensionParameter(state, 'encoder-offset'), 'gate_endstop_to_encoder')
})

test('device stack collapses absent sensors and keeps signed encoder ordering', () => {
  const sensors = [
    ['mmu_exit_0', { position: 0 }],
    ['unit0:mmu_shared_exit', { position: 150 }],
  ]
  const state = {
    gate: 0,
    unit: 'unit0',
    devices: { 'unit0:encoder': {} },
    encoder_reference: { endstop: 'mmu_shared_exit', offset: 10 },
  }
  assert.deepEqual(gateDevicePositions(state, sensors), { exit: 260, sharedExit: 228, encoder: 196 })
  assert.deepEqual(gateDevicePositions(state, sensors.slice(1)), { sharedExit: 260, encoder: 228 })
  state.encoder_reference.offset = -10
  assert.deepEqual(gateDevicePositions(state, sensors.slice(1)), { encoder: 260, sharedExit: 228 })
  assert.deepEqual(gateDevicePositions(state, []), { encoder: 260 })
  state.devices = {}
  assert.deepEqual(gateDevicePositions(state, sensors), { exit: 260, sharedExit: 228 })
  assert.deepEqual(gateDevicePositions(state, []), {})
})

test('a tip within the sensor tolerance of a clear sensor is clamped without a warning', () => {
  const sensor = { name: 'extruder', position: 20, state: false, tolerance: 1 }
  const near = constrainFilament(20.4, null, [sensor])
  assert.equal(near.tip, 20)
  assert.deepEqual(near.warnings, [])
  const far = constrainFilament(22, null, [sensor])
  assert.equal(far.tip, 20)
  assert.equal(far.warnings.length, 1)
  assert.equal(constrainFilament(20.4, null, [{ ...sensor, tolerance: undefined }]).warnings.length, 1)
})

test('presence constraints use sensor boundaries without freezing at the previous tip', () => {
  const sensor = { name: 'exit', position: 20, state: false }
  assert.equal(constrainFilament(30, null, [sensor]).tip, 20)
  assert.ok(constrainFilament(30, null, [sensor]).warnings.length)
  assert.equal(constrainFilament(30, null, [sensor]).tip, 20)
  assert.equal(constrainFilament(10, null, [{ ...sensor, state: true }]).tip, 20)
  assert.equal(constrainFilament(10, null, [{ ...sensor, state: true }]).tip, 20)
  assert.equal(constrainFilament(30, null, [{ ...sensor, enabled: false }]).tip, 30)
  assert.equal(constrainFilament(30, null, [{ ...sensor, state: null }]).tip, 30)
  assert.equal(constrainFilament(10, null, [{ ...sensor, state: true }], [{ start: 15, end: 25 }]).tip, 10)
  assert.equal(constrainFilament(30, 25, [sensor]).tip, 30)
  assert.equal(constrainFilament(19, null, [sensor], [], ['exit mismatch']).tip, 19)
})

test('excess filament distinguishes signed tension and compression', () => {
  assert.equal(excessFilamentLabel(-2), 'tension · -2.0mm')
  assert.equal(excessFilamentLabel(2), 'compression · +2.0mm')
})

test('toolchange navigation skips steps and uses strict adjacent markers', () => {
  const events = ['session', 'toolchange', 'movement', 'state', 'toolchange', 'movement'].map((kind) => ({ kind }))
  assert.equal(toolchangeIndex(events, 3, -1), 1)
  assert.equal(toolchangeIndex(events, 4, -1), 1)
  assert.equal(toolchangeIndex(events, 1, 1), 4)
  assert.equal(toolchangeIndex(events, 0, -1), -1)
  assert.equal(toolchangeIndex(events, 4, 1), -1)
})
test('manual navigation retains the selected step annotation', () => {
  const events = [
    { seq: 1, kind: 'movement', label: 'Load' },
    { seq: 2, kind: 'state', label: 'IN EXTRUDER' },
  ]
  assert.equal(annotatedStep(events, events[1], true), events[1])
  assert.equal(annotatedStep(events, events[0], true), events[0])
  assert.equal(annotatedStep(events, events[1], false), events[0])
  // A step called out over the scene is played for a while itself: the heading names it, not the move before it
  const called = { seq: 9, kind: 'state', label: 'Print started', callout: {} }
  assert.equal(annotatedStep([...events, called], called, false), called)
})

test('purge release has time to fall without shortening slower retractions', () => {
  const event = { kind: 'movement', distance: -2, speed: 20, before: { purge_base_mm: 0 }, state: { purge_base_mm: 4 } }
  assert.equal(duration(event), 650)
  assert.equal(duration({ ...event, speed: 1 }), 2000)
  assert.equal(duration({ ...event, state: { purge_base_mm: 0 } }), 120)
})

test('movement sync indication follows commanded motors from the first frame', () => {
  for (const mode of ['gear+extruder', 'synced', 'gear', 'extruder']) {
    const synced = ['gear+extruder', 'synced'].includes(mode)
    const e = {
      kind: 'movement',
      before: { ...state(0, false), synced: !synced },
      state: { ...state(10, true), synced },
      telemetry: { start: { motor_mode: mode } },
    }
    for (const fraction of [0, 0.01, 0.5, 0.99, 1])
      assert.equal(interpolate(e, fraction).synced, synced, `${mode} at ${fraction}`)
    assert.equal(e.before.synced, !synced)
  }
})

test('internal snapshots settle visible steps without changing animated travel', () => {
  const move = { seq: 1, kind: 'movement', label: 'Load', before: state(0, false), state: state(10, true) }
  const hidden = {
    seq: 2,
    kind: 'state',
    label: 'State changed',
    internal: true,
    state: { ...state(10, true), synced: false },
  }
  const next = {
    seq: 3,
    kind: 'state',
    label: 'IN EXTRUDER',
    telemetry: { event: 'filament_pos_changed' },
    state: state(10, true),
  }
  const steps = visibleSteps([move, hidden, next])
  assert.deepEqual(
    steps.map((e) => e.seq),
    [1, 3],
  )
  assert.equal(steps[0].state, move.state)
  assert.equal(interpolate(steps[0], 0.5).tips[0], 5)
  assert.equal(interpolate(steps[0], 1), hidden.state)
  assert.equal(steps[0].settled_state, hidden.state)
  assert.equal(move.settled_state, undefined)
  assert.equal(visibleSteps([move, { ...hidden, seq: 4, internal: true }])[0].settled_state, hidden.state)
})

test('successful reverse homing ignores the old false endpoint warning during animation', () => {
  const e = {
    kind: 'movement',
    homing: true,
    homed: true,
    distance: -10,
    endstop: 'toolhead',
    before: state(10, true),
    state: { ...state(0, false), sensor_conflicts: ['toolhead: movement past a clear sensor'] },
  }
  assert.equal(interpolate(e, 0.5).tips[0], 5)
  assert.deepEqual(interpolate(e, 0.5).sensor_conflicts, [])
  assert.equal(interpolate({ ...e, homed: false }, 0.5).sensor_conflicts.length, 1)
})

test('with no events to anchor it, as in the Live view, an encoder gate is drawn from its parked position as telemetry draws it', () => {
  const state = (tip, pos) => ({
    gate: 0,
    unit: 'unit0',
    tips: [tip],
    filament_pos: pos,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder', parking: -23, overshoot: 0 },
  })
  const scale = (p) => 200 + p * 0.8177374,
    parked = state(-3, 0),
    event = { seq: 0, kind: 'state', state: parked }
  const told = encoderFilamentDistance([{ seq: 0, kind: 'session', state: parked }], event, parked, -3, scale, 210)
  assert.equal(encoderFilamentDistance([], event, parked, -3, scale, 210, parkedAnchor(parked)), told)
  assert.equal(told, 192)
  const loading = state(300, 3)
  assert.equal(
    encoderFilamentDistance([], event, loading, 300, scale, 210, parkedAnchor(loading)),
    encoderFilamentDistance([{ seq: 0, kind: 'session', state: parked }], { seq: 5 }, loading, 300, scale, 210),
  )
})
test('a filament fed from the park passes the encoder where the encoder is drawn, as one re-homed at it does', () => {
  const state = (tip, pos) => ({
    gate: 0,
    unit: 'unit0',
    tips: [tip],
    filament_pos: pos,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder', parking: -23, overshoot: 0 },
  })
  const scale = (p) => 200 + p,
    fed = (tip) => encoderFilamentDistance([], { seq: 1 }, state(tip, 2), tip, scale, 210, parkedAnchor(state(tip, 2)))
  assert.equal(fed(20), 210)
  assert.equal(fed(-3), 192)
  // Half way from the park to the encoder
  assert.equal(fed(8.5), 201)
  const homed = [{ seq: 0, kind: 'movement', encoder_rehome: true, state: state(20, 3) }]
  assert.equal(fed(55), encoderFilamentDistance(homed, { seq: 1 }, state(55, 2), 55, scale, 210))
})
test('the parking dimensions are the gate park from its homing endstop, and the preload park where that differs', () => {
  const state = (
    a,
    b,
    parameters = { gate_parking_distance: a.parking, gate_preload_parking_distance: b?.parking },
  ) => ({
    unit: 'u',
    units: ['u'],
    encoder_reference: a,
    preload_reference: b,
    configuration: { parameters: [parameters] },
  })
  assert.deepEqual(
    parkingDimensions(state({ endstop: 'encoder', parking: -23 }, { endstop: 'encoder', parking: -23 })),
    [{ label: 'Gate parking', endstop: 'encoder', distance: -23, preload: false }],
  )
  assert.deepEqual(
    parkingDimensions(state({ endstop: 'unit0:mmu_exit', parking: 13 }, { endstop: 'mmu_entry', parking: -10 })),
    [
      { label: 'Gate parking', endstop: 'mmu_exit', distance: 13, preload: false },
      { label: 'Preload parking', endstop: 'mmu_entry', distance: -10, preload: true },
    ],
  )
  assert.deepEqual(
    parkingDimensions(state({ endstop: 'encoder', parking: -23 }, { endstop: 'encoder', parking: -5 }, {})),
    [],
  ) // Not reported, not drawn
  assert.equal(dimensionParameter({}, 'gate-parking'), 'gate_parking_distance')
  assert.equal(dimensionParameter({}, 'preload-parking'), 'gate_preload_parking_distance')
})
test('a parking dimension lies past its endstop for a positive distance and before it for a negative one', () => {
  assert.equal(parkingSpanEnd(450, 430, 10), 430) // The scale agrees: drawn to where the park is
  assert.equal(parkingSpanEnd(450, 470, -10), 470)
  assert.equal(parkingSpanEnd(450, 442, -10), 458) // The scale puts a park before the endstop past it
  assert.equal(parkingSpanEnd(450, 449, 10), 442) // or on top of it
  assert.equal(parkingSpanEnd(450, 453, -10), 453) // A short span on the right side is kept
  assert.equal(parkingSpanEnd(450, 442, 0), 450)
})
test('parks measured from the encoder stay between it and the gears, and both parking distances raise the encoder', () => {
  assert.equal(encoderParkOffset(-23, 55), 18)
  assert.equal(encoderParkOffset(-200, 160), 160) // As far as there is room, and no further
  assert.equal(encoderParkOffset(-62.5, 118), 68)
  assert.equal(encoderParkOffset(-200, 10), 10)
  const state = (gate, preload) => ({
    gate: 0,
    unit: 'u',
    units: ['u'],
    devices: { 'u:encoder': {} },
    encoder_reference: { endstop: 'encoder', parking: gate },
    preload_reference: { endstop: 'encoder', parking: preload },
    configuration: { parameters: [{}] },
  })
  assert.deepEqual(gateDevicePositions(state(-23, -23), []), { encoder: 260 })
  assert.deepEqual(gateDevicePositions(state(-200, -23), []), { encoder: 160 })
  assert.deepEqual(gateDevicePositions(state(-23, -200), []), { encoder: 160 })
  const parked = {
    gate: 0,
    unit: 'u',
    tips: [-180],
    filament_pos: 0,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder', parking: -200 },
  }
  assert.equal(
    encoderFilamentDistance(
      [{ seq: 0, kind: 'session', state: parked }],
      { seq: 0 },
      parked,
      -180,
      (p) => 200 + p * 0.8,
      210,
      null,
      (d) => encoderParkOffset(d, 60),
    ),
    150,
  )
})
test('a preload and an unload that park at different distances from one endstop are drawn apart', () => {
  assert.equal(separatedPark(18, -10, -23, 18), 13) // The shorter park is brought nearer
  assert.equal(separatedPark(18, -23, -10, 18), 18)
  assert.equal(separatedPark(18, -23, -23, 18), 18) // One place for one distance
  assert.equal(separatedPark(18, -23, -200, 160), 18)
  const scale = (p) => 200 + p,
    at = (tip, preload) => switchFilamentDistance(tip, 100, -20, 700, 300, scale, null, null, null, null, preload)
  assert.equal(at(80, null), 292)
  // Both back from the one sensor share the room there: the longer at its end, the shorter in proportion
  assert.equal(at(90, -10), 288)
  assert.equal(at(80, -10), 276)
  assert.equal(at(70, -30), 276)
  assert.equal(at(80, -30), 284)
  assert.equal(at(110, 10), 308) // One on the other side keeps its own place
  assert.equal(sensorParkReach(-20), -8)
  assert.equal(sensorParkReach(10), 8)
  assert.equal(preloadReach(-10, -20), -3)
  assert.equal(preloadReach(-30, -20), -13)
  assert.equal(preloadReach(10, -20), 8)
})
test('a cone tip is carried forward through the melt so that it sits wholly in the nozzle when it gets there', () => {
  assert.equal(coneSeat(700, 805, 2), 0)
  assert.equal(coneSeat(803, 805, 2), 0) // Reaching the melt
  assert.equal(coneSeat(804, 805, 2), 0.5)
  assert.equal(coneSeat(805, 805, 2), 1)
  assert.equal(coneSeat(806, 805, 2), 1)
  assert.equal(coneSeat(804.5, 805, 0), 0.5) // With no melt, over the last millimetre
})
test('encoder load keeps its endpoint when START OF BOWDEN reports overshoot', () => {
  // Reduced from the reported trace: 100mm load, unchanged tip=112,
  // followed by an encoder overshoot observation of 77.341mm.
  const state = (tip, pos, overshoot = 0) => ({
    gate: 0,
    unit: 'unit0',
    tips: [tip],
    filament_pos: pos,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder', overshoot },
  })
  const parked = { seq: 0, kind: 'session', state: state(12, 0) }
  const move = { seq: 17, kind: 'movement', before: parked.state, state: state(112, 0), settled_state: state(112, 2) }
  const start = { seq: 19, kind: 'state', state: state(112, 2, 77.341) }
  const fast = { seq: 22, kind: 'movement', before: start.state, state: state(699.999, 2, 77.341) }
  const end = { seq: 24, kind: 'state', state: state(699.999, 4, 77.341) }
  const events = [parked, move, start, fast, end],
    scale = (p) => 200 + p * 0.8177374
  const at = (event, s) => encoderFilamentDistance(events, event, s, s.tips[0], scale, 210)
  assert.equal(at(parked, parked.state), 192)
  assert.equal(at(move, move.state), at(move, move.settled_state))
  assert.equal(at(move, move.settled_state), at(start, start.state))
  assert.equal(at(start, start.state), at(fast, fast.before))
  assert.equal(at(fast, fast.state), at(end, end.state))
  assert.ok(at(start, start.state) > at(parked, parked.state))
  assert.equal(encoderFilamentDistance(events, fast, fast.state, 700, scale, 210), scale(700))
})

test('encoder overshoot in a mid-session baseline uses the Bowden scale', () => {
  const s = {
    gate: 0,
    unit: 'unit0',
    tips: [112],
    filament_pos: 2,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { overshoot: 77.341 },
  }
  const e = { seq: 0, kind: 'session', state: s },
    scale = (p) => 200 + p * 0.5
  assert.equal(encoderFilamentDistance([e], e, s, 112, scale, 210), 210 + 77.341 * 0.5)
})

test('a filament homed back at the encoder is parked where its parking dimension ends', () => {
  const state = (tip, pos) => ({
    gate: 0,
    unit: 'unit0',
    tips: [tip],
    filament_pos: pos,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder', parking: -23 },
  })
  const homed = { seq: 5, kind: 'movement', encoder_rehome: true, state: state(8, 3) },
    parked = { seq: 7, kind: 'state', state: state(-3, 0) }
  const at = (e, tip) =>
    encoderFilamentDistance(
      [{ seq: 0, kind: 'session', state: state(-3, 0) }, homed, parked],
      e,
      e.state,
      tip,
      (p) => 200 + p,
      210,
      null,
      () => 17,
    )
  assert.equal(at(parked, -3), 210 - 17)
  assert.equal(
    at(parked, -3),
    encoderFilamentDistance(
      [{ seq: 0, kind: 'session', state: state(-3, 0) }],
      { seq: 0 },
      state(-3, 0),
      -3,
      (p) => 200 + p,
      210,
      null,
      () => 17,
    ),
  )
  assert.ok(at(homed, 8) < 210 && at(homed, 8) > at(parked, -3))
})

test('selected homing move shows its motor mode after temporary sync is restored', () => {
  const event = { kind: 'movement', homing: true, telemetry: { start: { motor_mode: 'gear+extruder' } } }
  const restored = { synced: false }
  assert.equal(syncForDisplay(event, restored, true), true)
  assert.equal(syncForDisplay(event, restored, false), false)
  event.telemetry.start.motor_mode = 'gear'
  assert.equal(syncForDisplay(event, { synced: true }, true), false)
  assert.equal(syncForDisplay({ kind: 'state' }, restored, true), false)
})

test('parked state notification does not re-anchor the last encoder parking move', () => {
  const state = (tip, pos) => ({
    gate: 0,
    unit: 'unit0',
    tips: [tip],
    filament_pos: pos,
    layout: { mmu_encoder: 20, extruder_entry: 700 },
    encoder_reference: { endstop: 'encoder' },
  })
  const initial = { seq: 0, kind: 'session', state: state(-3, 0) }
  const parking = { seq: 117, kind: 'movement', state: state(-2.896, 1) }
  const parked = { seq: 119, kind: 'state', state: state(-2.896, 0) }
  const events = [initial, parking, parked],
    scale = (p) => 200 + p * 0.8
  const at = (e) => encoderFilamentDistance(events, e, e.state, e.state.tips[0], scale, 210)
  assert.equal(at(parking), at(parked))
})

test('shared-exit parking, successful home and Bowden travel share one mapping', () => {
  const scale = (p) => 200 + p * 0.8
  const at = (tip) => switchFilamentDistance(tip, 10, -100, 550, 180, scale)
  assert.equal(at(-90), 148)
  assert.equal(at(10), 180)
  assert.ok(at(9.99) < 180)
  assert.ok(at(10.01) > 180)
  assert.equal(at(550), scale(550))
  assert.equal(switchFilamentDistance(40, 10, 30, 550, 180, scale), 189.6)
})

test('proportional reading controls the sensor range but allows outer modeled travel', () => {
  for (const displacement of [3, 6, 9]) {
    const p = bufferPiston({
      maximum: 12,
      range: 8,
      travel: 6,
      displacement,
      proportional: true,
      value: 0.5,
      occupied: true,
    })
    assert.equal(p.position, 8)
    assert.equal(p.excess, 0)
  }
  for (const [displacement, position, excess] of [
    [-5, 0, -5],
    [1, 1, 0],
    [11, 11, 0],
    [17, 12, 5],
  ]) {
    const p = bufferPiston({ maximum: 12, range: 8, displacement, proportional: true, value: 0.5, occupied: true })
    assert.equal(p.position, position)
    assert.equal(p.excess, excess)
  }
  assert.equal(bufferPiston({ maximum: 12, range: 8, displacement: 11, proportional: true, value: 1 }).position, 11)
  assert.equal(bufferPiston({ maximum: 12, range: 8, travel: 0, displacement: 0 }, false, true).position, 10)
  assert.equal(bufferPiston({ maximum: 12, range: 8, travel: 6, displacement: 6 }, true, false).position, 2)
})

test('acceleration timing uses triangular, trapezoidal and sensor-stop profiles', () => {
  const move = { kind: 'movement', distance: 30, speed: 50, acceleration: 100 }
  assert.ok(Math.abs(duration({ ...move, homing: true, homed: true }) - 850) < 1e-8)
  assert.ok(Math.abs(duration(move) - 1100) < 1e-8)
  assert.ok(Math.abs(duration({ ...move, distance: 10 }) - 2 * Math.sqrt(0.1) * 1000) < 1e-8)
  assert.ok(Math.abs(duration({ ...move, distance: 10, homing: true, homed: true }) - Math.sqrt(0.2) * 1000) < 1e-8)
  assert.ok(motionFraction(move, 0.1) < 0.1)
  assert.ok(Math.abs(motionFraction(move, 0.5) - 0.5) < 1e-8)
  assert.equal(duration({ ...move, acceleration: null }), 600)
  assert.equal(motionFraction({ ...move, acceleration: 0 }, 0.3), 0.3)
})
test('acceleration changes only pacing, with exact signed movement endpoints', () => {
  for (const distance of [-100, -10, 10, 100])
    for (const homed of [false, true]) {
      const event = { kind: 'movement', distance, speed: 50, acceleration: 100, homing: true, homed }
      let previous = 0
      for (let i = 0; i <= 100; i++) {
        const f = motionFraction(event, i / 100)
        assert.ok(f >= previous && f <= 1)
        previous = f
        assert.equal(motionFraction({ ...event, distance: -distance }, i / 100), f)
      }
      assert.equal(motionFraction(event, 0) * distance, 0 * distance)
      assert.equal(motionFraction(event, 1) * distance, distance)
      assert.equal(motionFraction(event, -0.1), 0)
      assert.equal(motionFraction(event, 1.1), 1)
    }
})

test('long gate offsets expand the stack proportionally within the straight Bowden', () => {
  const sensors = [
    ['mmu_exit_0', { position: 0 }],
    ['unit0:mmu_shared_exit', { position: 150 }],
  ]
  const state = {
    gate: 0,
    unit: 'unit0',
    devices: { 'unit0:encoder': {} },
    encoder_reference: { endstop: 'mmu_shared_exit', offset: 25, parking: -25 },
  }
  const compact = gateDevicePositions(state, sensors)
  state.encoder_reference.parking = -62.5
  const midway = gateDevicePositions(state, sensors)
  state.encoder_reference.parking = -100
  const wide = gateDevicePositions(state, sensors)
  assert.equal(compact.sharedExit - midway.sharedExit, 18)
  assert.equal(compact.sharedExit - wide.sharedExit, 36)
  for (const offset of [-100, 100]) {
    state.encoder_reference.offset = offset
    const bounded = gateDevicePositions(state, sensors)
    assert.ok(Object.values(bounded).every((y) => y >= 160 && y <= 260))
    assert.ok(offset < 0 ? bounded.encoder > bounded.sharedExit : bounded.encoder < bounded.sharedExit)
    state.encoder_reference.offset = offset * 5
    state.encoder_reference.parking = -500
    assert.deepEqual(gateDevicePositions(state, sensors), bounded)
    state.encoder_reference.parking = -100
  }
})

test('parked filament respects the encoder landmark on either side of its home sensor', () => {
  const scale = (p) => 200 + p * 0.8
  for (const offset of [-80, 80]) {
    const encoder = { position: 150 + offset, distance: 250 + Math.sign(offset) * 50 }
    for (const parking of [-100, -40, 40, 100]) {
      const parked = 150 + parking
      const at = (tip) => switchFilamentDistance(tip, 150, parking, 550, 250, scale, encoder)
      assert.equal(at(150), 250)
      assert.equal(at(encoder.position), encoder.distance)
      assert.equal(Math.sign(at(parked) - encoder.distance), Math.sign(parked - encoder.position))
      let previous = at(0)
      for (let tip = 1; tip <= 550; tip++) {
        assert.ok(at(tip) >= previous)
        previous = at(tip)
      }
    }
  }
})

test('nozzle outlet and expelled material transition only after the residual is displaced', () => {
  const s = { purge_transition: { start_mm: 0, retained_mm: 2, mix_mm: 2, old_color: '808182', new_color: '14ba5e' } }
  assert.equal(purgeOutletColor(s, 0), '808182')
  assert.equal(purgeOutletColor(s, 2), '808182')
  assert.notEqual(purgeOutletColor(s, 3), '808182')
  assert.notEqual(purgeOutletColor(s, 3), '14ba5e')
  assert.equal(purgeOutletColor(s, 4), '14ba5e')
  assert.ok(purgeCoils({ ...s, extruded_mm: 2 }).coils.every((c) => c.color === '808182'))
  assert.equal(purgeColor(s, 2), '14ba5e')
})

test('stepping uses the settled absolute encoder status, including resets', () => {
  const e = {
    seq: 1,
    state: { unit: 'unit0', devices: { 'unit0:encoder': { encoder_pos: 30.3 } } },
    settled_state: { unit: 'unit0', devices: { 'unit0:encoder': { encoder_pos: 690.2 } } },
  }
  assert.equal(lastEncoderReading([e], e, 'unit0'), 690.2)
  e.settled_state.devices['unit0:encoder'].encoder_pos = 0
  assert.equal(lastEncoderReading([e], e, 'unit0'), 0)
})

test('piston and filament share acceleration and exact movement endpoints', () => {
  const snapshot = (tip, travel) => ({
    ...state(tip, false),
    unit: 'unit0',
    layout: { nozzle: 1000 },
    sensors: {},
    devices: { 'unit0:buffer': { maximum: 12, range: 8, travel, displacement: travel, excess: 0, occupied: true } },
  })
  const e = {
    kind: 'movement',
    distance: 4,
    speed: 80,
    acceleration: 100,
    before: snapshot(800, 2),
    state: snapshot(804, 6),
  }
  const ms = duration(e)
  for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
    const frame = playbackFrame(e, t * ms, ms).state
    const moved = motionFraction(e, t) * 4
    assert.ok(Math.abs(frame.tips[0] - 800 - moved) < 1e-9)
    assert.ok(Math.abs(frame.devices['unit0:buffer'].travel - 2 - moved) < 1e-9)
  }
  assert.ok(playbackFrame(e, ms / 4, ms).state.devices['unit0:buffer'].travel < 3)
  assert.equal(playbackFrame(e, ms, ms).state.devices['unit0:buffer'].travel, 6)
})

test("a merged selector's devices take the path's reference places", () => {
  const exit = ['unit0:mmu_exit_0', { position: 0 }],
    shared = ['unit0:mmu_shared_exit', { position: 10 }]
  const state = (reference, preload = null, encoder = false) => ({
    gate: 0,
    unit: 'unit0',
    devices: encoder ? { 'unit0:encoder': {} } : {},
    encoder_reference: reference,
    preload_reference: preload,
  })
  // The exit sensor moves past the bend for a long park measured back from it, an unload's or a preload's
  assert.equal(exitReference(state({ endstop: 'mmu_exit', parking: -23 })), 'A')
  assert.equal(exitReference(state({ endstop: 'mmu_exit', parking: -25 })), 'B')
  assert.equal(exitReference(state({ endstop: 'mmu_exit', parking: 40 })), 'A')
  assert.equal(exitReference(state({ endstop: 'mmu_shared_exit', parking: -100 })), 'A')
  assert.equal(
    exitReference(state({ endstop: 'mmu_shared_exit', parking: -23 }, { endstop: 'unit0:mmu_exit_0', parking: -30 })),
    'B',
  )
  assert.deepEqual(mergedDevicePositions(state({ endstop: 'mmu_exit', parking: -100 }), [exit]), { exit: 'B' })
  // One of the shared exit and encoder is where the gates merge
  assert.deepEqual(mergedDevicePositions(state({ endstop: 'mmu_shared_exit', parking: -250 }), [shared]), {
    sharedExit: 'C',
  })
  assert.deepEqual(mergedDevicePositions(state({ endstop: 'encoder', parking: -23 }, null, true), []), { encoder: 'C' })
  // Both: in the filament's order where 10mm or more apart, else close together
  const both = (offset) =>
    mergedDevicePositions(state({ endstop: 'mmu_shared_exit', parking: -23, offset }, null, true), [shared])
  assert.deepEqual(both(20), { sharedExit: 'C', encoder: 'D' })
  assert.deepEqual(both(-10), { sharedExit: 'D', encoder: 'C' })
  assert.deepEqual(both(9), { sharedExit: 'near0', encoder: 'near1' })
  assert.deepEqual(both(-4), { sharedExit: 'near1', encoder: 'near0' })
  assert.deepEqual(
    mergedDevicePositions(state({ endstop: 'mmu_exit', parking: -23, offset: 40 }, null, true), [exit, shared]),
    { exit: 'A', sharedExit: 'near0', encoder: 'near1' },
  )
  // The places are in the path's order, the long-park place on every gate's diagonal
  const { refs, shoulder, hub } = virtualSelectorLayout(
    { selector_type: 'VirtualSelector', tips: [0, 0, 0, 0], gate: 0 },
    54,
    84,
  )
  assert.deepEqual(
    [refs.A, refs.B, refs.near0, refs.C, refs.near1, refs.D, refs.T].map(Math.round),
    [434, 374, 227, 220, 208, 191, 162],
  )
  assert.ok(refs.B < shoulder && refs.B > hub)
})

test('a lone shared exit uses the straight section for long parking distances', () => {
  const sensors = [['unit0:mmu_shared_exit', { position: 10 }]]
  const state = { gate: 0, unit: 'unit0', devices: {}, encoder_reference: { endstop: 'mmu_shared_exit', parking: -25 } }
  assert.deepEqual(gateDevicePositions(state, sensors), { sharedExit: 260 })
  state.encoder_reference.parking = -62.5
  assert.deepEqual(gateDevicePositions(state, sensors), { sharedExit: 210 })
  state.encoder_reference.parking = -250
  assert.deepEqual(gateDevicePositions(state, sensors), { sharedExit: 160 })
  state.devices['unit0:encoder'] = {}
  state.encoder_reference.offset = 20
  assert.deepEqual(gateDevicePositions(state, sensors), { sharedExit: 192, encoder: 160 })
})

test('extruder height stays fixed while the entry sensor has a separate visual gap', () => {
  const state = {
    layout: { extruder_gears: 700, nozzle: 785.1 },
    sensors: { 'default:extruder': { position: 683.4 } },
    active_sensors: ['default:extruder'],
  }
  assert.deepEqual(toolheadDrawingRange(state), {
    entry: 700,
    end: 785.1,
    height: 243,
    sensorEntry: 683.4,
    sensorGap: 35,
  })
  state.layout.nozzle = 740
  state.sensors['default:extruder'].position = 690
  assert.equal(toolheadDrawingRange(state).height, 243)
  assert.equal(toolheadDrawingRange(state).sensorGap, 35)
  state.active_sensors = []
  assert.equal(toolheadDrawingRange(state).sensorGap, 0)
  assert.equal(toolheadDrawingRange(state).height, 243)
})

test('toolhead sensor clearance preserves fixed endpoints and proportional spacing beyond it', () => {
  const state = { layout: { extruder_gears: 700, nozzle: 785 }, sensors: { 'default:toolhead': { position: 702 } } }
  assert.equal(toolheadProgress(state, 700), 0)
  assert.equal(toolheadProgress(state, 785), 1)
  assert.equal(toolheadProgress(state, 702) * 243, 34)
  assert.ok(toolheadProgress(state, 710) > toolheadProgress(state, 702))
  state.sensors['default:toolhead'].position = 740
  assert.equal(toolheadProgress(state, 740), 40 / 85)
})

test('triggered sensors silently advance the visual tip but conflicting sensors still warn', () => {
  const triggered = { name: 'extruder', position: 20, state: true }
  assert.deepEqual(constrainFilament(10, null, [triggered]), { tip: 20, warnings: [] })
  assert.ok(
    constrainFilament(10, null, [triggered, { name: 'exit', position: 15, state: false }]).warnings.includes(
      'Sensors disagree about where the filament is: one is triggered beyond another that is untriggered',
    ),
  )
  // A tip drawn back to sensors that are not triggered says so once, naming them
  const clear = (name, position) => ({ name, position, state: false })
  assert.deepEqual(constrainFilament(30, null, [clear('mmu_exit_0', 20)]), {
    tip: 20,
    warnings: ['Filament position adjusted because of untriggered sensor (mmu_exit_0)'],
  })
  assert.deepEqual(constrainFilament(30, null, [clear('mmu_exit_0', 20), clear('mmu_entry_0', 5)]).warnings, [
    'Filament position adjusted because of untriggered sensors (mmu_exit_0, mmu_entry_0)',
  ])
})

test('gate swap restores its starting grip in either playback direction', () => {
  for (const grip of [false, true])
    for (const reverse of [false, true]) {
      const before = { gate: 0, tips: [-20, -30], mmu_gripped: !grip }
      const state = { ...before, gate: 1, mmu_gripped: !grip }
      const event = { kind: 'gate_changed', before, state }
      for (const elapsed of [0, 100, 300, 370, 990, 1610, 1800, 1900, 1980]) {
        const frame = playbackFrame(event, reverse ? duration(event) - elapsed : elapsed, duration(event), grip)
        const time = reverse ? duration(event) - elapsed : elapsed
        assert.equal(
          frame.state.mmu_gripped,
          time === duration(event) ? !grip : time > 0 && time < duration(event) ? false : grip,
        )
      }
    }
})

test('completed gate swap restores recorded grip including folded updates', () => {
  for (const starting of [false, true])
    for (const recorded of [false, true]) {
      const before = { gate: 0, tips: [0, 0], mmu_gripped: starting }
      const state = { ...before, gate: 1, mmu_gripped: !recorded }
      const settled_state = { ...state, mmu_gripped: recorded }
      const event = { kind: 'gate_changed', before, state, settled_state }
      assert.equal(playbackFrame(event, duration(event), duration(event), starting).state.mmu_gripped, recorded)
    }
})

test('VirtualSelector branches cover only the active row and keep tips outside the hub', () => {
  const state = { selector_type: 'VirtualSelector', unit_gates: Array.from({ length: 13 }, (_, i) => i + 4), gate: 12 }
  const layout = virtualSelectorLayout(state)
  assert.deepEqual(
    layout.branches.map((b) => b.gate),
    [10, 11, 12, 13, 14, 15],
  )
  assert.equal(layout.active.gate, 12)
  assert.ok(layout.parkDistance < layout.distanceAtY(layout.shoulder))
  assert.equal(layout.joined, layout.hub - 20) // The selection fade has to cover the bend into the Bowden, which ends above the hub
  assert.ok(layout.distanceAtY(layout.hub - 10) > layout.distanceAtY(layout.hub))
  assert.equal(virtualSelectorLayout({ ...state, selector_type: 'LinearSelector' }), null)
})
test('VirtualSelector shared hub stays fixed when selecting another gate', () => {
  const state = { selector_type: 'VirtualSelector', unit_gates: [0, 1, 2, 3], gate: 0 }
  const first = virtualSelectorLayout(state),
    last = virtualSelectorLayout({ ...state, gate: 3 })
  assert.notEqual(first.active.x, last.active.x)
  assert.equal(first.hub, last.hub)
  assert.equal(
    first.pathFrom().slice(first.pathFrom().indexOf(`L${BOWDEN_EXIT_X} 150`)),
    last.pathFrom().slice(last.pathFrom().indexOf(`L${BOWDEN_EXIT_X} 150`)),
  )
})

test('VirtualSelector parking interpolation advances continuously to the shared sensor', () => {
  const map = (x) => switchFilamentDistance(x, 10, -100, 700, 400, (x) => x + 200, null, 168)
  assert.equal(map(-90), 168)
  assert.equal(map(10), 400)
  assert.ok(map(-89) > 168 && map(-89) < 171)
  assert.equal(map(-40), 284)
  // Existing non-virtual symbolic parking remains unchanged.
  assert.notEqual(
    switchFilamentDistance(-90, 10, -100, 700, 400, (x) => x + 200),
    168,
  )
})

test('only a homing move that found its sensor holds the next step for 0.2s', () => {
  const move = (extra) => ({ kind: 'movement', ...extra })
  assert.equal(homingHold(move({ homing: true, homed: true })), 200)
  assert.equal(homingHold(move({ homing: true, homed: false })), 0)
  assert.equal(homingHold(move({ homing: false, homed: true })), 0)
  assert.equal(homingHold({ kind: 'gate_changed', homing: true, homed: true }), 0)
})
test('a spool tooltip lists its gate map entry and leaves out unset values', () => {
  const state = {
    gate_status: [1, 0],
    gate_colors: ['ff0000', '808182'],
    spool_percentages: [75, null],
    gate_map: {
      material: ['PLA', ''],
      filament_name: ['Matte red', ''],
      vendor: ['', ''],
      temperature: [210, -1],
      speed_override: [100, 100],
      spool_id: [12, -1],
      td: [null, null],
      rfid: ['', ''],
      ttg_map: [1, 0],
      endless_spool_groups: [0, 1, 0],
      initial_weight: [1000, -1],
      remaining_weight: [750, -1],
    },
  }
  const lines = spoolTooltip(state, 0).split('\n')
  assert.deepEqual(lines, [
    'Gate 0 · Available',
    'Material: PLA',
    'Filament: Matte red',
    'Color: #ff0000',
    'Temperature: 210 °C',
    'Spool ID: 12',
    'Weight: 750 of 1000 g (75%)',
    'Tool: T1',
    'Endless spool group: 0',
  ])
  state.gate_map.speed_override[1] = 85
  const empty = spoolTooltip(state, 1).split('\n')
  assert.deepEqual(empty, [
    'Gate 1 · Empty',
    'Color: #808182',
    'Speed override: 85%',
    'Weight: unavailable',
    'Tool: T0',
    'Endless spool group: n/a',
  ]) // Only a changed speed is listed, and a group of one spool is no group
  assert.equal(spoolTooltip({ gate_status: [] }, 0).split('\n')[0], 'Gate 0 · Unknown') // Old recordings carry no gate map
})
test('the gear spacing eases between grip states over half a second instead of snapping', () => {
  let tw = tweenTo(null, 17.25, 0)
  assert.equal(tw.value, 17.25)
  assert.ok(tw.done)
  tw = tweenTo(tw, 26.25, 1000) // Released: starts from the old spacing
  assert.equal(tw.value, 17.25)
  assert.ok(!tw.done)
  const mid = tweenTo(tw, 26.25, 1250)
  assert.ok(mid.value > 17.25 && mid.value < 26.25)
  assert.ok(!mid.done)
  assert.equal(tweenTo(mid, 26.25, 1250).value, mid.value)
  const reversed = tweenTo(mid, 17.25, 1300) // Interrupted: eases back from where it is
  assert.equal(reversed.value, mid.value)
  const end = tweenTo(tw, 26.25, 1500)
  assert.equal(end.value, 26.25)
  assert.ok(end.done)
  assert.equal(tweenTo(end, 26.25, 9999).value, 26.25)
})
test('a gate change that starts with the rack scrolled away slides straight from there, the Bowden hidden until it arrives', () => {
  const layouts = [
    { name: 'unit0', gates: [0, 1, 2, 3], selector_type: 'LinearSelector' },
    { name: 'unit1', gates: [4, 5, 6, 7], selector_type: 'LinearSelector' },
  ]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180, focus: 1 }
  const arrived = rackGrid(layouts, { ...options, focus: 6 }).shift,
    start = arrived + 40
  const slide = (more) =>
    rackGrid(layouts, { ...options, slide: { from: 1, to: 6, t: 0, start, hidden: true, progress: 0, ...more } })
  assert.equal(slide().shift, start) // not back at the gate being left
  assert.equal(slide().reach, 0)
  const moving = slide({ progress: 0.5 }).shift // already on its way before the slide proper
  assert.ok(moving < start && moving > arrived)
  assert.equal(slide({ t: 1, progress: 1 }).shift, arrived)
  assert.equal(slide({ t: 1, progress: 1 }).reach, 1)
  assert.equal(rackGrid(layouts, { ...options, slide: { from: 1, to: 6, t: 0 } }).reach, 1) // not scrolled: the Bowden shows until it fades
  const near = slide({ hidden: false }) // scrolled, but not far enough to hide the Bowden
  assert.equal(near.shift, start)
  assert.equal(near.reach, 1)
})
test('the rack places every unit in sequence and slides to keep the focused gate under the Bowden exit', () => {
  const layouts = [
    { name: 'unit0', gates: [0, 1, 2, 3], selector_type: 'LinearSelector' },
    { name: 'unit1', gates: [4, 5, 6, 7, 8, 9, 10, 11], selector_type: 'VirtualSelector' },
  ]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180 }
  const a = rackGrid(layouts, { ...options, focus: 1 })
  assert.equal(a.units.length, 2)
  assert.ok(a.units[0].right < a.units[1].left)
  const lane = (g) => a.lanes.find((l) => l.index === g)
  assert.equal(Math.round(lane(1).x), BOWDEN_EXIT_X + bowdenLaneOffset(54)) // The focused spool sits under the exit
  assert.equal(Math.round(lane(2).x - lane(1).x), 54)
  assert.equal(lane(0).row, 0)
  const b = rackGrid(layouts, { ...options, focus: 3 })
  assert.equal(Math.round(b.lanes.find((l) => l.index === 3).x), BOWDEN_EXIT_X + bowdenLaneOffset(54))
  const mid = rackGrid(layouts, { ...options, focus: 1.5 }) // Mid-slide lies between the two
  assert.ok(mid.shift < a.shift && mid.shift > rackGrid(layouts, { ...options, focus: 2 }).shift - 1e-9)
  const v = rackGrid(layouts, { ...options, focus: 6 }) // A virtual unit centres on the exit
  const unit1 = v.units[1]
  assert.equal(Math.round((unit1.left + unit1.right) / 2), BOWDEN_EXIT_X)
  assert.equal(unit1.columns, 6)
  assert.equal(unit1.rows, 2) // Large units break into rows
  assert.ok(v.lanes.find((l) => l.index === 10).row === 1)
})
test('the rack arrows appear only when a unit is off screen, and manual scroll is clamped', () => {
  const layouts = [
    { name: 'a', gates: Array.from({ length: 8 }, (_, i) => i), selector_type: 'LinearSelector' },
    { name: 'b', gates: Array.from({ length: 8 }, (_, i) => i + 8), selector_type: 'LinearSelector' },
  ]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180 }
  assert.ok(!rackGrid(layouts, { ...options, focus: 0 }).overflow.left) // Gate 0 at the exit leaves nothing off the left
  const three = [
    ...layouts,
    { name: 'c', gates: Array.from({ length: 8 }, (_, i) => i + 16), selector_type: 'LinearSelector' },
  ]
  const rack = rackGrid(three, { ...options, focus: 12 }) // A middle unit at the exit: more on both sides
  assert.ok(rack.overflow.left && rack.overflow.right)
  const fits = rackGrid([{ name: 'a', gates: [0, 1, 2], selector_type: 'LinearSelector' }], { ...options, focus: 1 })
  assert.ok(!fits.overflow.left && !fits.overflow.right)
  const pushed = rackGrid(layouts, { ...options, focus: 0, manual: -100000 })
  assert.ok(pushed.units.at(-1).right >= 850 - 14 - 1e-6) // Cannot scroll past the last unit
  const deep = { ...options, focus: 12 }
  assert.ok(rackGrid(three, { ...deep, manual: -100000 }).units.at(-1).right >= 850 - 14 - 1e-6)
  assert.ok(rackGrid(layouts, { ...deep, manual: 100000 }).units[0].left <= 14 + 1e-6) // ...or the first
  assert.equal(rackGrid(layouts, { ...deep, manual: 0 }).manual, 0)
})
test('a slide between units moves the rack at constant speed and the raised spool follows the exit', () => {
  const layouts = [
    { name: 'a', gates: [0, 1, 2, 3], selector_type: 'LinearSelector' },
    { name: 'b', gates: [4, 5, 6, 7], selector_type: 'LinearSelector' },
  ]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180, focus: 3 }
  const at = (t) => rackGrid(layouts, { ...options, slide: { from: 3, to: 4, t } })
  const [s0, s25, s50, s100] = [0, 0.25, 0.5, 1].map((t) => at(t).shift)
  assert.ok(Math.abs((s25 - s0) * 2 - (s50 - s0)) < 1e-9) // Linear in progress, even across the gap
  assert.ok(Math.abs(s0 - at(0).shift) < 1e-9 && s100 < s0)
  const lift = (t, gate) => at(t).lanes.find((l) => l.index === gate).lift
  assert.equal(lift(0, 3), 10)
  assert.equal(lift(1, 4), 10)
  assert.ok(lift(0.5, 3) < 10 && lift(0.5, 4) < 10) // Neither is under the exit mid-slide
})
test('a moving selection brightens only the gate it reaches and dims the gate it leaves, never those it passes', () => {
  const state = (focus) => ({ gate: focus < 1.5 ? 0 : 3, gate_from: 0, gate_to: 3, gate_focus: focus })
  assert.deepEqual(
    [0, 1, 2, 3].map((g) => gateSelectionLit(state(0), g)),
    [1, 0, 0, 0],
  )
  const mid = [0, 1, 2, 3].map((g) => gateSelectionLit(state(1.5), g))
  assert.equal(mid[1], 0)
  assert.equal(mid[2], 0)
  assert.equal(mid[0], 0.5)
  assert.equal(mid[3], 0.5) // Passed gates stay dim
  assert.deepEqual(
    [0, 1, 2, 3].map((g) => gateSelectionLit(state(3), g)),
    [0, 0, 0, 1],
  )
  assert.deepEqual(
    [0, 1, 2].map((g) => gateSelectionLit({ gate: 1 }, g)),
    [0, 1, 0],
  ) // At rest: the selected gate
})
test('the MMU side fades only when the rack changes units: before the slide, and after the new unit is in place', () => {
  const layouts = [
    { name: 'v', gates: [0, 1, 2, 3], selector_type: 'VirtualSelector' },
    { name: 'l', gates: [4, 5, 6, 7], selector_type: 'LinearSelector' },
    { name: 'm', gates: [8, 9, 10, 11], selector_type: 'LinearSelector' },
  ]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180 }
  const reach = (extra) => rackGrid(layouts, { ...options, ...extra }).reach
  assert.equal(reach({ focus: 1 }), 1) // Selected gate under the exit: attached
  assert.equal(reach({ focus: 5 }), 1)
  assert.equal(reach({ focus: 1, manual: -400 }), 0) // Hand-scrolled out of a virtual unit: detached
  const part = reach({ focus: 1, manual: -100 })
  assert.ok(part > 0 && part < 1)
  // The same timing for both selector types, in either direction.
  for (const [from, to] of [
    [1, 5],
    [5, 1],
    [4, 2],
  ]) {
    const at = (t, fullOpacity = 1) => reach({ slide: { from, to, t }, fullOpacity })
    assert.equal(at(0), 1)
    assert.equal(at(0, 0.5), 0.5)
    assert.equal(at(0, 0), 0) // Fading out before the slide
    assert.equal(at(0.001, 0), 0)
    assert.equal(at(0.5), 0)
    assert.equal(at(0.999), 0) // Nothing attached while the units pass
    assert.equal(at(1, 0), 0)
    assert.equal(at(1, 0.5), 0.5)
    assert.equal(at(1), 1) // Fading in once the unit is in place
  }
  // Gate changes inside one unit never fade.
  for (const t of [0, 0.25, 0.5, 0.75, 1]) assert.equal(reach({ slide: { from: 0, to: 3, t }, fullOpacity: 0 }), 1)
  for (const t of [0, 0.5, 1]) assert.equal(reach({ slide: { from: 5, to: 7, t }, fullOpacity: 0 }), 1)
})
test('a toolhead move that changes height plays long enough to be seen, however quick the hop', () => {
  const hop = { kind: 'toolhead', duration: 0.072, toolhead: { from: [175, 175, 10], to: [175, 175, 11] } }
  assert.equal(duration(hop), 400)
  assert.equal(duration({ ...hop, toolhead: { from: [175, 175, 10], to: [176, 175, 10] } }), 150)
  assert.equal(duration({ ...hop, duration: 1.2 }), 1200) // A long lift keeps its own time
})
test('a gate change to or from the bypass fades the MMU side, even on a unit whose own gates change at once', () => {
  const state = { selector_type: 'VirtualSelector', unit: 'unit0', bypass_gate: 4, gate: 0 }
  const between = { kind: 'gate_changed', before: { ...state, gate: 1 }, state },
    back = { kind: 'gate_changed', before: { ...state, gate: 4 }, state }
  assert.equal(duration(between), 900) // The slide alone
  assert.equal(duration(back), 1980)
  assert.equal(duration({ kind: 'gate_changed', before: state, state: { ...state, gate: 4 } }), 1980)
})
test('virtual spool feeds rise only after the unit has arrived and the Bowden has faded in', () => {
  const before = { unit: 'a', gate: 0, tips: [-20, -30], gate_colors: ['ff0000', '0000ff'] }
  const event = { kind: 'gate_changed', before, state: { ...before, unit: 'b', gate: 1 } }
  const frame = (t) => playbackFrame(event, t, duration(event)).state.gate_feed
  assert.equal(frame(0), 1)
  assert.equal(frame(100), 0.5)
  assert.equal(frame(400), 0) // The leaving unit's feeds retract first
  assert.equal(frame(990), 0)
  assert.equal(frame(1610), 0) // Hidden while sliding and fading in
  assert.equal(frame(1780), 0)
  assert.equal(frame(1880), 0.5) // Then they rise quickly
  assert.equal(frame(1979) > 0.99, true)
  const same = { kind: 'gate_changed', before, state: { ...before, gate: 1 } }
  assert.equal(playbackFrame(same, 990, duration(same)).state.gate_feed, undefined) // Same unit: untouched
})
test('a hand-scrolled rack returns to the selected gate only after 2.5 seconds of inactivity', () => {
  assert.equal(rackIdleReturn(-300, 2499), false)
  assert.equal(rackIdleReturn(-300, 2500), true)
  assert.equal(rackIdleReturn(0, 60000), false) // Nothing to return from
})
test('the buffer fades out as the rack slides to the bypass of its own unit, and stays between its gates', () => {
  const state = {
    bypass_gate: 4,
    unit_layouts: [{ gates: [0, 1, 2, 3, 4], buffer: 'unit0' }],
    gate_from: 3,
    gate_to: 4,
  }
  assert.equal(bufferFade({ ...state, gate_slide: 0 }), 1)
  assert.equal(bufferFade({ ...state, gate_slide: 0.25 }), 0.5)
  assert.equal(bufferFade({ ...state, gate_slide: 0.5 }), 0)
  assert.equal(bufferFade({ ...state, gate_slide: 0.25, gate_from: 2, gate_to: 3 }), 1)
})
test('a hand-scrolled rack returns before any command but a gate selection, which slides to its own gate', () => {
  assert.equal(rackReturnsFor('MMU_UNLOAD'), true)
  assert.equal(rackReturnsFor('MMU_SELECT GATE=3'), false)
  assert.equal(rackReturnsFor(' mmu_select BYPASS=1'), false)
})
test('no arrow is offered when every unit is fully shown, even close to the panel edge', () => {
  const layouts = [{ name: 'a', gates: [0, 1, 2], selector_type: 'LinearSelector' }]
  const options = { spacing: 54, angle: (77 * Math.PI) / 180, focus: 1 }
  const fits = rackGrid(layouts, options)
  assert.ok(!fits.overflow.left && !fits.overflow.right)
  const wide = [
    { name: 'a', gates: Array.from({ length: 8 }, (_, i) => i), selector_type: 'LinearSelector' },
    { name: 'b', gates: [8, 9, 10], selector_type: 'LinearSelector' },
  ]
  const deep = { ...options, focus: 10 }
  const edge = rackGrid(wide, { ...deep, bleed: 0, manual: 100000 }) // Scrolled to the very start
  assert.ok(edge.units[0].left >= 0 && !edge.overflow.left) // Nothing is left of the first unit
  assert.ok(rackGrid(wide, { ...deep, bleed: 0 }).overflow.left) // But before scrolling there is more to see
  const end = rackGrid(wide, { ...deep, manual: -100000 })
  assert.ok(!end.overflow.right) // Nothing is right of the last unit at the end
})
test('the Bowden runs from the MMU exit on the left to the extruder column on the right', () => {
  assert.ok(BOWDEN_EXIT_X < EXTRUDER_X)
  const layout = virtualSelectorLayout({
    selector_type: 'VirtualSelector',
    gate: 1,
    unit_gates: [0, 1, 2, 3],
    tips: [0, 0, 0, 0],
  })
  assert.match(layout.pathFrom(), new RegExp(`L${BOWDEN_EXIT_X} 150.* L${EXTRUDER_X} 449$`))
  assert.deepEqual(
    layout.branches.map((b) => b.gate),
    [0, 1, 2, 3],
  ) // Gates keep their order left to right
  assert.ok(layout.branches[0].x < BOWDEN_EXIT_X && layout.branches[3].x > BOWDEN_EXIT_X)
})
test('a selector without a virtual hub follows the right-most lane of a four gate virtual selector, with a lower bend', () => {
  const virtual = virtualSelectorLayout(
    { selector_type: 'VirtualSelector', gate: 3, unit_gates: [0, 1, 2, 3], tips: [0, 0, 0, 0] },
    54,
    60,
  )
  const lane = bowdenLane(54, 60)
  assert.equal(lane.x, virtual.branches[3].x)
  // The gates of a merged selector bend toward the Bowden 16 higher than the lane does
  assert.match(lane.pathFrom(), /^M351 630 V426 Q351 406 /)
  assert.match(virtual.pathFrom(), /^M351 630 V410 Q351 390 /)
  assert.equal(lane.pathFrom().split(' L')[1].split(' Q')[1], virtual.pathFrom().split(' L')[1].split(' Q')[1])
})
test('after a scroll the MMU side stays faded until the selected spool is back under the Bowden', () => {
  const step = (state, reach, offset) => bowdenAttachment(state.detached, reach, offset, 54)
  let s = { detached: false, reach: 1 }
  assert.equal(step(s, 1, -30).reach, 1) // Scrolled within the unit: attached
  s = step(s, 0, -400)
  assert.deepEqual(s, { detached: true, reach: 0 }) // Scrolled away: faded
  s = step(s, 1, -200)
  assert.deepEqual(s, { detached: true, reach: 0 }) // Over the unit again, spool still far: stays faded
  s = step(s, 1, -27)
  assert.equal(s.reach, 0.5)
  assert.ok(s.detached) // Nearly back: fading in
  s = step(s, 1, 0)
  assert.deepEqual(s, { detached: false, reach: 1 }) // Back under the Bowden: attached
  assert.deepEqual(bowdenAttachment(true, 0.3, -400, 54, true), { detached: false, reach: 0.3 }) // A selection slide has its own fade
})
test('the synced indicator sits on the side of the gate row the gears are nearer, defaulting to the right at the centre', () => {
  const layout = (count, gate) =>
    virtualSelectorLayout({
      selector_type: 'VirtualSelector',
      gate,
      unit_gates: Array.from({ length: count }, (_, i) => i),
      tips: Array(count).fill(0),
    })
  assert.deepEqual(
    [0, 1, 2, 3].map((g) => syncIndicatorSide(layout(4, g))),
    [-1, -1, 1, 1],
  )
  assert.deepEqual(
    [0, 1, 2].map((g) => syncIndicatorSide(layout(3, g))),
    [-1, 1, 1],
  ) // The centre gate goes right
})
test('the toolhead drawing never collapses when the nozzle sits at the gears', () => {
  const state = { layout: { extruder_gears: 700, nozzle: 700 }, sensors: {} }
  const range = toolheadDrawingRange(state)
  assert.ok(range.end > range.entry)
  assert.ok(Number.isFinite(toolheadProgress(state, 705)))
})

test('a state update is listed by object, one field per change, as the status subscription lists it', () => {
  assert.deepEqual(
    changeRows([
      { path: ['printer', 'mmu', 'selector', 'grip'], value: 'Gripped' },
      {
        path: ['printer', 'mmu_machine', 'units', 'unit0', 'espooler', 'operations', '0', 'direction'],
        value: 'stopped',
      },
      { path: ['printer', 'mmu', 'gate_status'], value: [1, 0] },
      { path: ['printer', 'mmu', 'sensors', 'unit0:mmu_shared_exit'], remove: true },
      { path: ['macros', '_MMU_PARK', 'retracted_length'], value: 2 },
    ]),
    [
      [
        "printer['mmu']",
        [
          ['selector.grip', '"Gripped"'],
          ['gate_status', '[1,0]'],
          ['sensors.unit0:mmu_shared_exit', '(removed)'],
        ],
      ],
      ["printer['mmu_machine']", [['units.unit0.espooler.operations.0.direction', '"stopped"']]],
      ["macros['_MMU_PARK']", [['retracted_length', '2']]],
    ],
  )
})

test('a tip held at a sensor leaves from where it was drawn and arrives where it will be drawn', () => {
  // Held 175 short at the start (a clear sensor), free at the end (the sensor triggered during the move)
  assert.equal(movingTip(256 + 175, 0, -175, 0), 256)
  assert.equal(movingTip(600, 1, -175, 0), 600)
  assert.equal(movingTip(500, 0.5, -175, 0), 412.5)
  assert.equal(movingTip(500, 0.5, 0, 0), 500)
})

test('a sensor with only an assumed position neither holds the tip nor raises a warning', () => {
  const clear = { name: 'shared exit', position: 250, state: false, enabled: true }
  assert.equal(constrainFilament(400, null, [clear]).tip, 250)
  assert.equal(constrainFilament(400, null, [clear]).warnings.length, 1)
  assert.deepEqual(constrainFilament(400, null, [{ ...clear, assumed: true }]), { tip: 400, warnings: [] })
  assert.equal(constrainFilament(100, null, [{ ...clear, state: true, assumed: true }]).tip, 100)
})

test('an empty gate withdraws what was drawn into the spool, and a gate reached empty shows nothing', () => {
  const at = (previous, now, empty, tip = 180, gate = 2) => withdrawTip(previous, { gate, tip, empty, spool: 66, now })
  let w = at(null, 0, false)
  assert.equal(w.tip, 180)
  // The sensors clearing moves the estimate, but the withdrawal leaves from what was drawn
  w = at(w, 100, true, 115)
  assert.equal(w.tip, 180)
  w = at(w, 325, true, 115)
  assert.ok(w.tip < 180 && w.tip > 66)
  w = at(w, 550, true, 115)
  assert.equal(w.tip, 66)
  assert.equal(at(w, 600, true, 200, 4).tip, 66)
  assert.equal(at(w, 600, false, 200, 4).tip, 200)
})

test('moves that jog filament to an NFC reader are scans, in the direction of the move', () => {
  const move = (label, endstop, requested) => ({ kind: 'movement', label, endstop, requested, state: { gate: 3 } })
  assert.deepEqual(nfcScan(move('NFC: scan', 'mmu_nfc_3', 50)), { gate: 3, reverse: false })
  assert.deepEqual(nfcScan(move('NFC: scan continue', undefined, -50)), { gate: 3, reverse: true })
  assert.deepEqual(nfcScan(move('Preload homing to gate/NFC', 'preload_compound', 300)), { gate: 3, reverse: false })
  assert.equal(nfcScan(move('Final parking', undefined, -10)), null)
  assert.equal(nfcScan({ kind: 'gate_changed', label: 'NFC', state: { gate: 3 } }), null)
})

test('the spool turns through the scan and the moves that park the filament straight after it', () => {
  const move = (label, requested, time, duration = 1, gate = 3) => ({
    kind: 'movement',
    label,
    requested,
    time,
    duration,
    state: { gate },
  })
  const events = [
    move('NFC: scan', -300, 10),
    { kind: 'state' },
    move('Reverse homing off mmu_exit_3 sensor', -1000, 11.1),
    move('Final parking', 10, 12.2),
    move('Loading', 50, 20),
    move('Final parking', 10, 21.1, 1, 4),
  ]
  assert.deepEqual(scanMove(events, events[0]), { gate: 3, reverse: true, pulse: true })
  assert.equal(scanMove(events, events[1]), null)
  assert.deepEqual(scanMove(events, events[2]), { gate: 3, reverse: true, pulse: false })
  assert.deepEqual(scanMove(events, events[3]), { gate: 3, reverse: false, pulse: false })
  // A later move and another gate's move are not part of the scan
  assert.equal(scanMove(events, events[4]), null)
  assert.equal(scanMove(events, events[5]), null)
})

test('the encoder wheel turns only while the filament is over the encoder', async () => {
  const { encoderTurnFraction } = await import('./filament-motion.ts')
  assert.equal(encoderTurnFraction(-3, 97, 10, 20, 0.13), 0)
  assert.equal(encoderTurnFraction(-3, 97, 58.5, 20, 0.615), 0.5)
  assert.equal(encoderTurnFraction(43, 8, 14, 20, 0.8), 1)
  assert.equal(encoderTurnFraction(800, 800, 800, 20, 0.4), 0.4)
})
test('a cut fragment pressed into the melt loses its formed tip', async () => {
  const { fragmentTipShape } = await import('./filament-motion.ts')
  assert.equal(fragmentTipShape({ tip_shape: 'cone', end: 790 }, 803.1), 'cone')
  assert.equal(fragmentTipShape({ tip_shape: 'cone', end: 805.1 }, 803.1), 'square')
})
test('the melt at the nozzle keeps its colour until all of it is pushed out', async () => {
  const { meltColor } = await import('./purge.ts')
  const plan = { start_mm: 0, retained_mm: 2, mix_mm: 2, old_color: '808182', new_color: '8c42af' }
  assert.equal(meltColor({ purge_transition: plan, extruded_mm: 1.5, nozzle_color: '8a4ca8' }), '808182')
  assert.equal(meltColor({ purge_transition: plan, extruded_mm: 2, nozzle_color: '8c42af' }), '8c42af')
  assert.equal(meltColor({ nozzle_color: '123456' }), '123456')
})
test('the recorded park retraction is labelled only when there is one', async () => {
  const { retractionLabel } = await import('./trace-text.ts')
  assert.equal(retractionLabel({ filament: { retracted_length: 2 } }), '(Retraction · 2mm)')
  assert.equal(retractionLabel({ filament: { retracted_length: 0 } }), '')
  assert.equal(retractionLabel({ filament: {} }), '')
})

test('compressing purge playback runs a purging move four or eight times faster', () => {
  const purge = { kind: 'movement', duration: 2, before: { extruded_mm: 0 }, state: { extruded_mm: 10 } }
  assert.equal(duration(purge), 4000)
  assert.equal(duration(purge, false, 4), 1000)
  assert.equal(duration(purge, false, 8), 500)
  assert.equal(duration({ kind: 'movement', duration: 2 }, false, 8), 2000)
})
test('the selected path fades out and in over the same part of a gate change however far the gates are apart', () => {
  const at = (from, to, slide) =>
    branchFade({
      gate: slide < 0.5 ? from : to,
      gate_from: from,
      gate_to: to,
      gate_slide: slide,
      gate_focus: from + (to - from) * slide,
    })
  for (const [from, to] of [
    [0, 1],
    [0, 4],
    [5, 2],
  ])
    assert.deepEqual(
      [0, 0.125, 0.25, 0.5, 0.75, 0.875, 1].map((slide) => at(from, to, slide)),
      [1, 0.5, 0, 0, 0, 0.5, 1],
    )
  assert.equal(branchFade({ gate: 3 }), 1)
  assert.equal(branchFade({ gate: 3, gate_focus: 3.5 }), 0.5)
})
test('a preload park on another sensor is drawn at its own place, before the unloaded park', () => {
  const scale = (position) => position
  const at = (tip) =>
    switchFilamentDistance(tip, 10, -100, 550, 400, scale, null, 300, { position: -100, distance: 188 })
  assert.deepEqual([-100, -90, 10].map(at), [188, 300, 400])
  assert.equal(at(-95), 244)
  // Not when it would not lie before every other place
  assert.equal(
    switchFilamentDistance(-90, 10, -100, 550, 400, scale, null, 300, { position: -100, distance: 350 }),
    300,
  )
  assert.equal(
    switchFilamentDistance(-100, 10, -100, 550, 400, scale, null, 300, { position: -100, distance: 350 }),
    switchFilamentDistance(-100, 10, -100, 550, 400, scale, null, 300),
  )
})
test("a gate change between a virtual selector's own gates starts at once, with no retract or fade to wait for", () => {
  const gate = (g, unit = 'u', type = 'VirtualSelector') => ({
    gate: g,
    unit,
    selector_type: type,
    tips: [],
    sensors: {},
    mmu_gripped: true,
  })
  const own = { kind: 'gate_changed', before: gate(0), state: gate(2) }
  assert.equal(duration(own), 900)
  assert.ok(playbackFrame(own, 90, 900).state.gate_slide > 0)
  const rack = { kind: 'gate_changed', before: gate(0, 'u', 'LinearSelector'), state: gate(2, 'u', 'LinearSelector') }
  assert.equal(duration(rack), 1980)
  assert.equal(playbackFrame(rack, 90, 1980).state.gate_slide, 0)
  assert.equal(duration({ kind: 'gate_changed', before: gate(0, 'a'), state: gate(5, 'b') }), 1980)
})
test('homing back off the sensor a preload parked beyond ends where that sensor is drawn', () => {
  // Homes on a shared exit at 10 (drawn at 400), unloaded park drawn at 300; preload park at -100 drawn at 188, its sensor at -110 drawn at 180
  const at = (x) =>
    switchFilamentDistance(x, 10, -100, 700, 400, (p) => p + 200, null, 300, {
      position: -100,
      distance: 188,
      sensor: { position: -110, distance: 180 },
    })
  assert.equal(at(-100), 188)
  assert.equal(at(-110), 180)
  assert.ok(at(-105) > 180 && at(-105) < 188)
  assert.ok(at(-150) < 180) // An eject carries on back from there
  // and ends at the gate's entry sensor, where that is drawn
  const eject = (x) =>
    switchFilamentDistance(
      x,
      10,
      -100,
      700,
      400,
      (p) => p + 200,
      null,
      300,
      { position: -100, distance: 188, sensor: { position: -110, distance: 180 } },
      { position: -150, distance: 115 },
    )
  assert.equal(eject(-150), 115)
  assert.equal(eject(-110), 180)
  assert.ok(eject(-130) > 115 && eject(-130) < 180)
  // A sensor drawn level with or past the park is kept behind it
  assert.equal(
    switchFilamentDistance(-110, 10, -100, 700, 400, (p) => p + 200, null, 300, {
      position: -100,
      distance: 188,
      sensor: { position: -110, distance: 200 },
    }),
    180,
  )
})
test('an eject and a preload are read from the gate map; other ways a gate empties are not', () => {
  const gates = (status, percent, extra = {}) => ({
    gate: 0,
    filament_pos: 0,
    gate_status: status,
    spool_percentages: percent,
    ...extra,
  })
  const full = gates([1, 2, -1, 0], [80, 50, null, null])
  // Emptied with the spool's weight cleared, the filament not in use
  assert.deepEqual(gateTransition(full, gates([0, 2, -1, 0], [null, 50, null, null])), { gate: 0, kind: 'ejected' })
  assert.deepEqual(gateTransition(full, gates([1, 0, -1, 0], [80, null, null, null])), { gate: 1, kind: 'ejected' })
  // Marked unavailable or found empty with the weight kept, an unknown gate found empty, a runout with filament loaded
  assert.equal(gateTransition(full, gates([0, 2, -1, 0], [80, 50, null, null])), null)
  assert.equal(gateTransition(full, gates([1, 2, 0, 0], [80, 50, null, null])), null)
  assert.equal(gateTransition(full, gates([0, 2, -1, 0], [null, 50, null, null], { filament_pos: 10 })), null)
  // An empty gate given filament, known or not yet
  assert.deepEqual(gateTransition(full, gates([1, 2, -1, 1], [80, 50, null, null])), { gate: 3, kind: 'preloaded' })
  assert.deepEqual(gateTransition(full, gates([1, 2, -1, -1], [80, 50, null, null])), { gate: 3, kind: 'preloaded' })
  // A weight or status that changes otherwise
  assert.equal(gateTransition(full, gates([2, 2, 1, 0], [70, 50, null, null])), null)
})
test('a step played alone onto the end of a stream follows it; a pause or a recording holds there', async () => {
  const { holdsAfterStep } = await import('./playback-timing.ts')
  assert.equal(holdsAfterStep({ stepping: true, atEnd: true }), false)
  assert.equal(holdsAfterStep({ stepping: true, atEnd: false }), true)
  assert.equal(holdsAfterStep({ stepping: true, held: true, atEnd: true }), true)
  assert.equal(holdsAfterStep({ stepping: false, offline: true, atEnd: true }), true)
  assert.equal(holdsAfterStep({ stepping: false, atEnd: true }), false)
})
test('only a linear selector is drawn as a sliding rack: every other kind merges into the Bowden', async () => {
  const { virtualSelectorLayout, mergedSelector } = await import('./scene-geometry.ts')
  const layout = (selector_type) =>
    virtualSelectorLayout({ selector_type, gate: 1, unit_gates: [0, 1, 2, 3], tips: [0, 0, 0, 0] })
  for (const type of ['VirtualSelector', 'RotarySelector', 'ServoSelector', 'IndexedSelector', 'MacroSelector'])
    assert.equal(layout(type).active.gate, 1, type)
  for (const type of [
    'LinearSelector',
    'LinearServoSelector',
    'LinearMultiGearSelector',
    'LinearMultiGearServoSelector',
    null,
  ])
    assert.equal(layout(type), null, type)
  assert.equal(mergedSelector(undefined), false)
})
test('the arrow keys still step back from the end of a playback, where there is nothing ahead to step to', async () => {
  const { arrowKeySteps } = await import('./playback-timing.ts')
  assert.deepEqual(
    [arrowKeySteps(true, 'ArrowLeft'), arrowKeySteps(true, 'ArrowRight'), arrowKeySteps(false, 'ArrowRight')],
    [true, false, true],
  )
  // Up and down are left and right
  assert.deepEqual(
    [arrowKeySteps(true, 'ArrowUp'), arrowKeySteps(true, 'ArrowDown'), arrowKeySteps(false, 'ArrowDown')],
    [true, false, true],
  )
})

test('a move played backward does not start from where the tip was last drawn, which is its end', () => {
  const last = { gate: 0, raw: 804.1, drawn: 804.1 }
  assert.equal(drawnStart(last, 0, 802.1, false), 804.1) // Forward: the tip carries on from where it was drawn
  assert.equal(drawnStart(last, 0, 802.1, true), null) // Backward: that is where the move ends
  assert.equal(drawnStart(last, 1, 802.1, false), null)
  assert.equal(drawnStart({ ...last, raw: 700 }, 0, 802.1, false), null)
})

test('the purge pile builds at half the rate of the strand, so it falls away half as often', () => {
  const feed = (strand) => strand / purgeStrandLength(1)
  assert.equal(purgeCoils({ extruded_mm: feed(38) }).drop, 0)
  assert.ok(Math.abs(purgeCoils({ extruded_mm: feed(38) }).amount - 19) < 1e-9)
  assert.ok(purgeCoils({ extruded_mm: feed(70) }).drop > 0)
  assert.ok(Math.abs(purgeCoils({ extruded_mm: feed(74) }).amount - 1) < 1e-9)
})
test('the piece cut off at the MMU is drawn to the length cut, within what the bent bowden can show', () => {
  assert.equal(offcutSpan(10, 22), 22)
  assert.equal(offcutSpan(30, 66), 60)
  assert.equal(offcutSpan(0.5, 1), 4)
  assert.equal(offcutSpan(undefined, 0), 8) // A cut whose length is not known
})

test('a tip cut at the real blade position is drawn at the blade', () => {
  const cutter = { kind: 'mmu', position: 55, blade: 70 }
  assert.equal(bladeDrawnPosition(70, 20, cutter), 55)
  assert.equal(bladeDrawnPosition(80, 20, cutter), 65)
  assert.equal(bladeDrawnPosition(20, 20, cutter), 20)
  assert.equal(bladeDrawnPosition(10, 20, cutter), 10)
  assert.equal(bladeDrawnPosition(400, 20, cutter), 400)
  assert.equal(bladeDrawnPosition(70, 20, { kind: 'mmu', position: 55, blade: 55 }), 70)
  assert.equal(bladeDrawnPosition(40, 20, { kind: 'mmu', position: 55, blade: 40 }), 55)
})

test('a parking dimension reaches the tip parked at its distance, wherever that is drawn', () => {
  assert.equal(parkedSpan(-140, -140, 120, 48), 48) // held behind a clear exit sensor
  assert.equal(parkedSpan(-140, 300, 120, 410), 120) // loaded: the park's own place
  assert.equal(parkedSpan(-140, -140, 120, undefined), 120)
})

test('a parking dimension follows the tip only of a filament parked at it: an empty gate has none', () => {
  assert.equal(dimensionFollowsTip({ parked: 'gate', preload: false }), true)
  assert.equal(dimensionFollowsTip({ parked: 'preload', preload: true }), true)
  assert.equal(dimensionFollowsTip({ parked: 'preload', preload: false }), false)
  assert.equal(dimensionFollowsTip({ parked: 'gate', preload: false, empty: true }), false) // its tip is drawn withdrawn to the spool
  assert.equal(dimensionFollowsTip({ parked: 'gate', preload: false, feeding: true }), false)
  assert.equal(dimensionFollowsTip({ parked: 'gate', preload: false, withdrawn: true }), false) // the rack is sliding to the gate
})

test("a parking dimension does not follow a tip that another of the gate's sensors shows is not there", () => {
  const sensor = (name, state, more = {}) => ({ name: `unit0:${name}`, state, ...more })
  // Measured from the shared exit: the gate's own entry or exit sensor reading clear says there is no filament to follow
  assert.equal(filamentAbsent([sensor('mmu_entry_1', false), sensor('mmu_exit_1', false)], 'mmu_shared_exit', 1), true)
  assert.equal(filamentAbsent([sensor('mmu_entry_1', true), sensor('mmu_exit_1', true)], 'mmu_shared_exit', 1), false)
  assert.equal(
    filamentAbsent(
      [sensor('mmu_entry_1', false, { enabled: false }), sensor('mmu_exit_1', false)],
      'mmu_shared_exit',
      1,
    ),
    true,
  )
  // The dimension's own endstop reading clear is where a park before it leaves the tip
  assert.equal(filamentAbsent([sensor('mmu_entry_1', true), sensor('mmu_exit_1', false)], 'mmu_exit', 1), false)
  assert.equal(filamentAbsent([sensor('mmu_entry', false), sensor('mmu_exit', false)], 'mmu_exit', 1), true)
  // A disabled sensor, one whose reading is assumed, and another gate's say nothing
  assert.equal(
    filamentAbsent(
      [
        sensor('mmu_entry_1', false, { enabled: false }),
        sensor('mmu_exit_1', false, { assumed: true }),
        sensor('mmu_entry_2', false),
      ],
      'encoder',
      1,
    ),
    false,
  )
  assert.equal(dimensionFollowsTip({ parked: 'gate', preload: false, absent: true }), false)
})

test("a parked tip resolved from status is still held behind its gate's clear exit sensor", () => {
  const sensors = [
    { name: 'mmu_exit_0', position: 48, state: false },
    { name: 'default:toolhead', position: 30, state: false },
  ]
  assert.equal(heldByGateSensors(120, null, sensors), 48)
  assert.equal(heldByGateSensors(120, null, [{ name: 'mmu_exit_0', position: 48, state: true }]), 120)
})

test('scene links are offered only where a click can reach them: connected to a simulator or a printer, with no replay playing', () => {
  assert.equal(sceneLinksActive({ offline: false, connected: true, running: false }), true)
  assert.equal(sceneLinksActive({ offline: false, connected: true, running: true }), false)
  assert.equal(sceneLinksActive({ offline: true, connected: true, running: false }), false)
  assert.equal(sceneLinksActive({ offline: false, connected: false, running: false }), false)
})

test('a unit with no bowden move parks in its own branch and feeds straight to the extruder sensor', () => {
  const path = (mm) => mm * 2 // the path's own scale, used only from the extruder entry on
  const at = (tip) => directFeedDistance(tip, 692, -250, 700, 900, 60, path)
  assert.equal(at(442), 60) // parked: in the branch
  assert.equal(at(692), 900) // homed: at the extruder sensor
  assert.equal(at(567), 480) // half way, evenly
  assert.equal(at(700), 1400) // the path's own scale from the entry
  assert.equal(at(432), 50) // drawn back from the park
  const preload = (tip) => directFeedDistance(tip, 692, -250, 700, 900, 60, path, -200, 180)
  assert.equal(preload(492), 180) // a preload parked at another distance has its own place
  assert.equal(preload(442), 60)
  assert.equal(preload(467), 120)
})
test('the Bowden heading says when the unit makes no fast bowden move', () => {
  assert.equal(
    bowdenLengthLabel({
      gate: 0,
      unit: 'u',
      no_bowden_move: true,
      configuration: { calibration: { u: { bowden_lengths: { 0: -1 } } } },
    }),
    'Bowden · No fast bowden move',
  )
  assert.equal(
    bowdenLengthLabel({ gate: 0, unit: 'u', configuration: { calibration: { u: { bowden_lengths: { 0: -1 } } } } }),
    'Bowden · Uncalibrated',
  )
})

test('an uncalibrated Bowden says the maximum its unit homes over, and a calibrated one does not', () => {
  const state = (length, maximum) => ({
    gate: 0,
    unit: 'b',
    units: ['a', 'b'],
    configuration: {
      calibration: { b: { bowden_lengths: { 0: length } } },
      parameters: { 0: { bowden_homing_max: 900 }, 1: { bowden_homing_max: maximum } },
    },
  })
  assert.equal(bowdenMaxLabel(state(-1, 2000)), 'Using max 2000mm')
  assert.equal(bowdenMaxLabel(state(550, 2000)), '')
  assert.equal(bowdenMaxLabel(state(-1, undefined)), '')
  assert.equal(bowdenMaxLabel({ ...state(-1, 2000), no_bowden_move: true }), '')
})

test('the bypass slot is named in its tooltip and on the Bowden, and is never a preload or an eject', () => {
  const s = {
    bypass_gate: 2,
    num_gates: 2,
    gate: 0,
    gate_status: [1, 1, 0],
    gate_colors: ['aa0000', '00bb00', '808182'],
    gate_color_alpha: ['', '', 'e3'],
    gate_map: { material: ['PLA', 'PLA', ''] },
  }
  assert.equal(spoolTooltip(s, 2), 'Bypass · Not selected')
  const loaded = {
    ...s,
    gate: 2,
    filament_pos: 10,
    gate_status: [1, 1, 1],
    bypass_colored: true,
    gate_colors: ['aa0000', '00bb00', 'ff0000'],
    gate_color_alpha: ['', '', ''],
    gate_map: { material: ['PLA', 'PLA', 'PETG'] },
  }
  assert.equal(spoolTooltip(loaded, 2), 'Bypass · Loaded\nMaterial: PETG\nColor: #ff0000')
  assert.equal(spoolTooltip({ ...loaded, filament_pos: 0 }, 2).split('\n')[0], 'Bypass · Selected')
  assert.equal(bowdenLengthLabel(loaded), 'Bowden · Bypass')
  assert.equal(gateTransition(s, loaded), null)
  assert.deepEqual(gateTransition({ ...s, gate_status: [0, 1, 0] }, loaded), { gate: 0, kind: 'preloaded' })
})

test('a filament fed by hand rises from the spool in its own time', () => {
  const gone = withdrawTip(null, { gate: 2, tip: 300, empty: true, spool: 10, now: 0 })
  assert.equal(withdrawTip(gone, { gate: 2, tip: 300, empty: false, spool: 10, now: 100 }).tip < 300, true)
  const fed = (previous, now) =>
    withdrawTip(previous, { gate: 2, tip: 300, empty: false, spool: 10, now, duration: 700 })
  const started = fed(gone, 0)
  assert.equal(fed(started, 500).tip < 300, true)
  assert.equal(fed(started, 700).tip, 300)
})

test('the header names a G0 or G1 by what it moved, and any other step by its label', () => {
  const move = (label, motor_mode, more = {}) => ({
    kind: 'movement',
    label,
    source: 'mmu_gcode',
    telemetry: { start: { label, source: 'mmu_gcode', motor_mode } },
    ...more,
  })
  assert.equal(stepHeading(move('G1 E-2.6 F323.99999999999994', 'extruder')), 'G1 · EXTRUDER')
  assert.equal(stepHeading(move('G1 E10 F600', 'synced')), 'G1 · GEAR+EXTRUDER')
  assert.equal(stepHeading(move('G1 X10 E2 F600', 'extruder', { toolhead: {} })), 'G1 · EXTRUDER+TOOLHEAD')
  assert.equal(stepHeading({ kind: 'toolhead', command: 'G0', label: 'G0 X10 Y20 F6000' }), 'G0 · TOOLHEAD')
  assert.equal(stepHeading({ label: 'G1 E5 F300', source: 'mmu_gcode', motor_mode: 'extruder' }), 'G1 · EXTRUDER') // A move still under way
  assert.equal(
    stepHeading({
      kind: 'movement',
      label: 'Loading filament to nozzle',
      telemetry: { start: { source: 'move_filament', motor_mode: 'extruder' } },
    }),
    'Loading filament to nozzle',
  )
  assert.equal(stepHeading({ kind: 'toolchange', label: 'MMU_LOAD' }), 'MMU_LOAD')
})

test('the selected gate keeps a dim cone tip in its branch while its bright one fades during a gate change', () => {
  assert.equal(parkedTipShown(1, 2, 1), true)
  assert.equal(parkedTipShown(2, 2, 1), false) // the bright tip covers it
  assert.equal(parkedTipShown(2, 2, 0.4), true)
})

test('a parking label too near the one before it moves clear on the side its own dimension is on', () => {
  assert.equal(clearLabelY(460, 466), 453) // a preload parked above the gate park's span
  assert.equal(clearLabelY(470, 466), 479)
  assert.equal(clearLabelY(480, 466), 480)
  assert.equal(clearLabelY(446, -Infinity), 446)
})

test('an unload and a preload homing on one sensor share the room behind it in proportion to their distances', () => {
  assert.deepEqual(sharedParkReach(-25, null, 100), { unload: 100, preload: null })
  assert.deepEqual(sharedParkReach(-25, -20, 100), { unload: 100, preload: 80 })
  assert.deepEqual(sharedParkReach(-20, -40, 100), { unload: 50, preload: 100 })
  // Nearly the same distance: still drawn apart
  assert.deepEqual(sharedParkReach(-25, -24, 100), { unload: 100, preload: 95 })
  // A preload parking forward of the sensor has no place behind it
  assert.deepEqual(sharedParkReach(-25, 10, 100), { unload: 100, preload: null })
  assert.deepEqual(sharedParkReach(10, 20, 24), { unload: 12, preload: 24 })
})

test('a filament the gate still has is drawn no further back than the gears', () => {
  const entry = (state) => ({ sensors: { 'unit0:mmu_entry_0': { state, enabled: true, position: -150 } } })
  assert.equal(heldAtGears(20, 60, 0, { ...entry(true), gate_status: [1] }), 60)
  assert.equal(heldAtGears(80, 60, 0, { ...entry(true), gate_status: [1] }), 80)
  // Gone once the entry sensor clears or the gate is empty
  assert.equal(heldAtGears(20, 60, 0, { ...entry(false), gate_status: [1] }), 20)
  assert.equal(heldAtGears(20, 60, 0, { ...entry(true), gate_status: [0] }), 20)
  // With no entry sensor the gate's status alone decides
  assert.equal(heldAtGears(20, 60, 0, { sensors: {}, gate_status: [1] }), 60)
})

test('a park behind where the path map ends still moves with its filament', () => {
  const scale = (x) => Math.max(0, x + 190)
  const at = (tip) => switchFilamentDistance(tip, 10, -250, 700, 400, scale, null, 300)
  assert.equal(at(-240), 300)
  assert.equal(at(-200), 316)
  assert.equal(at(-300), 276)
})

test('a scene wider than usual gives the rack more room: more gates to a row, and less to scroll to', () => {
  const options = { spacing: 54, angle: (77 * Math.PI) / 180, focus: 10 }
  const units = [
    { name: 'a', gates: Array.from({ length: 16 }, (_, i) => i), selector_type: 'LinearSelector' },
    { name: 'b', gates: [16, 17, 18], selector_type: 'LinearSelector' },
  ]
  const usual = rackGrid(units, { ...options, bleed: 10 }),
    wide = rackGrid(units, { ...options, bleed: 510, extend: 500 })
  assert.equal(usual.units[0].rows, 2)
  assert.equal(wide.units[0].rows, 1)
  assert.ok(usual.overflow.left && !wide.overflow.left && !wide.overflow.right)
  // With all of it in view there is nowhere to scroll to
  assert.equal(rackGrid(units, { ...options, bleed: 510, extend: 500, manual: 100000 }).manual, 0)
})
