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
  setWidth,
  widthToFit,
  keepsSize,
  sideEmpty,
  fixedRowEnds,
  widthIn,
} from './layout.ts'

// Every side panel in the side column and the graph the full width, as a layout saved before the meters started in
// the main area
const PLAIN = [1, 2, 3].reduce(
  (layout) => cycleWidth(layout, 'flow-graph'),
  moveTile(DEFAULT_LAYOUT, 'flowguard', 3, 'side'),
)

test('a saved layout keeps its order and halves, losing panels not known and gaining those it lacks', () => {
  assert.deepEqual(normalizeLayout(null), DEFAULT_LAYOUT)
  assert.deepEqual(mainRows(PLAIN), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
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
  const four = clicks(clicks(PLAIN, 'flow-graph', 2), 'console', 2)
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
  const both = setHeight(PLAIN, ['toolhead-movement', 'trace', 'scene'], 120)
  assert.deepEqual(tile(both, 'toolhead-movement'), { id: 'toolhead-movement', half: true, height: 200 })
  assert.deepEqual(tile(both, 'trace'), { id: 'trace', half: true, height: 200 })
  assert.deepEqual(tile(both, 'scene'), { id: 'scene' })
  assert.deepEqual(tile(cycleWidth(both, 'trace'), 'trace'), { id: 'trace', third: true, height: 200 })
  assert.deepEqual(setHeight(both, ['toolhead-movement', 'trace'], null), PLAIN)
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
    scene: 12,
    trace: 4,
    'flow-graph': 8,
    console: 12,
  })
  // A half and a third fit one row, and the third after them has the next
  const mixed = widths(thirds, 'toolhead-movement', 'toolhead-movement', 'toolhead-movement')
  assert.deepEqual(mainRows(mixed), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
  assert.deepEqual(Object.fromEntries(mainSpans(mixed)), {
    scene: 12,
    'toolhead-movement': 6,
    trace: 6,
    'flow-graph': 12,
    console: 12,
  })
  // Two thirds and a third fill a row between them
  const wide = widths(thirds, 'toolhead-movement', 'toolhead-movement')
  assert.deepEqual(mainRows(wide), [['scene'], ['toolhead-movement', 'trace'], ['flow-graph'], ['console']])
  assert.deepEqual(Object.fromEntries(mainSpans(wide)), {
    scene: 12,
    'toolhead-movement': 8,
    trace: 4,
    'flow-graph': 12,
    console: 12,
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
  const moved = moveTile(PLAIN, 'sensors', 2, 'main')
  assert.ok(!moved.side.includes('sensors'))
  assert.deepEqual(moved.main[2], { id: 'sensors', third: true })
  // Half, third and half do not fit one row: the trace has the next
  assert.deepEqual(mainRows(moved).slice(1), [['toolhead-movement', 'sensors'], ['trace'], ['flow-graph'], ['console']])
  // The sensors' panel uses the room it has, so there its width can be changed; back in the side column it has none
  const wider = cycleWidth(moved, 'sensors')
  assert.deepEqual(wider.main[2], { id: 'sensors' })
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(wider))), wider)
  assert.equal(cycleWidth(PLAIN, 'sensors'), PLAIN)
  assert.deepEqual(moveTile(moveTile(wider, 'sensors', 0, 'side'), 'sensors', 2, 'main'), moved)
  // A side panel whose contents are a fixed size stays a third
  const fixed = moveTile(PLAIN, 'flowguard', 2, 'main')
  assert.equal(cycleWidth(fixed, 'flowguard'), fixed)
  assert.deepEqual(normalizeLayout({ ...fixed, main: fixed.main.map((tile) => ({ id: tile.id })) }).main[2], {
    id: 'flowguard',
    third: true,
  })
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(moved))), moved)
  // Saved in both columns, it is in the main area; saved in neither, it is back in the side column
  assert.deepEqual(normalizeLayout({ ...moved, side: PLAIN.side }), moved)
  assert.deepEqual(normalizeLayout({ side: moved.side, main: PLAIN.main }).side.at(-1), 'sensors')
  assert.deepEqual(moveTile(moved, 'sensors', 0, 'side').side[0], 'sensors')
  assert.deepEqual(moveTile(moved, 'sensors', 0, 'side').main, PLAIN.main)
  assert.equal(moveTile(PLAIN, 'trace', 0, 'side'), PLAIN)
  // Most side panels keep their contents the size they are in the side column; the sensors' uses the room it has
  assert.deepEqual(['flowguard', 'sensors', 'trace'].map(keepsSize), [true, false, false])
})

