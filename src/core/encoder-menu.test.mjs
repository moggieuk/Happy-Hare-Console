/*
 * Happy Hare Console
 * Tests: encoder-menu
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for encoder-menu.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { encoderMenu } from './encoder-menu.ts'

const objects = { mmu: { enabled: true }, print_stats: { state: 'standby' } }
const shown = (target, connected = true) =>
  encoderMenu(objects, target, connected).map((item) => [item.label, item.command, item.disabled])

test("an encoder's position is reset on its unit, and with an encoder per gate on the wheel's gate", () => {
  assert.deepEqual(shown({ encoder: 1 }), [['Reset position', 'MMU_ENCODER UNIT=1 POS=0', false]])
  assert.deepEqual(shown({ encoder: 0, gate: 3 }), [['Reset position', 'MMU_ENCODER UNIT=0 GATE=3 POS=0', false]])
  assert.ok(shown({ encoder: 0 }, false)[0][2])
})
