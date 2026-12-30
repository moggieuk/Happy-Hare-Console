/*
 * Happy Hare Console
 * Tests: util
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for util.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { brightness, spanArrow, looksLikeRecords, oneFile } from './util.ts'

test('brightness is the relative luminance of a hex colour, from 0 for black to 1 for white', () => {
  assert.equal(brightness('000000'), 0)
  assert.equal(brightness('#FFFFFF'), 1)
  assert.ok(brightness('ffff00') > 0.9)
  assert.ok(brightness('0000ff') < 0.1)
  assert.ok(Math.abs(brightness('808080') - 0.2159) < 0.001)
  assert.equal(brightness('not a colour'), 0)
})

test('an arrow between two lines points up at the upper one and down at the lower one, whichever is given first', () => {
  const expected = 'M10 102 V198 M7 106 L10 102 L13 106 M7 194 L10 198 L13 194'
  assert.equal(spanArrow(10, 100, 200), expected)
  assert.equal(spanArrow(10, 200, 100), expected)
  // Shorter, the heads are at the lines; too short to hold them, outside pointing in
  assert.equal(spanArrow(10, 100, 110), 'M10 100 V110 M7 104 L10 100 L13 104 M7 106 L10 110 L13 106')
  assert.equal(spanArrow(10, 100, 106), 'M10 100 V106 M7 96 L10 100 L13 96 M7 110 L10 106 L13 110')
})

test('the spool spacing setting of 10 to 60 scales to 45 to 75 pixels', async () => {
  const { spoolSpacingPixels } = await import('./util.ts')
  assert.equal(spoolSpacingPixels(10), 45)
  assert.equal(spoolSpacingPixels(25), 54)
  assert.equal(spoolSpacingPixels(60), 75)
  assert.equal(spoolSpacingPixels(99), 75)
})
test('one file dropped is taken, and several at once are refused', () => {
  const named = (name) => ({ name })
  assert.equal(oneFile([named('capture.LOG')]).name, 'capture.LOG')
  assert.equal(oneFile([]), undefined)
  assert.throws(() => oneFile([named('notes.txt'), named('happy-hare-status (2).jsonl')]), /2 files.*one at a time/)
})
test('a file that does not start as JSON is not one the page reads', () => {
  assert.ok(looksLikeRecords('{"event":"session"}\n{"event":"toolchange"}'))
  assert.ok(looksLikeRecords('\n  [{"event":"session"}]'))
  assert.ok(!looksLikeRecords('\u0089PNG\r\n'))
  assert.ok(!looksLikeRecords('G1 X10 Y10'))
  assert.ok(!looksLikeRecords(''))
})