test('a side panel in the main area is a fixed width, and the others in its row share what it leaves', () => {
  // Beside nothing fixed a panel's share is its columns of the twelve
  const plain = mainShares(PLAIN)
  assert.deepEqual(plain.get('toolhead-movement'), { fixed: 0, share: 0.5, rowFixed: [] })
  assert.deepEqual(plain.get('scene'), { fixed: 0, share: 1, rowFixed: [] })
  // The FlowGuard meters after the toolhead's half: the toolhead's panel has all that the meters leave
  const one = mainShares(moveTile(PLAIN, 'flowguard', 2, 'main'))
  assert.deepEqual(one.get('flowguard'), { fixed: 174, share: 0, rowFixed: [174] })
  assert.deepEqual(one.get('toolhead-movement'), { fixed: 0, share: 1, rowFixed: [174] })
  // Between two thirds, they have half each of what is left
  const thirds = cycleWidth(cycleWidth(PLAIN, 'toolhead-movement'), 'trace')
  const between = mainShares(moveTile(thirds, 'flowguard', 2, 'main'))
  assert.deepEqual(between.get('toolhead-movement'), { fixed: 0, share: 0.5, rowFixed: [174] })
  assert.deepEqual(between.get('trace'), { fixed: 0, share: 0.5, rowFixed: [174] })
  // The sensors' panel uses the room it has, so it is not fixed
  assert.equal(mainShares(moveTile(PLAIN, 'sensors', 2, 'main')).get('sensors').fixed, 0)
})

test('the clog and tangle meters start in the main area, a narrow panel to the left of the graph', () => {
  assert.ok(!DEFAULT_LAYOUT.side.includes('flowguard'))
  assert.deepEqual(mainRows(DEFAULT_LAYOUT), [
    ['scene'],
    ['toolhead-movement', 'trace'],
    ['flowguard', 'flow-graph'],
    ['console'],
  ])
  const shares = mainShares(DEFAULT_LAYOUT)
  assert.deepEqual(shares.get('flowguard'), { fixed: 174, share: 0, rowFixed: [174] })
  assert.deepEqual(shares.get('flow-graph'), { fixed: 0, share: 1, rowFixed: [174] })
  // Another side panel there is as wide as the side column, and saved, the layout is read back as it was
  assert.equal(mainShares(moveTile(DEFAULT_LAYOUT, 'connection', 0, 'main')).get('connection').fixed, 320)
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(DEFAULT_LAYOUT))), DEFAULT_LAYOUT)
  // One saved before the meters had a place in the main area keeps them in the side column
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(PLAIN))), PLAIN)
})

test('a panel dragged to the room a row has left is made the widest that fits there', () => {
  assert.equal(widthToFit('full', 6), 'half')
  assert.equal(widthToFit('full', 8), 'twoThirds')
  assert.equal(widthToFit('twoThirds', 4), 'third')
  // One that fits keeps its width, and so does one that no width would make fit
  assert.equal(widthToFit('third', 8), 'third')
  assert.equal(widthToFit('half', 2), 'half')
  // A quarter is given only where the side column is empty
  assert.equal(widthToFit('half', 3), 'half')
  assert.equal(widthToFit('half', 3, true), 'quarter')
  // The console after the toolhead's half, with the trace moved away, shares its row as a half
  const apart = moveTile(PLAIN, 'trace', 5)
  const fitted = setWidth(moveTile(apart, 'console', 2), 'console', widthToFit('full', 6))
  assert.deepEqual(mainRows(fitted).slice(1, 2), [['toolhead-movement', 'console']])
  // A panel whose width cannot be set is left as it is
  assert.equal(setWidth(PLAIN, 'scene', 'half'), PLAIN)
  assert.equal(setWidth(PLAIN, 'flow-graph', 'full'), PLAIN)
})

