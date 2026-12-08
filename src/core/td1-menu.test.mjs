/*
 * Happy Hare Console
 * Tests: td1-menu
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for td1-menu.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { td1Menu } from './td1-menu.ts'

const objects = (mmu = {}) => ({
  mmu: {
    enabled: true,
    gate: 0,
    filament_pos: 0,
    gate_status: [1, 1, 0, 1],
    td1: ['enabled', 'auto', 'enabled', 'disabled'],
    gate_td1_color: ['ff8800', '', '', ''],
    pending_td1: null,
    ...mmu,
  },
  mmu_machine: { num_units: 1, unit_0: { first_gate: 0, num_gates: 4, can_crossload: false } },
  print_stats: { state: 'standby' },
  idle_timeout: { state: 'Idle' },
})
const shown = (o, target, connected = true) =>
  td1Menu(o, target, connected).map((item) => [item.label, item.command, item.disabled])

test('a scanner in the path measures its gate, moving the filament unless it is loaded, and sets how it is used', () => {
  assert.deepEqual(shown(objects(), { gate: 0 }), [
    ['Measure · moves filament', 'MMU_CHECK_GATE GATE=0 TD1_UPDATE=1', false],
    ['Apply measured color', 'MMU_TD1 GATE=0 SET_COLOR=1', false],
    ['Scan on every load: on', 'MMU_TD1 GATE=0 AUTO=1', false],
    ['Disable scanner', 'MMU_TD1 GATE=0 ENABLE=0', false],
  ])
  assert.deepEqual(shown(objects({ filament_pos: 10 }), { gate: 0 })[0], [
    'Measure',
    'MMU_TD1 GATE=0 REGISTER=1',
    false,
  ])
  // Another gate's filament is in the way, an empty gate has none to move, and a gate with no reading has no color
  assert.deepEqual(
    shown(objects({ filament_pos: 10 }), { gate: 1 }).map((item) => item[2]),
    [true, true, false, false],
  )
  assert.equal(shown(objects(), { gate: 1 })[2][1], 'MMU_TD1 GATE=1 AUTO=0')
  assert.equal(shown(objects(), { gate: 2 })[0][2], true)
  assert.deepEqual(shown(objects(), { gate: 3 }), [['Enable scanner', 'MMU_TD1 GATE=3 ENABLE=1', false]])
  assert.ok(
    td1Menu({ ...objects(), print_stats: { state: 'printing' } }, { gate: 0 }, true).every((item) => item.disabled),
  )
  assert.ok(td1Menu(objects(), { gate: 0 }, false).every((item) => item.disabled))
})

test('the off-path scanner gives a waiting reading to the selected gate, where that has no scanner of its own', () => {
  const none = objects({ td1: ['none', 'none', 'none', 'none'], pending_td1: { td: 2.4, color: '3366ff' } })
  assert.deepEqual(shown(none, { offpath: 0 }), [
    ['Apply waiting reading to gate 0', 'MMU_TD1 GATE=0 REGISTER=1', false],
    ['Discard waiting reading', 'MMU_TD1 CLEAR_PENDING=1', false],
    ['Read now', 'MMU_TD1 OFFPATH=1 UNIT=0 READ=1', false],
  ])
  assert.deepEqual(
    shown(objects(), { offpath: 0 }).map((item) => item[2]),
    [true, true, false],
  )
  assert.equal(shown(objects({ gate: -1, td1: [] }), { offpath: 0 })[0][2], true)
})
