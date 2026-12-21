/*
 * Happy Hare Console
 * Tests: scene-state
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for scene-state.ts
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
import { TelemetryReplay } from './telemetry.ts'
import { statusText } from './util.ts'

test("the scene carries the toolhead's display name from a recording and from the printer's configuration", async () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const toolhead = r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit].toolhead
  assert.equal(r.snapshot().toolhead_name, '') // A recording made before it was captured
  toolhead.display_name = 'Jabberwocky'
  assert.equal(r.snapshot().toolhead_name, 'Jabberwocky')
  toolhead.display_name = 'Other/Unknown'
  assert.equal(r.snapshot().toolhead_name, '')
  const { LiveState } = await import('./live-state.ts')
  const { liveObjects } = await import('./live-fixture.mjs')
  const objects = liveObjects('ercf-vvd')
  const section = `mmu_toolhead ${objects.configfile.settings['mmu_unit unit0'].toolhead}`
  objects.configfile.settings[section].display_name = 'Jabberwocky'
  assert.equal(new LiveState().accept(objects, 1).toolhead_name, 'Jabberwocky')
})

test('the scene carries the encoder resolution the tip tolerance is based on', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const unit = r.facts.printer.mmu_machine.units[r.facts.printer.mmu.unit]
  unit.encoder.parameters = { resolution: 0.979 }
  assert.equal(r.snapshot().devices[`${r.facts.printer.mmu.unit}:encoder`].resolution, 0.979)
  delete unit.encoder.parameters
  assert.equal(r.snapshot().devices[`${r.facts.printer.mmu.unit}:encoder`].resolution, undefined)
})

test('the device readout names the extruder, encoder and buffer objects by their MMU names', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const names = Object.keys(r.snapshot().object_status)
  assert.ok(names.some((n) => n.startsWith('mmu_extruder ')))
  assert.ok(names.every((n) => !n.startsWith('mmu_toolhead ')))
  assert.ok(names.some((n) => n.startsWith('mmu_encoder ')))
})

test('a cut fragment stays in the extruder when another gate has a different Bowden length', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const first = r.snapshot(),
    name = first.filament.extruder
  r.fragments[name] = {
    start: first.layout.nozzle - 30,
    end: first.layout.nozzle - 10,
    tip_shape: 'cone',
    color: 'ff0000',
  }
  const mmu = r.facts.printer.mmu,
    unit = r.facts.printer.mmu_machine.units[mmu.unit]
  unit.bowden_lengths[mmu.gate] = (unit.bowden_lengths[mmu.gate] || 700) + 120
  const moved = r.snapshot()
  assert.equal(moved.layout.nozzle, first.layout.nozzle + 120)
  assert.equal(moved.layout.nozzle - moved.retained_segment.end, 10)
  assert.equal(moved.layout.nozzle - moved.retained_segment.start, 30)
})

test('a cut fragment starts where Happy Hare reports its position', () => {
  const r = new TelemetryReplay()
  const session = JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url)))[0]
  const printer = session.state.printer
  Object.assign(printer.mmu_machine.units[printer.mmu.unit].extruder, {
    filament_cut_fragment: 60,
    filament_cut_fragment_position: 80,
  })
  r.accept([session])
  const s = r.snapshot()
  assert.equal(s.layout.nozzle - s.retained_segment.start, 80)
  assert.equal(s.layout.nozzle - s.retained_segment.end, 20)
})

test('the extruder readout shows the status the MMU exposes', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const status = r.snapshot().object_status
  const key = Object.keys(status).find((n) => n.startsWith('mmu_extruder '))
  assert.equal(status[key].extruder_name, r.snapshot().filament.extruder)
  assert.ok('filament_remaining_color' in status[key])
})

test('the status readout rounds distances to two decimal places', () => {
  assert.equal(
    statusText({ filament_cut_fragment: 4.999375000000001, extruder_name: 'extruder', filament_remaining_temp: 220 }),
    '{"filament_cut_fragment":5,"extruder_name":"extruder","filament_remaining_temp":220}',
  )
  assert.equal(statusText({ encoder_pos: 2199.8123 }), '{"encoder_pos":2199.81}')
  assert.equal(statusText(null), 'No status exposed')
})

test('a gate sensor the unit neither homes nor preloads on has only an assumed position', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const mmu = r.facts.printer.mmu,
    unit = r.facts.printer.mmu_machine.units[mmu.unit]
  mmu.sensors[`${mmu.unit}:mmu_shared_exit`] = { triggered: false, enabled: true }
  Object.assign(unit.parameters, { gate_homing_endstop: 'encoder', gate_preload_endstop: 'encoder' })
  assert.equal(r.snapshot().sensors[`${mmu.unit}:mmu_shared_exit`].assumed, true)
  unit.parameters.gate_homing_endstop = 'mmu_shared_exit'
  assert.equal(r.snapshot().sensors[`${mmu.unit}:mmu_shared_exit`].assumed, false)
  Object.assign(unit.parameters, { gate_homing_endstop: 'encoder', gate_preload_endstop: 'mmu_shared_exit' })
  assert.equal(r.snapshot().sensors[`${mmu.unit}:mmu_shared_exit`].assumed, false)
})

test("the device readout lists only the selected unit's objects", () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const mmu = r.facts.printer.mmu,
    units = r.facts.printer.mmu_machine.units
  for (const [name, unit] of Object.entries(units)) {
    mmu.unit = name
    mmu.gate = unit.gates[0]
    const names = Object.keys(r.snapshot().object_status)
    assert.equal(
      names.some((n) => n.startsWith('mmu_encoder ')),
      Boolean(unit.encoder),
      name,
    )
    assert.equal(
      names.some((n) => n.startsWith('mmu_buffer ')),
      Boolean(unit.buffer),
      name,
    )
    assert.equal(names.filter((n) => n.startsWith('mmu_extruder ')).length, 1, name)
  }
})
test('an unloaded gate is at the preload park unless Happy Hare has it as unloaded or empty, where the preload differs', async () => {
  const { parkedAt, preloadPark, SceneModel } = await import('./scene-state.ts')
  const s = {
    gate: 1,
    gate_status: [2, 1, 0, -1],
    tips: [],
    active_sensors: ['u:mmu_exit_1', 'u:mmu_shared_exit'],
    sensors: { 'u:mmu_exit_1': { position: 0 }, 'u:mmu_shared_exit': { position: 10 } },
    layout: { extruder_entry: 560, extruder_gears: 560, nozzle: 610 },
    encoder_reference: { endstop: 'mmu_shared_exit', parking: -100 },
    preload_reference: { endstop: 'mmu_exit', parking: 10 },
  }
  assert.deepEqual(
    [0, 1, 2, 3].map((gate) => parkedAt(s, gate)),
    ['gate', 'preload', 'gate', 'preload'],
  )
  assert.equal(parkedAt({ ...s, preload_reference: { endstop: 'unit0:mmu_shared_exit', parking: -100 } }, 1), 'gate')
  assert.equal(parkedAt({ ...s, preload_reference: undefined }, 1), 'gate')
  assert.equal(parkedAt({ ...s, unloaded_gates: [1] }, 1), 'gate') // Seen unloading, before Happy Hare has marked it buffered
  // Before the unloaded park (-90), whatever the nominal place of the exit sensor
  assert.equal(preloadPark(s, 10, 0), -100)
  assert.equal(preloadPark({ ...s, preload_reference: { endstop: 'mmu_shared_exit', parking: -40 } }, 10, 10), -30)
  const model = new SceneModel()
  assert.equal(model.logicalTip(s, 0), -100)
  assert.equal(model.logicalTip({ ...s, gate: 0 }, 0), -90)
})

test("a translucent filament's alpha is in the scene beside its six-digit colour", () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  r.facts.printer.mmu.gate_color[0] = 'aa0000'
  r.facts.printer.mmu.gate_color[1] = '00bb00'
  r.facts.printer.mmu.gate_color[2] = '0000cc'
  assert.deepEqual(r.snapshot().gate_color_alpha.slice(0, 3), ['', '', '']) // A recording made before it was captured
  r.facts.printer.mmu.gate_color_alpha = ['80', '', 'ZZ']
  assert.deepEqual(r.snapshot().gate_color_alpha.slice(0, 3), ['80', '', ''])
  // A filament whose colour is not known is the default grey, see-through
  r.facts.printer.mmu.gate_color[1] = '808182'
  assert.deepEqual([r.snapshot().gate_colors[1], r.snapshot().gate_color_alpha[1]], ['808182', 'e3'])
  // The selected gate's filament, drawn through the path, has its alpha too
  r.facts.printer.mmu.gate = 0
  assert.deepEqual([r.snapshot().filament.incoming_color, r.snapshot().filament.incoming_alpha], ['aa0000', '80'])
})

test('the bypass is the slot after the last gate, in the unit that shows it or else in one of its own', () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  const mmu = r.facts.printer.mmu,
    machine = r.facts.printer.mmu_machine,
    slot = machine.num_gates,
    units = Object.keys(machine.units)
  let s = r.snapshot()
  assert.deepEqual([s.bypass_gate, s.num_gates, s.gate_colors.length, s.gate_status[slot]], [slot, slot, slot + 1, 0])
  assert.deepEqual(s.unit_layouts.at(-1), {
    name: '(bypass)',
    gates: [slot],
    selector_type: 'LinearSelector',
    buffer: null,
    bypass: true,
  })
  machine.units[units[0]].has_bypass = true
  s = r.snapshot()
  assert.deepEqual([s.unit_layouts.length, s.unit_layouts[0].gates.at(-1)], [units.length, slot])
  // Selected, it is the scene's gate and takes the filament Happy Hare holds for it
  Object.assign(mmu, {
    gate: -2,
    tool: -2,
    unit: units[0],
    filament_pos: 0,
    bypass_filament: { color: 'ff0000', material: 'PLA' },
  })
  s = r.snapshot()
  assert.deepEqual(
    [s.gate, s.rack_unit, s.gate_colors[slot], s.gate_map.material[slot], s.gate_status[slot]],
    [slot, units[0], 'ff0000', 'PLA', 0],
  )
  assert.ok(s.unit_gates.includes(slot))
  mmu.filament_pos = 10
  assert.equal(r.snapshot().gate_status[slot], 1)
  // With no unit showing it, its lane has none of the selected unit's hardware
  machine.mmu_cutter = { blade_pos: 35 }
  assert.ok(r.snapshot().cutters.some((cutter) => cutter.kind === 'mmu'))
  machine.units[units[0]].has_bypass = false
  s = r.snapshot()
  assert.deepEqual([s.rack_unit, s.unit_gates, s.devices], ['(bypass)', [slot], {}])
  assert.ok(!s.cutters.some((cutter) => cutter.kind === 'mmu'))
})