test('with the side column empty a row holds four panels, which are three again once a panel is back in it', () => {
  // Every side panel moved to the end of the main area
  const emptied = PLAIN.side.reduce((layout, id) => moveTile(layout, id, 99, 'main'), PLAIN)
  assert.ok(sideEmpty(emptied) && !sideEmpty(PLAIN))
  const tile = (layout, id) => layout.main.find((each) => each.id === id)
  // A quarter follows a third only there: with a panel in the side column a third is followed by full
  const third = (layout, id) => setWidth(layout, id, 'third')
  assert.equal(widthIn(emptied, tile(cycleWidth(third(emptied, 'trace'), 'trace'), 'trace')), 'quarter')
  assert.equal(widthIn(PLAIN, tile(cycleWidth(third(PLAIN, 'trace'), 'trace'), 'trace')), 'full')
  const ids = ['toolhead-movement', 'trace', 'flow-graph', 'console']
  const four = ids.reduce((layout, id) => setWidth(layout, id, 'quarter'), emptied)
  assert.deepEqual(mainRows(four).slice(0, 2), [['scene'], ids])
  assert.deepEqual(
    ids.map((id) => mainShares(four).get(id).share),
    [0.25, 0.25, 0.25, 0.25],
  )
  // Four panels of a fixed width share a row too, each no wider than it is
  assert.deepEqual(mainRows(four)[2], ['connection', 'playback', 'tool-mapping', 'flowguard'])
  assert.deepEqual(mainShares(four).get('playback'), { fixed: 320, share: 0, rowFixed: [320, 320, 320, 174] })
  // A panel back in the side column: the four are thirds, three to a row and the fourth in the next
  const back = moveTile(four, 'connection', 0, 'side')
  assert.deepEqual(mainRows(back).slice(1, 3), [ids.slice(0, 3), ['console', 'playback', 'tool-mapping']])
  assert.equal(widthIn(back, tile(back, 'trace')), 'third')
  // The quarter is kept, and is one again when the column is emptied; saved, the layout reads back as it was
  assert.deepEqual(mainRows(moveTile(back, 'connection', 99, 'main')).slice(0, 2), [['scene'], ids])
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(four))), four)
})

test('the last of a row of fixed panels is marked, to hold the room the row leaves', () => {
  const emptied = PLAIN.side.reduce((layout, id) => moveTile(layout, id, 99, 'main'), PLAIN)
  // Connection, playback, tool mapping and the meters fill a row between them; the parameters follow the sensors
  assert.deepEqual([...fixedRowEnds(emptied)], ['flowguard'])
  // A row with a panel that grows needs no such mark, and one off the page is not counted
  assert.deepEqual([...fixedRowEnds(DEFAULT_LAYOUT)], [])
  assert.deepEqual([...fixedRowEnds(emptied, (id) => id !== 'flowguard')], ['tool-mapping'])
})

test('the console can be put in the side column, and back in the main area is the full width', () => {
  const aside = moveTile(PLAIN, 'console', 1, 'side')
  assert.deepEqual(aside.side.slice(0, 3), ['connection', 'console', 'playback'])
  assert.ok(!aside.main.some((tile) => tile.id === 'console'))
  // Saved, it is read back where it was put, and not added to the main area again
  assert.deepEqual(normalizeLayout(JSON.parse(JSON.stringify(aside))), aside)
  assert.deepEqual(moveTile(aside, 'console', 99, 'main').main.at(-1), { id: 'console' })
  // The side column with only the console in it is not empty
  const only = PLAIN.side.reduce((layout, id) => moveTile(layout, id, 99, 'main'), aside)
  assert.deepEqual(only.side, ['console'])
  assert.ok(!sideEmpty(only))
  // Another main panel stays in the main area
  assert.equal(moveTile(PLAIN, 'trace', 0, 'side'), PLAIN)
})
