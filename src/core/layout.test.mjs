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
import { DEFAULT_LAYOUT, normalizeLayout, moveTile, toggleHalf, setHeight, mainRows } from './layout.ts'

test('a saved layout keeps its order and halves, losing panels not known and gaining those it lacks', () => {
  assert.deepEqual(normalizeLayout(null), DEFAULT_LAYOUT)
  assert.deepEqual(mainRows(DEFAULT_LAYOUT), [
    ['scene'],
    ['library'],
    ['toolhead-movement', 'trace'],
    ['flow-graph'],
    ['console'],
  ])
  const saved = normalizeLayout({
    side: ['tool-mapping', 'gone', 'connection'],
    main: [{ id: 'console', half: true }, { id: 'scene', half: true }, { id: 'gone' }],
  })
  assert.deepEqual(saved.side, ['tool-mapping', 'connection', 'playback', 'flowguard', 'sensors', 'parameters'])
  assert.deepEqual(saved.main, [
    { id: 'console', half: true },
    { id: 'scene' },
    { id: 'library' },
    { id: 'toolhead-movement' },
    { id: 'trace' },
    { id: 'flow-graph' },
  ])
})

test('a panel moves within its own column, and two half panels in a row share one', () => {
  const full = normalizeLayout({})
  assert.deepEqual(moveTile(full, 'tool-mapping', 0).side.slice(0, 3), ['tool-mapping', 'connection', 'playback'])
  assert.deepEqual(
    moveTile(full, 'scene', 5).main.map((tile) => tile.id),
    ['library', 'toolhead-movement', 'trace', 'flow-graph', 'console', 'scene'],
  )
  assert.equal(toggleHalf(full, 'scene'), full)
  const halves = toggleHalf(toggleHalf(full, 'trace'), 'flow-graph')
  assert.deepEqual(mainRows(halves), [
    ['scene'],
    ['library'],
    ['toolhead-movement'],
    ['trace', 'flow-graph'],
    ['console'],
  ])
  // A half panel with no half panel after it has its row to itself, and one not on the page takes no room
  assert.deepEqual(mainRows(toggleHalf(full, 'toolhead-movement')), [
    ['scene'],
    ['library'],
    ['toolhead-movement'],
    ['trace'],
    ['flow-graph'],
    ['console'],
  ])
  assert.deepEqual(
    mainRows(toggleHalf(halves, 'toolhead-movement'), (id) => id !== 'library'),
    [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']],
  )
  assert.deepEqual(
    toggleHalf(halves, 'trace').main.find((tile) => tile.id === 'trace'),
    { id: 'trace' },
  )
  // A panel off the page does not hand its place in a row to the next
  const four = ['library', 'flow-graph'].reduce(toggleHalf, DEFAULT_LAYOUT)
  assert.deepEqual(
    mainRows(four, (id) => id !== 'library'),
    [['scene'], ['toolhead-movement'], ['trace', 'flow-graph'], ['console']],
  )
})

test('a panel keeps the height it was given, within limits, and loses it with the usual layout', () => {
  const tile = (layout, id) => layout.main.find((tile) => tile.id === id)
  const saved = normalizeLayout({
    main: [
      { id: 'scene', height: 500 },
      { id: 'trace', half: true, height: 420.4 },
      { id: 'console', height: 9999 },
      { id: 'toolhead-movement', height: 'tall' },
    ],
  })
  assert.deepEqual(saved.main, [
    { id: 'scene' },
    { id: 'trace', half: true, height: 420 },
    { id: 'console', height: 1600 },
    { id: 'toolhead-movement' },
    { id: 'library' },
    { id: 'flow-graph' },
  ])
  const both = setHeight(DEFAULT_LAYOUT, ['toolhead-movement', 'trace', 'library'], 120)
  assert.deepEqual(tile(both, 'toolhead-movement'), { id: 'toolhead-movement', half: true, height: 200 })
  assert.deepEqual(tile(both, 'trace'), { id: 'trace', half: true, height: 200 })
  assert.deepEqual(tile(both, 'library'), { id: 'library' })
  assert.deepEqual(tile(toggleHalf(both, 'trace'), 'trace'), { id: 'trace', height: 200 })
  assert.deepEqual(setHeight(both, ['toolhead-movement', 'trace'], null), DEFAULT_LAYOUT)
})
