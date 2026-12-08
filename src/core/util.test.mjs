/*
 * Happy Hare Console
 * Tests: util
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for util.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { brightness, spanArrow, recordingFile } from './util.js'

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
})

test('the spool spacing setting of 10 to 60 scales to 45 to 75 pixels', async () => {
  const { spoolSpacingPixels } = await import('./util.js')
  assert.equal(spoolSpacingPixels(10), 45)
  assert.equal(spoolSpacingPixels(25), 54)
  assert.equal(spoolSpacingPixels(60), 75)
  assert.equal(spoolSpacingPixels(99), 75)
})
test('of the files dropped on the Connection panel the recording is loaded, whatever else came with it', () => {
  const named = (name) => ({ name })
  assert.equal(
    recordingFile([named('notes.txt'), named('happy-hare-status (2).jsonl')]).name,
    'happy-hare-status (2).jsonl',
  )
  assert.equal(recordingFile([named('capture.LOG')]).name, 'capture.LOG')
  assert.equal(recordingFile([]), undefined)
})
