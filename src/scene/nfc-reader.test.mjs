/*
 * Happy Hare Console
 * Tests: nfc-reader
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for nfc-reader.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readerStatus, pendingSpool, readerDrawing, readerWidth, readerTooltip } from './nfc-reader.ts'
import { unitInfo, savedUnits, recordedUnitInfo } from '../core/unit-info.ts'
import { visibleSteps } from '../core/steps.ts'
import { pendingDriver } from '../core/scene-state.ts'

const held = (fields = {}) => ({
  pending: { uid: '04A1B2C3', unit: 0, deep_read: true },
  spool_id: -1,
  deadline: 120,
  timeout: 20,
  readers: null,
  ...fields,
})

test('a held tag counts down to its deadline, and warns over the last five seconds', () => {
  const status = readerStatus(held(), 0, 'unit0', 108)
  assert.deepEqual(status, {
    uid: '04A1B2C3',
    deepRead: true,
    spoolId: null,
    remaining: 12,
    fraction: 0.6,
    expiring: false,
    onReader: null,
    td1: null,
    driver: 'nfc',
  })
  assert.equal(readerStatus(held(), 0, 'unit0', 115).expiring, true)
  assert.equal(readerStatus(held(), 0, 'unit0', 130).remaining, 0)
  // A short wait warns for half of it, as Happy Hare's LEDs do
  assert.equal(readerStatus(held({ timeout: 6, deadline: 106 }), 0, 'unit0', 102).expiring, false)
  assert.equal(readerStatus(held({ timeout: 6, deadline: 106 }), 0, 'unit0', 103).expiring, true)
})

test('only the unit that read the tag shows it, with the spool it resolved to', () => {
  assert.equal(readerStatus(held(), 1, 'unit1', 108), null)
  assert.equal(readerStatus(held({ pending: null }), 0, 'unit0', 108), null)
  assert.equal(readerStatus(held({ spool_id: 7 }), 0, 'unit0', 108).spoolId, 7)
  assert.equal(
    readerStatus(held({ pending: { uid: 'AB', unit: 0, deep_read: false } }), 0, 'unit0', 108).deepRead,
    false,
  )
})

test('a Happy Hare that publishes no pending tag shows what is on the reader, with no countdown', () => {
  const nfc = {
    pending: undefined,
    readers: [
      { unit: 0, shared: { present: true, uid: 'CAFE' } },
      { unit: 1, shared: { present: false, uid: null } },
    ],
  }
  assert.deepEqual(readerStatus(nfc, 0, 'unit0', 50), {
    uid: 'CAFE',
    deepRead: null,
    spoolId: null,
    remaining: null,
    fraction: null,
    expiring: false,
    onReader: true,
    td1: null,
    driver: 'nfc',
  })
  assert.equal(readerStatus(nfc, 1, 'unit1', 50), null)
  assert.equal(readerStatus(undefined, 0, 'unit0', 50), null)
})

test('the reader is drawn idle, and with the time left and deep read once it holds a tag, or its uid where there is neither', () => {
  const label = (drawn, part) => drawn.labels.find((label) => label.part === part)?.text
  const idle = readerDrawing({ name: 'unit0_nfc', unit: 0, status: null, right: 120, y: 515 })
  assert.equal(idle.captured, false)
  assert.deepEqual(
    idle.labels.map((label) => label.text),
    ['NFC'],
  )
  assert.deepEqual([idle.pulse, idle.arc], [null, null])
  const status = readerStatus(held(), 0, 'unit0', 108)
  const shown = readerDrawing({ name: 'unit0_nfc', unit: 0, status, right: 120, y: 515, phase: 0.25 })
  assert.equal(label(shown, 'nfc-reader-uid'), undefined) // the uid is in the tooltip
  assert.match(readerTooltip('unit0_nfc', status), /Tag: 04A1B2C3/)
  assert.equal(label(shown, 'nfc-reader-time'), '0:12')
  assert.equal(label(shown, 'nfc-reader-detail'), 'deep read')
  assert.ok(shown.pulse)
  // The target stays where it is when a tag arrives, with the text to its left
  assert.equal(shown.target, idle.target)
  assert.ok(idle.labels[0].x < idle.target)
  assert.ok(shown.arc)
  const resolved = readerDrawing({ name: 'r', unit: 0, status: { ...status, spoolId: 7 }, right: 120, y: 515 })
  assert.equal(label(resolved, 'nfc-reader-detail'), 'Spool 7')
  assert.match(readerTooltip('unit0_nfc', status), /Discarded in 0:12/)
  const older = readerStatus({ readers: [{ unit: 0, shared: { present: true, uid: 'CAFE' } }] }, 0, 'unit0', 50)
  assert.equal(
    label(readerDrawing({ name: 'r', unit: 0, status: older, right: 120, y: 515 }), 'nfc-reader-uid'),
    'CAFE',
  )
})

test('a unit says which shared reader it has, live and in a recording', () => {
  const machine = {
    num_units: 2,
    unit_0: { name: 'unit0', first_gate: 0, num_gates: 4, nfc_reader: 'unit0_nfc' },
    unit_1: { name: 'unit1', first_gate: 4, num_gates: 4, nfc_reader: '' },
  }
  assert.deepEqual(
    unitInfo({ mmu_machine: machine }, 0).map((info) => [info.index, info.nfcReader]),
    [
      [0, 'unit0_nfc'],
      [1, null],
    ],
  )
  assert.equal(savedUnits(machine).unit_0.nfc_reader, 'unit0_nfc')
  const recorded = {
    state: {
      printer: {
        mmu_machine: {
          units: { unit0: { gates: [0, 1], nfc_reader: 'unit0_nfc' }, unit1: { gates: [2, 3], nfc_reader: null } },
        },
      },
    },
  }
  assert.deepEqual(
    recordedUnitInfo(recorded, 0).map((info) => info.nfcReader),
    ['unit0_nfc', null],
  )
  // Units saved by a Console that knew of no reader still take it from the recording
  const saved = { ...recorded, console_units: { num_units: 1, unit_0: { name: 'unit0', first_gate: 0, num_gates: 2 } } }
  assert.equal(recordedUnitInfo(saved, 0)[0].nfcReader, 'unit0_nfc')
})

test('an update folded into a step brings its time, for a countdown drawn from its state', () => {
  const step = { seq: 1, time: 10, kind: 'movement', state: { gate: 0 } },
    update = { seq: 2, time: 25, kind: 'state', internal: true, state: { gate: 0 } }
  const [shown] = visibleSteps([step, update])
  assert.equal(shown.settled_state, update.state)
  assert.equal(shown.settled_time, 25)
})

test('the tooltip gives all that is known of the held tag: the read, the reader, the spool and a waiting TD', () => {
  const readers = [{ unit: 'unit0', shared: { present: true, uid: '04A1B2C3' } }]
  const status = readerStatus(held({ spool_id: 7, td1: { td: 1.5, color: 'DD0000' }, readers }), 0, 'unit0', 108)
  const spool = {
    id: 7,
    material: 'PLA',
    name: 'Galaxy Black',
    vendor: 'Acme',
    color: '101010',
    alpha: 'ff',
    temperature: 215,
    initial: 1000,
    remaining: 400,
    percent: 40,
  }
  const lines = readerTooltip('unit0_nfc', status, spool).split('\n')
  for (const line of [
    'Tag: 04A1B2C3',
    'Read: tag memory (deep read)',
    'Tag is on the reader',
    'Spool ID: 7',
    'Material: PLA',
    'Filament: Galaxy Black',
    'Vendor: Acme',
    'Temperature: 215 °C',
    'Weight: 400 of 1000 g (40%)',
    'TD-1: TD 1.5, color #dd0000',
    'Discarded in 0:12 unless a gate is loaded',
  ])
    assert.ok(lines.includes(line), line)
  // A spool the library has not read is named by its id; a tag taken off the reader says so
  const lifted = readerStatus(
    held({ spool_id: 7, readers: [{ unit: 'unit0', shared: { present: false, uid: null } }] }),
    0,
    'unit0',
    108,
  )
  assert.match(readerTooltip('unit0_nfc', lifted), /Tag has been taken away\nSpool ID: 7\n/)
  assert.match(readerTooltip('unit0_nfc', readerStatus(held(), 0, 'unit0', 108)), /Spool: not resolved/)
})

test('a spool ID waiting with no tag is named beside its countdown ring alone, and a tag takes its place', () => {
  const nfc = { pending: null, spool_id: 7, deadline: 120, timeout: 20, readers: [] }
  const status = pendingSpool(nfc, 108)
  assert.equal(status.spoolId, 7)
  assert.equal(status.remaining, 12)
  const shown = readerDrawing({ name: 'unit0_nfc', unit: 1, status, right: 120, y: 515, phase: 0.4 })
  // The time is level with the ring; the name is under both, ending at the ring's right edge
  assert.deepEqual(
    shown.labels.map(({ part, x, y, text }) => [part, x, y, text]),
    [
      ['nfc-reader-time', shown.labels[0].x, 515, '0:12'],
      ['nfc-reader-detail', 123, 532, 'next spool 7'],
    ],
  )
  assert.ok(shown.arc)
  assert.equal(shown.pulse, null)
  // The ring goes around the unit's reader, and stands alone where it has none
  assert.equal(shown.part, 'next-spool')
  assert.equal(shown.target, 114)
  assert.equal(readerDrawing({ name: null, unit: 1, status, right: 120, y: 515 }).target, null)
  assert.match(readerTooltip(null, status), /^Spool waiting for the next gate loaded\nSpool ID: 7/)
  assert.equal(pendingSpool({ ...nfc, spool_id: -1 }, 108), null)
  assert.equal(pendingSpool({ ...nfc, pending: { unit: 0, uid: 'CAFE' } }, 108), null)
})

test('a TD-1 reading waiting shows its lens in the countdown ring, beside the tag where the tag set the timer going', () => {
  const reading = { td: 2.4, color: '3366FF', scan_time: '2026-09-19T14:02:11+00:00' }
  const alone = pendingSpool(
    { pending: null, spool_id: -1, deadline: 120, timeout: 20, readers: null, td1: reading, driver: 'td1' },
    108,
  )
  assert.deepEqual([alone.td1, alone.driver, alone.remaining], [{ td: 2.4, color: '3366ff' }, 'td1', 12])
  const shown = readerDrawing({ name: null, scanner: 'BENCH', unit: 0, status: alone, right: 120, y: 515 })
  assert.equal(shown.part, 'td1-pending')
  assert.ok(shown.arc)
  assert.deepEqual(shown.lens, { x: 114, color: '3366ff', scale: 0.78 })
  assert.deepEqual(
    shown.labels.map(({ part, text }) => [part, text]),
    [
      ['nfc-reader-time', '0:12'],
      ['nfc-reader-detail', 'TD 2.4'],
    ],
  )
  assert.equal(shown.target, null)
  assert.match(
    readerTooltip(null, alone, null, 'BENCH'),
    /^TD-1 reading waiting for the next gate loaded\nTD-1: TD 2\.4, color #3366ff\nDiscarded in 0:12/,
  )
  // With a tag: whichever was staged last is in the ring, the other to its left
  const both = (driver) =>
    readerDrawing({
      name: 'reader0',
      unit: 0,
      status: readerStatus(held({ td1: reading, driver }), 0, 'unit0', 108),
      right: 120,
      y: 515,
    })
  const nfc = both('nfc'),
    td1 = both('td1')
  assert.deepEqual([nfc.target, nfc.lens.x, nfc.labels.at(-1).text], [114, 96, 'deep read · TD 2.4'])
  assert.deepEqual([td1.target, td1.lens.x], [96, 114])
  assert.ok(
    readerWidth(readerStatus(held({ td1: reading }), 0, 'unit0', 108), 'reader0') >
      readerWidth(readerStatus(held(), 0, 'unit0', 108), 'reader0'),
  )
  // The timer is driven by the one that changed last
  let timer = pendingDriver(null, { pending_td1: reading })
  assert.equal(timer.driver, 'td1')
  timer = pendingDriver(timer, { pending_td1: reading, pending_nfc_tag: { uid: 'CAFE', unit: 0 } })
  assert.equal(timer.driver, 'nfc')
  timer = pendingDriver(timer, { pending_td1: { ...reading, td: 3 }, pending_nfc_tag: { uid: 'CAFE', unit: 0 } })
  assert.equal(timer.driver, 'td1')
  assert.equal(pendingDriver(timer, { pending_nfc_tag: { uid: 'CAFE', unit: 0 } }).driver, 'nfc')
  // A unit with an off-path scanner and no reader shows its empty lens when idle
  const idle = readerDrawing({ name: null, scanner: 'BENCH', unit: 0, status: null, right: 120, y: 515 })
  assert.deepEqual([idle.part, idle.lens.color, idle.labels[0].text], ['td1-reader', null, 'TD-1'])
  assert.equal(readerTooltip(null, null, null, 'BENCH'), 'Off-path TD-1 scanner BENCH\nNo reading waiting')
})
