/*
 * Happy Hare Console
 * Tests: layout
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for layout.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LAYOUT, normalizeLayout, moveTile, toggleHalf, mainRows } from './layout.ts'

test('a saved layout keeps its order and halves, losing panels not known and gaining those it lacks', () => {
  assert.deepEqual(normalizeLayout(null), DEFAULT_LAYOUT)
  assert.deepEqual(mainRows(DEFAULT_LAYOUT), [['scene'], ['library'], ['toolhead-movement', 'trace'], ['console']])
  const saved = normalizeLayout({
    side: ['tool-mapping', 'gone', 'connection'],
    main: [{ id: 'console', half: true }, { id: 'scene', half: true }, { id: 'gone' }],
  })
  assert.deepEqual(saved.side, ['tool-mapping', 'connection', 'playback', 'sensors', 'parameters'])
  assert.deepEqual(saved.main, [
    { id: 'console', half: true },
    { id: 'scene' },
    { id: 'library' },
    { id: 'toolhead-movement' },
    { id: 'trace' },
  ])
})

test('a panel moves within its own column, and two half panels in a row share one', () => {
  const full = normalizeLayout({})
  assert.deepEqual(moveTile(full, 'tool-mapping', 0).side.slice(0, 3), ['tool-mapping', 'connection', 'playback'])
  assert.deepEqual(
    moveTile(full, 'scene', 4).main.map((tile) => tile.id),
    ['library', 'toolhead-movement', 'trace', 'console', 'scene'],
  )
  assert.equal(toggleHalf(full, 'scene'), full)
  const halves = toggleHalf(toggleHalf(full, 'trace'), 'console')
  assert.deepEqual(mainRows(halves), [['scene'], ['library'], ['toolhead-movement'], ['trace', 'console']])
  // A half panel with no half panel after it has its row to itself, and one not on the page takes no room
  assert.deepEqual(mainRows(toggleHalf(full, 'toolhead-movement')), [
    ['scene'],
    ['library'],
    ['toolhead-movement'],
    ['trace'],
    ['console'],
  ])
  assert.deepEqual(
    mainRows(toggleHalf(halves, 'toolhead-movement'), (id) => id !== 'library'),
    [['scene'], ['toolhead-movement', 'trace'], ['console']],
  )
  assert.deepEqual(
    toggleHalf(halves, 'trace').main.find((tile) => tile.id === 'trace'),
    { id: 'trace' },
  )
  // A panel off the page does not hand its place in a row to the next
  const four = ['library', 'console'].reduce(toggleHalf, DEFAULT_LAYOUT)
  assert.deepEqual(
    mainRows(four, (id) => id !== 'library'),
    [['scene'], ['toolhead-movement'], ['trace', 'console']],
  )
})
