/*
 * Happy Hare Console
 * Tests: trace-rows
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for trace-rows.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captureRows, captureAdded, traceRowModel, tickMarks } from './trace-rows.js'
test('a status update is captured as one row per Happy Hare object, with each changed field', () => {
  assert.deepEqual(
    captureRows({
      mmu: { filament_pos: 3, action: 'Loading' },
      'mmu_encoder unit0': { encoder_pos: 12.5 },
      extruder: { target: 210 },
      'gcode_macro _MMU_CUT_TIP': { blade_pos: 37 },
    }),
    [
      [
        'mmu',
        [
          ['filament_pos', '3'],
          ['action', '"Loading"'],
        ],
      ],
      ['mmu_encoder unit0', [['encoder_pos', '12.5']]],
    ],
  )
})

test('a fast Bowden move played at speed says so in its trace row tooltip', () => {
  const event = { seq: 1, time: 0, kind: 'movement', fast_bowden: true, origin: 'MMU_LOAD', state: {} }
  const tooltip = (compressed) => traceRowModel(event, { showDetails: false, records: new Map(), compressed }).tooltip
  assert.equal(tooltip(true), 'MMU_LOAD · Compressed Bowden playback')
  assert.equal(tooltip(false), 'MMU_LOAD')
})
test('the capture lists at most 500 rows, dropping whole updates from the start, and always keeps the newest', () => {
  let groups = []
  for (let i = 0; i < 260; i++)
    groups = captureAdded(groups, { mmu: { gate: i }, mmu_machine: { x: i }, toolhead: { position: [i] } }, i, false, i)
  assert.equal(groups.length, 250)
  assert.equal(groups[0].seq, 10)
  assert.deepEqual(
    groups.at(-1).rows.map((row) => row.heading),
    ["printer['mmu']", "printer['mmu_machine']"],
  )
  assert.equal(captureAdded(groups, { toolhead: {} }, 1), groups) // Nothing of Happy Hare's in it
})
test('timeline labels alternate below and above the slider', () => {
  assert.deepEqual(
    tickMarks(
      [
        { index: 0, label: 'T0' },
        { index: 5, label: '' },
        { index: 10, label: 'T1' },
      ],
      10,
    ),
    [
      { left: '0%', label: 'T0', above: false },
      { left: '50%', label: '', above: false },
      { left: '100%', label: 'T1', above: true },
    ],
  )
})
