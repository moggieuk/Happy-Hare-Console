/*
 * Happy Hare Console
 * Tests: nfc-menu
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for nfc-menu.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { nfcMenu } from './nfc-menu.js'

const objects = (mmu = {}) => ({
  mmu: { enabled: true, pending_nfc_tag: null, nfc: [{ unit: 'unit0', shared: { enabled: true } }], ...mmu },
  mmu_machine: { num_units: 1, unit_0: { name: 'unit0' } },
  print_stats: { state: 'standby' },
})
const shown = (o, connected = true) => nfcMenu(o, 0, connected).map((item) => [item.label, item.command, item.disabled])

test('a shared reader reads its tag, looks up one it holds, discards one waiting, and is turned off', () => {
  assert.deepEqual(shown(objects()), [
    ['Read tag', 'MMU_NFC SHARED=1 UNIT=0 READ=1 DEEP=1', false],
    ['Look up tag in Spoolman', 'MMU_NFC SHARED=1 UNIT=0 REGISTER=1', true],
    ['Discard waiting tag', 'MMU_NFC CLEAR_PENDING=1', true],
    ['Disable reader', 'MMU_NFC SHARED=1 UNIT=0 ENABLE=0', false],
  ])
  assert.equal(
    shown(objects({ nfc: [{ unit: 'unit0', shared: { enabled: true, present: true, uid: '04A1' } }] }))[1][2],
    false,
  )
  assert.equal(shown(objects({ pending_nfc_tag: { uid: '04A1' } }))[2][2], false)
  assert.deepEqual(shown(objects({ nfc: [{ unit: 'unit0', shared: { enabled: false } }] })), [
    ['Enable reader', 'MMU_NFC SHARED=1 UNIT=0 ENABLE=1', false],
  ])
  assert.ok(nfcMenu(objects(), 0, false).every((item) => item.disabled))
})
