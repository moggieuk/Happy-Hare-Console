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
import {
  DEFAULT_LAYOUT,
  normalizeLayout,
  moveTile,
  cycleWidth,
  setHeight,
  mainRows,
  mainSpans,
  mainShares,
  keepsSize,
} from './layout.ts'

test('a saved layout keeps its order and halves, losing panels not known and gaining those it lacks', () => {
  assert.deepEqual(normalizeLayout(null), DEFAULT_LAYOUT)
  assert.deepEqual(mainRows(DEFAULT_LAYOUT), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
  // The library is a drawer in the playback window, with no place in a layout: one saved for it is dropped
  const saved = normalizeLayout({
    side: ['tool-mapping', 'gone', 'connection'],
    main: [{ id: 'console', half: true }, { id: 'scene', half: true }, { id: 'library', half: true }, { id: 'gone' }],
  })
  assert.deepEqual(saved.side, ['tool-mapping', 'connection', 'playback', 'flowguard', 'sensors', 'parameters'])
  assert.deepEqual(saved.main, [
    { id: 'console', half: true },
    { id: 'scene' },
    { id: 'toolhead-movement' },
    { id: 'trace' },
    { id: 'flow-graph' },
  ])
})

test('a panel moves within its own column, and two half panels in a row share one', () => {
  const full = normalizeLayout({})
  assert.deepEqual(moveTile(full, 'tool-mapping', 0).side.slice(0, 3), ['tool-mapping', 'connection', 'playback'])
  assert.deepEqual(
    moveTile(full, 'scene', 4).main.map((tile) => tile.id),
    ['toolhead-movement', 'trace', 'flow-graph', 'console', 'scene'],
  )
  assert.equal(cycleWidth(full, 'scene'), full)
  // Clicked once a panel is two thirds wide, twice half, three times a third, and a fourth time full again
  const clicks = (layout, id, times) => Array.from({ length: times }).reduce((next) => cycleWidth(next, id), layout)
  const halves = clicks(clicks(full, 'trace', 2), 'flow-graph', 2)
  assert.deepEqual(mainRows(halves), [['scene'], ['toolhead-movement'], ['trace', 'flow-graph'], ['console']])
  // A half panel with no room for the panel after it has its row to itself
  assert.deepEqual(mainRows(clicks(full, 'toolhead-movement', 2)), [
    ['scene'],
    ['toolhead-movement'],
    ['trace'],
    ['flow-graph'],
    ['console'],
  ])
  assert.deepEqual(
    cycleWidth(full, 'trace').main.find((tile) => tile.id === 'trace'),
    { id: 'trace', twoThirds: true },
  )
  const third = cycleWidth(halves, 'trace')
  assert.deepEqual(
    third.main.find((tile) => tile.id === 'trace'),
    { id: 'trace', third: true },
  )
  assert.deepEqual(
    cycleWidth(third, 'trace').main.find((tile) => tile.id === 'trace'),
    { id: 'trace' },
  )
  // A panel off the page does not hand its place in a row to the next
  const four = clicks(clicks(DEFAULT_LAYOUT, 'flow-graph', 2), 'console', 2)
  assert.deepEqual(mainRows(four), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph', 'console']])
  assert.deepEqual(
    mainRows(four, (id) => id !== 'toolhead-movement'),
    [['scene'], ['trace'], ['flow-graph', 'console']],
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
    { id: 'flow-graph' },
  ])
  const both = setHeight(DEFAULT_LAYOUT, ['toolhead-movement', 'trace', 'scene'], 120)
  assert.deepEqual(tile(both, 'toolhead-movement'), { id: 'toolhead-movement', half: true, height: 200 })
  assert.deepEqual(tile(both, 'trace'), { id: 'trace', half: true, height: 200 })
  assert.deepEqual(tile(both, 'scene'), { id: 'scene' })
  assert.deepEqual(tile(cycleWidth(both, 'trace'), 'trace'), { id: 'trace', third: true, height: 200 })
  assert.deepEqual(setHeight(both, ['toolhead-movement', 'trace'], null), DEFAULT_LAYOUT)
})

test('a panel joins the row before it where there is room, and the last in a row has what is left over', () => {
  const widths = (layout, ...ids) => ids.reduce((next, id) => cycleWidth(next, id), layout)
  const thirds = widths(
    normalizeLayout({}),
    ...['toolhead-movement', 'trace', 'flow-graph'].flatMap((id) => [id, id, id]),
  )
  assert.deepEqual(mainRows(thirds), [['scene'], ['toolhead-movement', 'trace', 'flow-graph'], ['console']])
  assert.deepEqual(
    mainRows(thirds, (id) => id !== 'toolhead-movement'),
    [['scene'], ['trace', 'flow-graph'], ['console']],
  )
  assert.deepEqual(Object.fromEntries(mainSpans(thirds, (id) => id !== 'toolhead-movement')), {
    scene: 6,
    trace: 2,
    'flow-graph': 4,
    console: 6,
  })
  // A half and a third fit one row, and the third after them has the next
  const mixed = widths(thirds, 'toolhead-movement', 'toolhead-movement', 'toolhead-movement')
  assert.deepEqual(mainRows(mixed), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
  assert.deepEqual(Object.fromEntries(mainSpans(mixed)), {
    scene: 6,
    'toolhead-movement': 3,
    trace: 3,
    'flow-graph': 6,
    console: 6,
  })
  // Two thirds and a third fill a row between them
  const wide = widths(thirds, 'toolhead-movement', 'toolhead-movement')
  assert.deepEqual(mainRows(wide), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
  assert.deepEqual(Object.fromEntries(mainSpans(wide)), {
    scene: 6,
    'toolhead-movement': 4,
    trace: 2,
    'flow-graph': 6,
    console: 6,
  })
  const saved = normalizeLayout({
    main: [
      { id: 'trace', third: true, half: true },
      { id: 'scene', third: true },
    ],
  })
  assert.deepEqual(saved.main.slice(0, 2), [{ id: 'trace', third: true }, { id: 'scene' }])
})

test('a side panel moves to the main area as a third, and back, and a main panel stays where it belongs', () => {
  const moved = moveTile(DEFAULT_LAYOUT, 'sensors', 2, 'main')
  assert.ok(!moved.side.includes('sensors'))
  assert.deepEqual(moved.main[2], { id: 'sensors', third: true })
  // Half, third and half do not fit one row: the trace has the next
  assert.deepEqual(mainRows(moved).slice(1), [['toolhead-movement', 'sensors'], ['trace'], ['flow-graph'], ['console']])
  // The sensors' panel uses the room it has, so there its width can be changed; back in the side column it has none
  const wider = cycleWidth(moved, 'sensors')
  assert.deepEqual(wider.main[2], { id: 'sensors' })
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(wider))), wider)
  assert.equal(cycleWidth(DEFAULT_LAYOUT, 'sensors'), DEFAULT_LAYOUT)
  assert.deepEqual(moveTile(moveTile(wider, 'sensors', 0, 'side'), 'sensors', 2, 'main'), moved)
  // A side panel whose contents are a fixed size stays a third
  const fixed = moveTile(DEFAULT_LAYOUT, 'flowguard', 2, 'main')
  assert.equal(cycleWidth(fixed, 'flowguard'), fixed)
  assert.deepEqual(normalizeLayout({ ...fixed, main: fixed.main.map((tile) => ({ id: tile.id })) }).main[2], {
    id: 'flowguard',
    third: true,
  })
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(moved))), moved)
  // Saved in both columns, it is in the main area; saved in neither, it is back in the side column
  assert.deepEqual(normalizeLayout({ ...moved, side: DEFAULT_LAYOUT.side }), moved)
  assert.deepEqual(normalizeLayout({ side: moved.side, main: DEFAULT_LAYOUT.main }).side.at(-1), 'sensors')
  assert.deepEqual(moveTile(moved, 'sensors', 0, 'side').side[0], 'sensors')
  assert.deepEqual(moveTile(moved, 'sensors', 0, 'side').main, DEFAULT_LAYOUT.main)
  assert.equal(moveTile(DEFAULT_LAYOUT, 'trace', 0, 'side'), DEFAULT_LAYOUT)
  // Most side panels keep their contents the size they are in the side column; the sensors' uses the room it has
  assert.deepEqual(['flowguard', 'sensors', 'trace'].map(keepsSize), [true, false, false])
})

