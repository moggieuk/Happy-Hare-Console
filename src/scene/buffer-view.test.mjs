/*
 * Happy Hare Console
 * Tests: buffer-view
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for buffer-view.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bufferDrawing } from './buffer-view.ts'

const RINGS = { homingRing: () => null, pulseRing: () => null }

test('the buffer carries its range and maximum range as dimensions, named to the left of their arrows', () => {
  const drawn = bufferDrawing({ buffers: {}, gate: 0 }, { maximum: 20, range: 8, travel: 10 }, [], () => '#fff', RINGS)
  assert.deepEqual(
    drawn.dimensions.map((dimension) => dimension.label),
    ['Max range · 20mm', 'Range · 8mm'],
  )
  for (const dimension of drawn.dimensions) {
    assert.ok(dimension.x < Number(dimension.d.match(/^M([\d.]+)/)[1]))
    assert.equal(dimension.x, drawn.dimensions[0].x)
  }
  assert.equal(bufferDrawing({ buffers: {}, gate: 0 }, { maximum: 0 }, [], () => '#fff', RINGS).dimensions, null)
})
