/*
 * Happy Hare Console
 * Tests: spool-drop
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for spool-drop.ts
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
  gcodeText,
  assignCommands,
  clearCommands,
  dropAction,
  dragRefusal,
  spoolmanModeLine,
  spoolmanModeParts,
} from './spool-drop.ts'

const spool = {
  id: 12,
  color: '36ad79',
  alpha: '80',
  colored: true,
  material: 'PETG',
  name: 'Galaxy "Black" #2; matte',
  vendor: 'eSun',
  temperature: 240,
  initial: 1000,
  remaining: 249.6,
  place: null,
}
const context = { mode: 'push', connected: true, enabled: true, loadedGate: -1, gateSpoolIds: [-1, 40, -1, -1] }

test('text is made safe to send inside quotes: Klipper ends a line at # or ;', () => {
  assert.equal(gcodeText('Galaxy "Black" #2; matte\nx'), 'Galaxy Black 2 matte x')
  assert.equal(gcodeText(null), '')
})

test('a drop sends the spool id with its attributes, whether or not Happy Hare will read Spoolman itself', () => {
  const sent =
    'MMU_GATE_MAP GATE=3 SPOOLID=12 NAME="Galaxy Black 2 matte" MATERIAL="PETG" VENDOR="eSun" COLOR=36ad7980 TEMP=240 WEIGHT=250 INITIAL_WEIGHT=1000 QUIET=1'
  for (const mode of ['off', 'readonly', 'push']) assert.deepEqual(assignCommands({ mode, gate: 3, spool }), [sent])
  // What Spoolman does not have is sent blank, so nothing of the gate's last filament is left
  const bare = {
    id: 4,
    color: '808182',
    alpha: 'ff',
    colored: false,
    material: '',
    name: '',
    vendor: '',
    temperature: null,
    initial: null,
    remaining: null,
    place: null,
  }
  assert.deepEqual(assignCommands({ mode: 'off', gate: 0, spool: bare }), [
    'MMU_GATE_MAP GATE=0 SPOOLID=4 NAME="" MATERIAL="" VENDOR="" COLOR="" WEIGHT=-1 INITIAL_WEIGHT=-1 QUIET=1',
  ])
})

test("the gate's status is left as it is: only a gate marked empty is set to unknown, to be checked", () => {
  assert.doesNotMatch(assignCommands({ mode: 'off', gate: 3, spool })[0], /AVAILABLE/)
  assert.match(assignCommands({ mode: 'off', gate: 3, spool, empty: true })[0], / AVAILABLE=-1 /)
  const statuses = { ...context, gateStatus: [1, 2, -1, 0] }
  for (const gate of [0, 2])
    assert.doesNotMatch(dropAction({ spool, fromGate: null }, { gate }, statuses).commands[0], /AVAILABLE/)
  assert.match(dropAction({ spool, fromGate: null }, { gate: 3 }, statuses).commands[0], / AVAILABLE=-1 /)
})

test("in pull mode Spoolman is told, as the gate map cannot be set locally; an empty gate's status still is", () => {
  assert.deepEqual(assignCommands({ mode: 'pull', gate: 3, spool }), ['MMU_SPOOLMAN GATE=3 SPOOLID=12 QUIET=1'])
  assert.deepEqual(assignCommands({ mode: 'pull', gate: 3, spool, empty: true }), [
    'MMU_SPOOLMAN GATE=3 SPOOLID=12 QUIET=1',
    'MMU_GATE_MAP GATE=3 AVAILABLE=-1 QUIET=1',
  ])
})

test('clearing a gate resets its attributes and marks it empty, but not where its filament is loaded to the toolhead', () => {
  const blank = 'MMU_GATE_MAP GATE=2 SPOOLID=-1 NAME="" MATERIAL="" VENDOR="" COLOR="" WEIGHT=-1 INITIAL_WEIGHT=-1'
  for (const mode of ['off', 'readonly', 'push']) {
    assert.deepEqual(clearCommands({ mode, gate: 2 }), [`${blank} AVAILABLE=0 QUIET=1`])
    assert.deepEqual(clearCommands({ mode, gate: 2, loaded: true }), [`${blank} QUIET=1`])
  }
  assert.deepEqual(clearCommands({ mode: 'pull', gate: 2 }), [
    'MMU_SPOOLMAN GATE=2 QUIET=1',
    'MMU_GATE_MAP GATE=2 AVAILABLE=0 QUIET=1',
  ])
  assert.deepEqual(clearCommands({ mode: 'pull', gate: 2, loaded: true }), ['MMU_SPOOLMAN GATE=2 QUIET=1'])
  const held = { ...context, gateSpoolIds: [-1, 40, 12, -1], loadedGate: 2 }
  assert.doesNotMatch(dropAction({ spool, fromGate: 2 }, { rack: true }, held).commands[0], /AVAILABLE/)
})

test('a spool from the rack is assigned to a gate, and the hint says what it replaces', () => {
  const free = dropAction({ spool, fromGate: null }, { gate: 3 }, context)
  assert.deepEqual([free.kind, free.hint, free.commands.length], ['assign', 'Gate 3 ← #12 PETG', 1])
  const taken = dropAction({ spool, fromGate: null }, { gate: 1 }, context)
  assert.equal(taken.hint, 'Gate 1 ← #12 PETG · replaces #40')
})

test("a spool in one of this printer's gates is moved to another, or cleared by dropping it on the rack", () => {
  const held = { ...context, gateSpoolIds: [-1, 40, 12, -1] },
    here = { ...spool, place: { here: true, unit: 'ERCF-0', gate: 2 } }
  assert.equal(dropAction({ spool: here, fromGate: 2 }, { gate: 0 }, held).kind, 'move')
  assert.equal(dropAction({ spool: here, fromGate: null }, { gate: 0 }, held).kind, 'move') // Dragged from its dim place on the rack
  const cleared = dropAction({ spool: here, fromGate: 2 }, { rack: true }, held)
  assert.deepEqual(
    [cleared.kind, cleared.hint, cleared.commands[0].slice(0, 34)],
    ['clear', 'Clear #12 from Gate 2', 'MMU_GATE_MAP GATE=2 SPOOLID=-1 NAM'],
  )
})

test('nothing is sent when the spool id would not change, or the drop cannot be acted on', () => {
  const held = { ...context, gateSpoolIds: [-1, 40, 12, -1] }
  assert.equal(dropAction({ spool, fromGate: 2 }, { gate: 2 }, held), null) // The gate it is already in
  assert.equal(dropAction({ spool, fromGate: null }, { gate: 2 }, held), null)
  assert.equal(dropAction({ spool, fromGate: null }, { rack: true }, context), null) // A rack spool back on the rack
  assert.equal(dropAction({ spool, fromGate: null }, null, context), null)
  assert.equal(
    dropAction(
      { spool: { ...spool, place: { here: true, unit: 'ERCF-0', gate: 2 } }, fromGate: null },
      { rack: true },
      held,
    ),
    null,
  ) // Its dim place, let go on the rack
  assert.equal(
    dropAction(
      { spool: { ...spool, place: { here: false, printer: 'voron-24', gate: 1 } }, fromGate: null },
      { gate: 0 },
      context,
    ),
    null,
  )
  assert.equal(dropAction({ spool, fromGate: null }, { gate: 0 }, { ...context, connected: false }), null)
  assert.equal(dropAction({ spool, fromGate: null }, { gate: 0 }, { ...context, enabled: false }), null)
  // With spoolman_support off the printer takes nothing from Spoolman: nothing can be dragged to or from the rack
  assert.equal(dropAction({ spool, fromGate: null }, { gate: 0 }, { ...context, mode: 'off' }), null)
  assert.equal(dropAction({ spool, fromGate: 2 }, { rack: true }, { ...held, mode: 'off' }), null)
  assert.equal(dropAction({ spool, fromGate: null }, { gate: 0 }, { ...context, mode: undefined }), null)
})

test('a spool that cannot be dragged says why', () => {
  const live = { mode: 'push', connected: true }
  assert.equal(dragRefusal({ ...live, gate: 3, spoolId: -1 }), 'Gate 3 has no spool id to move')
  assert.equal(dragRefusal({ ...live, place: { here: false, printer: 'voron-24', gate: 1 } }), 'In use by voron-24')
  assert.equal(
    dragRefusal({ mode: 'off', connected: true, gate: 3, spoolId: 12 }),
    'Spoolman mode is off: spools cannot be assigned',
  )
  // Nothing is said of one that can be dragged, or where nothing could be sent anyway
  assert.equal(dragRefusal({ ...live, gate: 3, spoolId: 12 }), '')
  assert.equal(dragRefusal({ ...live, place: null }), '')
  assert.equal(dragRefusal({ mode: 'push', connected: false, gate: 3, spoolId: -1 }), '')
})

test('the rack says which Spoolman mode this printer is in', () => {
  assert.equal(spoolmanModeLine('off'), 'Spoolman mode: off · cannot assign spools from spoolman')
  assert.equal(
    spoolmanModeLine('readonly'),
    'Spoolman mode: read only · filament details are read from Spoolman; gate assignments are not written to it (just stored locally)',
  )
  assert.equal(
    spoolmanModeLine('push'),
    'Spoolman mode: push · filament details are read from Spoolman; the spool gate location is written to Spoolman',
  )
  // The mode itself is apart from what is said of it: it is the link to the parameter
  assert.deepEqual(spoolmanModeParts('pull'), {
    label: 'Spoolman mode: pull',
    note: 'filament details are read from Spoolman; Spoolman decides what is in each gate',
  })
  assert.equal(spoolmanModeParts('other'), null)
  assert.match(spoolmanModeLine('pull'), /^Spoolman mode: pull · /)
  assert.equal(spoolmanModeLine(undefined), '')
  assert.equal(spoolmanModeLine('other'), '')
})