test('a side panel in the main area is a fixed width, and the others in its row share what it leaves', () => {
  // Beside nothing fixed a panel's share is its columns of the six
  const plain = mainShares(DEFAULT_LAYOUT)
  assert.deepEqual(plain.get('toolhead-movement'), { fixed: false, share: 0.5, fixedInRow: 0 })
  assert.deepEqual(plain.get('scene'), { fixed: false, share: 1, fixedInRow: 0 })
  // The FlowGuard meters after the toolhead's half: the toolhead's panel has all that the meters leave
  const one = mainShares(moveTile(DEFAULT_LAYOUT, 'flowguard', 2, 'main'))
  assert.deepEqual(one.get('flowguard'), { fixed: true, share: 0, fixedInRow: 1 })
  assert.deepEqual(one.get('toolhead-movement'), { fixed: false, share: 1, fixedInRow: 1 })
  // Between two thirds, they have half each of what is left
  const thirds = cycleWidth(cycleWidth(DEFAULT_LAYOUT, 'toolhead-movement'), 'trace')
  const between = mainShares(moveTile(thirds, 'flowguard', 2, 'main'))
  assert.deepEqual(between.get('toolhead-movement'), { fixed: false, share: 0.5, fixedInRow: 1 })
  assert.deepEqual(between.get('trace'), { fixed: false, share: 0.5, fixedInRow: 1 })
  // The sensors' panel uses the room it has, so it is not fixed
  assert.equal(mainShares(moveTile(DEFAULT_LAYOUT, 'sensors', 2, 'main')).get('sensors').fixed, false)
})
