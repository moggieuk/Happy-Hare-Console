/*
 * Happy Hare Console
 * Tests: sensor-menu
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for sensor-menu.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { sensorMenu } from './sensor-menu.ts'

const shown = (sensor, connected = true) =>
  sensorMenu(sensor, connected).map((item) => [item.label, item.sensor, item.disabled])

test("a simulator's sensor is triggered or released, set to follow the filament, and disabled or enabled", () => {
  assert.deepEqual(shown({ state: false }), [
    ['Trigger', { triggered: true }, false],
    ['Follow filament', { follow: true }, false],
    ['Disable', { enabled: false }, false],
  ])
  assert.deepEqual(shown({ state: true }), [
    ['Release', { triggered: false }, false],
    ['Follow filament', { follow: true }, false],
    ['Disable', { enabled: false }, false],
  ])
  assert.deepEqual(shown({ state: null }), [
    ['Trigger', { triggered: true }, true],
    ['Follow filament', { follow: true }, true],
    ['Enable', { enabled: true }, false],
  ])
  assert.ok(shown({ state: false }, false).every((item) => item[2]))
})
