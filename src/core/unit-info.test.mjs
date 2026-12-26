/*
 * Happy Hare Console
 * Tests: unit-info
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for unit-info.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { unitInfo, unitObjectFields, footerFit, footerTooltip, climateTooltip } from './unit-info.ts'
import { unitLogo } from './unit-icons.ts'

const machine = (...units) => ({
  num_units: units.length,
  ...Object.fromEntries(units.map((u, i) => [`unit_${i}`, u])),
})
const unit = (fields = {}) => ({
  name: 'unit0',
  display_name: 'KMS-0',
  vendor: 'KMS',
  first_gate: 0,
  num_gates: 4,
  ...fields,
})

test('each vendor has its logo, an unknown one gets Happy Hare, and EMU has a dark variant', () => {
  assert.notEqual(unitLogo('ERCF').path, unitLogo('BoxTurtle').path)
  assert.equal(unitLogo('ERCF').square, true)
  assert.equal(unitLogo('BoxTurtle').square, false)
  assert.equal(unitLogo('Prusa').path, unitLogo('Unknown').path)
  assert.notEqual(unitLogo('EMU', true).path, unitLogo('EMU').path)
  assert.equal(unitLogo('ERCF', true).path, unitLogo('ERCF').path)
})

test('a unit is named by its display name, or its name when it has none', () => {
  const [first, second] = unitInfo(
    { mmu_machine: machine(unit(), unit({ name: 'unit1', display_name: '', vendor: undefined, first_gate: 4 })) },
    0,
  )
  assert.equal(first.display_name, 'KMS-0')
  assert.equal(second.display_name, 'unit1')
  assert.equal(second.vendor, 'Unknown')
  assert.deepEqual(second.gates, [4, 5, 6, 7])
  assert.equal(unitInfo({}, 0), null)
})

test('the gates with a reader of their own are listed, a unit with only a shared reader having none', () => {
  const [own, shared] = unitInfo(
    {
      mmu_machine: machine(
        unit({ nfc_readers: ['nfc0', '', '"nfc2"', ''] }),
        unit({ name: 'unit1', first_gate: 4, nfc_reader: 'shared' }),
      ),
    },
    0,
  )
  assert.deepEqual(own.nfcGates, [0, 2])
  assert.deepEqual(shared.nfcGates, [])
})

test('a single heater and sensor give whole-number readings, and the heater shows only with a target', () => {
  const objects = {
    mmu_machine: machine(unit({ filament_heater: '"heater_generic dry"', environment_sensor: 'bme280 box' })),
    'heater_generic dry': { temperature: 31.2, target: 0 },
    'bme280 box': { temperature: 44.6, humidity: 12.4 },
  }
  let [info] = unitInfo(objects, 0)
  assert.deepEqual([info.humidity, info.temperature, info.heater, info.heaterIcon], ['12%', '45°C', undefined, null])
  assert.equal(info.tooltip, null)
  objects['heater_generic dry'].target = 60
  ;[info] = unitInfo(objects, 0)
  assert.deepEqual([info.heater, info.heaterIcon], ['60°C', 'heater'])
})

test('a sensor named without its type is found under the known sensor types', () => {
  const objects = {
    mmu_machine: machine(unit({ environment_sensor: 'sensor box' })),
    'aht2x box': { temperature: 30, humidity: 20 },
  }
  assert.equal(unitInfo(objects, 0)[0].temperature, '30°C')
})

test('per-gate heaters and sensors show the selected gate, marked as one of several', () => {
  const objects = {
    mmu_machine: machine(
      unit({
        filament_heaters: ['heater_generic h0', 'heater_generic h1', '', ''],
        environment_sensors: ['bme280 s0', 'bme280 s1', '', ''],
      }),
    ),
    'heater_generic h0': { target: 0 },
    'heater_generic h1': { target: 55 },
    'bme280 s0': { temperature: 25, humidity: 30 },
    'bme280 s1': { temperature: 48, humidity: 9 },
  }
  let [info] = unitInfo(objects, 1)
  assert.deepEqual(
    [info.humidity, info.temperature, info.heater, info.heaterIcon],
    ['9% ...', '48°C', '55°C ...', 'heater'],
  )
  ;[info] = unitInfo(objects, -1)
  assert.deepEqual([info.humidity, info.temperature, info.heater, info.heaterIcon], ['...', '...', '...', 'heater'])
  assert.equal(info.tooltip, 'Gate 0: 25°C/30%\nGate 1: 48°C/9%, Heater: 55°C')
})

test("a drying unit shows the drying icon and each gate's drying state in the tooltip", () => {
  const objects = {
    mmu: { drying_state: ['active', 'queued', 'complete', 'cancelled'] },
    mmu_machine: machine(
      unit({ filament_heaters: ['heater_generic h0', 'heater_generic h1', 'heater_generic h2', 'heater_generic h3'] }),
    ),
    'heater_generic h0': { target: 60 },
    'heater_generic h1': { target: 0 },
    'heater_generic h2': { target: 0 },
    'heater_generic h3': { target: 0 },
  }
  const [info] = unitInfo(objects, 0)
  assert.equal(info.heaterIcon, 'drying')
  assert.equal(
    info.tooltip,
    'Gate 0: Drying: 60°C\nGate 1: Drying queued\nGate 2: Drying complete\nGate 3: Drying cancelled',
  )
})

test('a narrow footer gives up the reading icons, an idle reader, the logo, the heater and then its text, in that order', () => {
  const info = { humidity: '40%', temperature: '25°C', heaterIcon: 'heater', heater: '60°C' }
  const kept = (...args) =>
    Object.entries(footerFit(...args))
      .filter(([, keep]) => keep)
      .map(([part]) => part)
      .join(' ')
  assert.equal(kept(info, 200), 'icons logo heater text')
  assert.equal(kept(info, 170), 'logo heater text')
  assert.equal(kept(info, 200, { reader: 35 }), 'logo heater text')
  assert.equal(kept(info, 260, { reader: 35 }), 'icons reader logo heater text')
  // A reader holding a tag, or a spool waiting, is never the one to go: the readings and name go instead
  assert.equal(kept(info, 200, { reader: 70, active: true }), 'reader heater text')
  assert.equal(kept(info, 160, { reader: 70, active: true }), 'reader text')
  assert.equal(kept(info, 120, { reader: 70, active: true }), 'reader')
  assert.equal(kept(info, 120, { reader: 35 }), 'heater text')
  assert.equal(kept({}, 60, { reader: 35 }), 'icons reader logo text')
  // A strip that gave something up says it all in its tooltip; icons alone take nothing away
  const unit = { ...info, display_name: 'Night Owl', vendor: 'Armored Turtle', nfcReader: 'unit0_nfc' }
  assert.equal(footerTooltip(unit, footerFit(unit, 170)), null)
  const asked = { reader: 70, active: true }
  assert.equal(
    footerTooltip(unit, footerFit(unit, 120, asked), asked),
    'Night Owl\nVendor: Armored Turtle\nTemperature: 25°C\nHumidity: 40%\nHeater: 60°C\nShared NFC reader: unit0_nfc',
  )
  assert.equal(footerFit(info, 400, { logo: false }).logo, false)
})

test('a footer too narrow for its name gives up what makes room for it, keeping the reading icons that do not', () => {
  const kept = (...args) =>
    Object.entries(footerFit(...args))
      .filter(([, keep]) => keep)
      .map(([part]) => part)
      .join(' ')
  assert.equal(kept({ display_name: 'NightOwl-0' }, 120), 'icons text')
  assert.equal(kept({ display_name: 'NightOwl-0' }, 140), 'icons logo text')
  assert.equal(kept({ display_name: 'NightOwl-0' }, 120, { name: false }), 'icons logo text')
})

test('a unit with a managed fan shows whether it is turning, and says its mode', () => {
  const objects = {
    mmu_machine: machine(unit({ fan: 'fan_generic _unit0_fan' }), unit({ name: 'unit1', first_gate: 4 })),
    mmu: { fans: [{ unit: 'unit0', first_gate: 0, per_gate: false, enabled: true, modes: [2] }] },
    'fan_generic _unit0_fan': { speed: 0 },
  }
  let [info, other] = unitInfo(objects, 0)
  assert.deepEqual([info.fan, info.fanTooltip], ['stopped', 'Fan: Auto, stopped'])
  // A unit Happy Hare manages no fan for shows none
  assert.deepEqual([other.fan, other.fanTooltip], [null, null])
  objects.mmu.fans[0].modes = [1]
  objects['fan_generic _unit0_fan'].speed = 0.8
  ;[info] = unitInfo(objects, 0)
  assert.deepEqual([info.fan, info.fanTooltip], ['running', 'Fan: On, running'])
})

test('a unit with a fan for each gate turns its icon while any of them does, and lists the gates that have one', () => {
  const objects = {
    mmu_machine: machine(unit({ fans: ['fan_generic f0', 'fan_generic f1', '', 'fan_generic f3'] })),
    mmu: { fans: [{ unit: 'unit0', first_gate: 0, per_gate: true, enabled: true, modes: [0, 2, null, 1] }] },
    'fan_generic f0': { speed: 0 },
    'fan_generic f1': { speed: 0 },
    'fan_generic f3': { speed: 1 },
  }
  const [info] = unitInfo(objects, 0)
  assert.equal(info.fan, 'running')
  assert.equal(info.fanTooltip, 'Gate 0 fan: Off, stopped\nGate 1 fan: Auto, stopped\nGate 3 fan: On, running')
})

test("the climate row's tooltip gives the readings, the drying cycle asked for, the fan and each gate's own", () => {
  const objects = {
    mmu_machine: machine(
      unit({ filament_heater: 'heater_generic dry', environment_sensor: 'bme280 box', fan: 'fan_generic box' }),
      unit({ name: 'unit1', first_gate: 4 }),
    ),
    mmu: {
      drying_state: ['active', 'active', 'active', 'active'],
      drying: [{ temp: 50, time: 90, humidity_target: 25 }, null],
      fans: [{ unit: 'unit0', first_gate: 0, per_gate: false, enabled: true, modes: [2] }],
    },
    'heater_generic dry': { target: 50 },
    'bme280 box': { temperature: 31, humidity: 40 },
    'fan_generic box': { speed: 0 },
  }
  let [info, bare] = unitInfo(objects, 0)
  assert.equal(
    climateTooltip(info),
    'Temperature: 31°C\nHumidity: 40%\nDrying: 50°C\nDrying time: 1h 30m\nTarget humidity: 25%\nFan: Auto, stopped',
  )
  // A unit with nothing to report has no tooltip
  assert.equal(climateTooltip(bare), null)
  objects.mmu.drying[0] = { temp: 50, time: 240, humidity_target: null }
  ;[info] = unitInfo(objects, 0)
  assert.equal(info.dryingTooltip, 'Drying time: 4h')
  objects.mmu.drying[0].time = 45
  ;[info] = unitInfo(objects, 0)
  assert.equal(info.dryingTooltip, 'Drying time: 45m')
})

test('a narrow footer gives up its fan before its heater, and then says the fan in its tooltip', () => {
  const info = { humidity: '40%', temperature: '25°C', heaterIcon: 'heater', heater: '60°C', fan: 'stopped' }
  const kept = (...args) =>
    Object.entries(footerFit(...args))
      .filter(([, keep]) => keep)
      .map(([part]) => part)
      .join(' ')
  assert.equal(kept(info, 220), 'icons logo fan heater text')
  assert.equal(kept(info, 120), 'heater text')
  const unit = { ...info, display_name: 'Night Owl', vendor: 'Unknown', fanTooltip: 'Fan: Auto, stopped' }
  assert.equal(footerTooltip(unit, footerFit(unit, 220)), null)
  assert.equal(
    footerTooltip(unit, footerFit(unit, 120)),
    'Night Owl\nTemperature: 25°C\nHumidity: 40%\nHeater: 60°C\nFan: Auto, stopped',
  )
})

test("humidity comes from the chip's own object where the sensor is named as a temperature_sensor", () => {
  const objects = {
    mmu_machine: machine(unit({ environment_sensor: 'temperature_sensor env' })),
    'temperature_sensor env': { temperature: 25 },
    'aht10 env': { temperature: 25, humidity: 40 },
  }
  assert.deepEqual([unitInfo(objects, 0)[0].humidity, unitInfo(objects, 0)[0].temperature], ['40%', '25°C'])
})

test("the subscription names the machine and each unit's heaters, sensors and fans that the printer has", () => {
  const wanted = unitObjectFields(
    machine(
      unit({ filament_heater: '"heater_generic dry"', environment_sensor: 'sensor box', fan: 'fan_generic box' }),
      unit({ filament_heaters: ['heater_generic h0', ''], environment_sensors: ['bme280 s0', 'bme280 gone'] }),
    ),
    ['heater_generic dry', 'aht2x box', 'heater_generic h0', 'bme280 s0', 'fan_generic box', 'extruder'],
  )
  assert.deepEqual(wanted, {
    mmu_machine: null,
    'heater_generic dry': ['target'],
    'aht2x box': ['temperature', 'humidity'],
    'heater_generic h0': ['target'],
    'bme280 s0': ['temperature', 'humidity'],
    'fan_generic box': ['speed'],
  })
})

test('a loaded recording shows the units saved with it, or its own unit names under the default logo', async () => {
  const { savedUnits, recordedUnitInfo } = await import('./unit-info.ts')
  const machine = {
    num_units: 1,
    unit_0: {
      name: 'unit0',
      display_name: 'Box Turtle',
      vendor: 'BoxTurtle',
      first_gate: 0,
      num_gates: 4,
      filament_heater: 'heater_generic dryer',
    },
  }
  const saved = savedUnits(machine)
  assert.deepEqual(saved, {
    num_units: 1,
    unit_0: { name: 'unit0', display_name: 'Box Turtle', vendor: 'BoxTurtle', first_gate: 0, num_gates: 4 },
  })
  assert.equal(
    savedUnits({ num_units: 1, unit_0: { name: 'unit0', require_bowden_move: false } }).unit_0.require_bowden_move,
    false,
  )
  const [info] = recordedUnitInfo({ console_units: saved }, 0)
  assert.deepEqual(
    [info.name, info.display_name, info.vendor, info.gates],
    ['unit0', 'Box Turtle', 'BoxTurtle', [0, 1, 2, 3]],
  )
  const plain = recordedUnitInfo(
    { state: { printer: { mmu_machine: { units: { unit0: { gates: [0, 1] }, unit1: { gates: [2, 3, 4] } } } } } },
    0,
  )
  assert.deepEqual(
    plain.map((u) => [u.name, u.vendor, u.gates]),
    [
      ['unit0', 'Unknown', [0, 1]],
      ['unit1', 'Unknown', [2, 3, 4]],
    ],
  )
})

test('the telemetry view reads the extruder target from the printer, as telemetry carries no heater state', async () => {
  const { extruderTarget } = await import('./unit-info.ts')
  assert.equal(extruderTarget({ extruder: { target: 215 } }, 'extruder'), 215)
  assert.equal(extruderTarget({}, 'extruder'), null)
})

test('every unit reports its own heating, per gate where it has a heater per gate', () => {
  const info = unitInfo(
    {
      mmu_machine: machine(
        unit({ filament_heater: 'heater_generic a' }),
        unit({ name: 'unit1', first_gate: 4, filament_heaters: ['heater_generic h4', 'heater_generic h5', '', ''] }),
      ),
      'heater_generic a': { target: 0 },
      'heater_generic h4': { target: 0 },
      'heater_generic h5': { target: 45 },
    },
    0,
  )
  assert.deepEqual(
    info.map((u) => [u.heating, u.heatingGates]),
    [
      [false, null],
      [true, [5]],
    ],
  )
})
