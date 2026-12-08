/*
 * Happy Hare Console
 * Tests: td1
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for td1.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { td1Scanner, td1Tooltip, td1Opacity } from './td1.ts'
import { gateDevicePositions, mergedDevicePositions } from '../core/parking.ts'
import { TelemetryReplay } from '../core/telemetry.ts'
import { liveMachine } from '../core/live-config.ts'
import { unitInfo, savedUnits, recordedUnitInfo } from '../core/unit-info.ts'

const state = (fields = {}) => ({
  unit_layouts: [{ name: 'unit0', gates: [0, 1, 2, 3] }],
  gate_map: { td: [1.5, null, null, null] },
  td1: { devices: ['A', 'B', '', 'A'], colors: ['ff8800', '', '', ''], modes: ['auto', 'enabled', '', 'disabled'] },
  ...fields,
})

test('a serial that another gate of the unit names is one scanner in the shared Bowden, a blank entry no scanner', () => {
  assert.deepEqual(td1Scanner(state(), 0), {
    gate: 0,
    serial: 'A',
    shared: true,
    color: 'ff8800',
    td: 1.5,
    mode: 'auto',
  })
  assert.deepEqual(td1Scanner(state(), 1), {
    gate: 1,
    serial: 'B',
    shared: false,
    color: null,
    td: null,
    mode: 'enabled',
  })
  assert.equal(td1Scanner(state(), 2), null)
  assert.equal(td1Scanner({}, 0), null)
})

test('the scanner says what it measured for its gate, and is dimmed where it is disabled or its gate is not selected', () => {
  assert.deepEqual(td1Tooltip(td1Scanner(state(), 0)).split('\n'), [
    'TD-1 scanner A',
    'Shared Bowden · Gate 0',
    'Color: #ff8800',
    'TD: 1.5',
    'Scans on every load',
  ])
  assert.match(td1Tooltip(td1Scanner(state(), 1)), /^TD-1 scanner B\nGate 1\nNo reading/)
  assert.equal(td1Opacity(td1Scanner(state(), 1)), '1.00')
  assert.equal(td1Opacity(td1Scanner(state(), 1), 0), '0.55')
  assert.equal(td1Opacity(td1Scanner(state(), 3)), '0.45')
})

test("a scanner takes no place among a linear selector's sensors, and a merged selector's shared one is at the top", () => {
  const sensors = [
    ['unit0:mmu_exit_0', { position: 0 }],
    ['unit0:mmu_shared_exit', { position: 10 }],
  ]
  const shared = state({ gate: 0, unit: 'unit0', devices: {} }),
    none = state({ gate: 2, unit: 'unit0', devices: {} })
  assert.deepEqual(gateDevicePositions(shared, sensors), { exit: 260, sharedExit: 228 })
  assert.equal(mergedDevicePositions(shared, sensors).td1, 'T')
  // A gate's own is on its branch, not the Bowden
  assert.equal(mergedDevicePositions(state({ gate: 1, unit: 'unit0', devices: {} }), sensors).td1, undefined)
  assert.equal(mergedDevicePositions(none, sensors).td1, undefined)
})

test("the scene carries each gate's scanner and reading from a recording, and none for the bypass", () => {
  const r = new TelemetryReplay()
  r.accept(JSON.parse(fs.readFileSync(new URL('../fixtures/ercf-vvd.json', import.meta.url))))
  assert.ok(r.snapshot().td1.devices.every((serial) => serial === '')) // A recording made before it was captured
  const machine = r.facts.printer.mmu_machine,
    [first] = Object.keys(machine.units),
    gates = machine.units[first].gates
  machine.units[first].td1_devices = gates.map(() => 'TD1-X')
  r.facts.printer.mmu.gate_td1_color = gates.map(() => '3399ff')
  const s = r.snapshot()
  assert.deepEqual(
    s.td1.devices.slice(0, gates.length),
    gates.map(() => 'TD1-X'),
  )
  assert.equal(s.td1.devices[s.bypass_gate], '')
  assert.equal(td1Scanner(s, gates[0]).color, '3399ff')
})

test("a connected printer's td1_devices is read as Klipper reports it or as it was written", () => {
  const objects = (devices) => ({
    configfile: {
      settings: { mmu_machine: { units: ['unit0'] }, 'mmu_unit unit0': { num_gates: 3, td1_devices: devices } },
    },
  })
  assert.deepEqual(liveMachine(objects(['A', '', 'A'])).units.unit0.td1_devices, ['A', '', 'A'])
  assert.deepEqual(liveMachine(objects('A, , A')).units.unit0.td1_devices, ['A', '', 'A'])
})

test('a unit says which off-path scanner it has, live and in a recording', () => {
  const machine = { num_units: 1, unit_0: { name: 'unit0', first_gate: 0, num_gates: 2, td1_device: 'TD1-BENCH' } }
  assert.equal(unitInfo({ mmu_machine: machine }, 0)[0].td1Device, 'TD1-BENCH')
  assert.equal(savedUnits(machine).unit_0.td1_device, 'TD1-BENCH')
  const recorded = {
    state: { printer: { mmu_machine: { units: { unit0: { gates: [0, 1], td1_device: 'TD1-BENCH' } } } } },
  }
  assert.equal(recordedUnitInfo(recorded, 0)[0].td1Device, 'TD1-BENCH')
})
