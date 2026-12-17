/*
 * Happy Hare Console
 * Tests: scale-marks
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for scale-marks.ts. Part of the temporary debug controls: remove with them
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { scaleBoundaries } from './scale-marks.ts'

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`)

test('a boundary is marked where the scale changes, between samples', () => {
  // 2 a mm up to 40.3mm, then 0.5 a mm
  const [boundary, ...rest] = scaleBoundaries((p) => (p < 40.3 ? 2 * p : 80.6 + 0.5 * (p - 40.3)), 0, 100)
  assert.equal(rest.length, 0)
  close(boundary.position, 40.3)
  close(boundary.distance, 80.6)
  close(boundary.before, 2)
  close(boundary.after, 0.5)
})

test('a stretch with no fixed scale is marked at both ends', () => {
  const curved = (p) => (p < 20 ? p : p < 60 ? 20 + (p - 20) + (p - 20) ** 2 / 40 : 100 + 3 * (p - 60))
  const [start, end, ...rest] = scaleBoundaries(curved, 0, 100)
  assert.equal(rest.length, 0)
  assert.deepEqual([start.position, start.after, end.position, end.before], [20, null, 60, null])
  close(start.before, 1)
  close(end.after, 3)
})
