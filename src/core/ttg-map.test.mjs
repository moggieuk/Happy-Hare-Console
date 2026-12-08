/*
 * Happy Hare Console
 * Tests: ttg-map
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for ttg-map.js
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
  ttgMapChart,
  spoolGroups,
  gateToolLabel,
  mappedWith,
  ttgEditCommands,
  movedTools,
  ttgDrop,
  spoolOrder,
  groupStart,
  groupDrop,
  groupEditCommands,
} from './ttg-map.ts'

const path = (markup, tool) => markup.match(new RegExp(`<path data-tool="${tool}"[^>]*>`))[0]
const badge = (markup, kind, index) =>
  markup.match(new RegExp(`<g data-part="ttg-${kind}" data-${kind}="${index}"[^>]*>.*?</g>`))[0]

test('the chart is sized by its gates and its endless-spool groups', () => {
  assert.equal(ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 0, 3] }).viewBox, '0 0 215 95')
  assert.equal(
    ttgMapChart({ numGates: 8, ttgMap: [0, 1, 2, 3, 4, 5, 6, 7], groups: [0, 1, 2, 3, 4, 5, 6, 7] }).viewBox,
    '0 0 215 158',
  )
})

test('the chart is as wide with no groups as with every gate paired, so that a new group resizes nothing', () => {
  const chart = { numGates: 16, ttgMap: Array.from({ length: 16 }, (_, i) => i) }
  const none = ttgMapChart({ ...chart, groups: chart.ttgMap }).viewBox,
    all = ttgMapChart({ ...chart, groups: chart.ttgMap.map((i) => i >> 1) }).viewBox
  assert.equal(none.split(' ')[2], '237')
  assert.equal(all.split(' ')[2], '237')
  // The last of eight brackets is short of the handles
  const { markup } = ttgMapChart({
    ...chart,
    groups: chart.ttgMap.map((i) => i >> 1),
    editing: true,
    groupsEditable: true,
  })
  assert.match(markup, /<path data-part="ttg-spine" d="M 219 264 L 219 282"/)
  assert.match(markup, /<rect x="228" y="279" width="6" height="6"\/>/)
})

test('each tool has a badge, a gate badge on its row and a line to its mapped gate', () => {
  const { markup } = ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 2, 3] })
  assert.match(path(markup, 0), /d="M 39 12 L 49 12 L 83 48 L 93 48"/)
  assert.match(path(markup, 3), /d="M 39 66 L 49 66 L 83 66 L 93 66"/)
  assert.equal(
    badge(markup, 'tool', 1),
    '<g data-part="ttg-tool" data-tool="1" class="ttg-badge"><rect x="0" y="23.5" width="26" height="13" rx="3"/>' +
      '<text x="13" y="33.5" text-anchor="middle" font-size="10" fill="currentColor">T1</text></g>',
  )
  assert.equal(
    badge(markup, 'gate', 1),
    '<g data-part="ttg-gate" data-gate="1" class="ttg-badge"><rect x="106" y="23.5" width="26" height="13" rx="3"/>' +
      '<text x="119" y="33.5" text-anchor="middle" font-size="10" fill="currentColor">#1</text></g>',
  )
})

test('each arrow has a wider unseen line over it to be picked by, from the square it starts with', () => {
  const { markup } = ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 2, 3] })
  assert.match(
    markup,
    /<path data-part="ttg-pick" data-tool="0" d="M 31 12 L 49 12 L 83 48 L 93 48" fill="none" stroke="transparent" stroke-width="10" pointer-events="stroke"\/>/,
  )
  assert.ok(markup.indexOf('data-part="ttg-pick" data-tool="0"') > markup.indexOf('<path data-tool="0"'))
})

test('a tool with no gate known yet has its badges but no line', () => {
  const { markup } = ttgMapChart({ numGates: 2, ttgMap: [] })
  assert.ok(!markup.includes('NaN'))
  assert.ok(!markup.includes('<path'))
  assert.ok(markup.includes('>T1<'))
})
test('the selected tool is drawn last, thicker and highlighted, with the selected gate', () => {
  const { markup } = ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 2, 3], tool: 1, gate: 0 })
  assert.match(path(markup, 1), /stroke="#2ca9bc" stroke-width="4" marker-start="url\(#ttg-square-selected\)"/)
  assert.match(path(markup, 0), /stroke="#808080" stroke-width="2" marker-start="url\(#ttg-square\)"/)
  assert.ok(markup.lastIndexOf('data-tool="1"') > markup.lastIndexOf('data-tool="3"'))
  assert.match(
    badge(markup, 'tool', 1),
    /class="ttg-badge lit"><rect [^>]*stroke="#2ca9bc"\/><text [^>]*fill="#2ca9bc" font-weight="bold">T1</,
  )
  assert.match(badge(markup, 'gate', 0), /fill="#2ca9bc" font-weight="bold">#0</)
  assert.doesNotMatch(badge(markup, 'gate', 2), /lit/)
})

test("the printer's tool is highlighted only where it is mapped to the printer's gate: otherwise just the gate is", () => {
  const { markup } = ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 2, 3], tool: 0, gate: 0 })
  assert.doesNotMatch(markup, /stroke-width="4"/)
  assert.doesNotMatch(badge(markup, 'tool', 0), /lit/)
  assert.match(badge(markup, 'gate', 0), /class="ttg-badge lit"/)
})

test('while the map is edited the highlight is the edit color, on what was picked in the panel', () => {
  const chart = { numGates: 4, ttgMap: [2, 0, 2, 3], groups: [0, 1, 2, 3], tool: 1, gate: 0, editing: true }
  // A tool picked: its arrow and its gate, not the printer's selection
  const tool = ttgMapChart({ ...chart, selection: { tool: 3 } }).markup
  assert.match(path(tool, 3), /stroke="#e0a030" stroke-width="4"/)
  assert.match(path(tool, 1), /stroke="#808080" stroke-width="2"/)
  assert.match(badge(tool, 'gate', 3), /fill="#e0a030"/)
  assert.doesNotMatch(tool, /#2ca9bc/)
  // A gate picked: every tool mapped to it
  const gate = ttgMapChart({ ...chart, selection: { gate: 2 } }).markup
  for (const lit of [0, 2]) assert.match(path(gate, lit), /stroke="#e0a030" stroke-width="4"/)
  assert.match(path(gate, 1), /stroke="#808080"/)
  assert.match(badge(gate, 'tool', 0), /class="ttg-badge lit"/)
  // Arrows just moved to a gate: those, not the ones that were there
  const moved = ttgMapChart({ ...chart, selection: { tools: [0], gate: 2 } }).markup
  assert.match(path(moved, 0), /stroke="#e0a030" stroke-width="4"/)
  assert.match(path(moved, 2), /stroke="#808080"/)
  assert.match(badge(moved, 'gate', 2), /lit/)
  // Nothing picked yet: nothing highlighted
  assert.doesNotMatch(ttgMapChart(chart).markup, /lit|#e0a030" stroke-width="4"/)
})

test('gates can be dragged and tools only picked, and each is marked so', () => {
  const { markup } = ttgMapChart({ numGates: 2, ttgMap: [0, 1], interactive: true })
  assert.match(badge(markup, 'gate', 0), /class="ttg-badge draggable"/)
  assert.match(badge(markup, 'tool', 0), /class="ttg-badge pickable"/)
})

const tick = (markup, group, gate) =>
  markup.match(new RegExp(`<g data-group="${group}">.*?(<path data-part="ttg-tick" data-gate="${gate}"[^>]*>)`))[1]

test('endless-spool groups of more than one gate get a bracket and their number, the current one highlighted', () => {
  assert.deepEqual(spoolGroups([0, 1, 0, 3]), [[0, [0, 2]]])
  assert.deepEqual(spoolGroups(['<b>', '<b>', 1, 1]), [[1, [2, 3]]])
  assert.deepEqual(spoolGroups([2, 1, 2, 1]), [
    [1, [1, 3]],
    [2, [0, 2]],
  ])
  const { markup } = ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [5, 1, 5, 3], tool: 0, gate: 2 })
  assert.match(
    markup,
    /<g data-group="5"><path data-part="ttg-spine" d="M 142 12 L 142 48" fill="none" stroke="#2ca9bc"/,
  )
  // Gate 2 is in group 5, which is named as it is defined
  assert.match(markup, /<text x="137" y="82" font-size="8" fill="#2ca9bc" font-weight="bold">5<\/text>/)
  assert.match(
    ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [5, 1, 5, 3], gate: 1 }).markup,
    /fill="#808080">5</,
  )
  // What the numbers are is said under them, and not where there are none
  assert.match(
    markup,
    /<text x="215" y="92" text-anchor="end" font-size="7" fill="#808080" opacity="0.8">Endless spool groups<\/text>/,
  )
  assert.doesNotMatch(
    ttgMapChart({ numGates: 4, ttgMap: [2, 0, 1, 3], groups: [0, 1, 2, 3] }).markup,
    /Endless spool groups/,
  )
})

test('after a gate, the others of its group are taken in ascending order, round past the last gate, empty ones left out', () => {
  const groups = [1, 1, 7, 1, 7, 1]
  assert.deepEqual(spoolOrder(groups, 0, [], 6), [1, 3, 5])
  assert.deepEqual(spoolOrder(groups, 3, [], 6), [5, 0, 1]) // Round to the lowest
  assert.deepEqual(spoolOrder(groups, 3, [1, 1, 1, 1, 1, 0], 6), [0, 1]) // Gate 5 is empty
  assert.deepEqual(spoolOrder(groups, 4, [], 6), [2])
  assert.deepEqual(spoolOrder([0, 1, 2], 1, [], 3), [])
})

test("a group's order starts from the gate it is in use on", () => {
  assert.equal(groupStart([1, 3, 5], 3, [0, 1, 2, 3, 4, 5]), 3) // The printer's gate
  assert.equal(groupStart([1, 3, 5], 0, [0, 5, 2, 5, 4, 3]), 3) // Else the lowest that a tool is mapped to
  assert.equal(groupStart([1, 3, 5], 0, [0, 0, 2, 2, 4, 4]), 1) // Else the lowest
})

test('a bracket shows the order: a square on the gate in use, arrowheads bright on the first to be taken and dimmed on the rest', () => {
  const { markup } = ttgMapChart({
    numGates: 6,
    ttgMap: [0, 1, 2, 3, 4, 5],
    groups: [1, 1, 1, 1, 1, 5],
    tool: 1,
    gate: 1,
    gateStatus: [1, 1, 1, 0, 1, 1],
  })
  assert.equal(
    tick(markup, 1, 1),
    '<path data-part="ttg-tick" data-gate="1" d="M 142 30 L 139 30" fill="none" stroke="#2ca9bc" stroke-width="3" marker-end="url(#ttg-tick-square-selected)"/>',
  )
  assert.equal(
    tick(markup, 1, 2),
    '<path data-part="ttg-tick" data-gate="2" d="M 142 48 L 139 48" fill="none" stroke="#2ca9bc" stroke-width="3" marker-end="url(#ttg-tick-arrow-selected)"/>',
  )
  assert.match(tick(markup, 1, 4), /marker-end="url\(#ttg-tick-arrow-selected\)" opacity="0.55"\/>/)
  assert.match(tick(markup, 1, 0), /marker-end="url\(#ttg-tick-arrow-selected\)" opacity="0.55"\/>/) // Round to the lowest
  // Gate 3 is empty: passed over, and dimmed as the later ones are
  assert.equal(
    tick(markup, 1, 3),
    '<path data-part="ttg-tick" data-gate="3" d="M 142 66 L 139 66" fill="none" stroke="#2ca9bc" stroke-width="2" marker-end="url(#ttg-tick-arrow-selected)" opacity="0.55"/>',
  )
  // Another group than the picked gate's has no thicker part
  const other = ttgMapChart({
    numGates: 6,
    ttgMap: [0, 1, 2, 3, 4, 5],
    groups: [1, 1, 1, 1, 1, 5],
    tool: 5,
    gate: 5,
  }).markup
  assert.doesNotMatch(other.match(/<g data-group="1">.*?<\/g>/)[0], /stroke-width="3"/)
})

test("while editing, a group's order starts from the gate picked in the panel", () => {
  const chart = { numGates: 6, ttgMap: [0, 1, 2, 3, 4, 5], groups: [0, 1, 2, 3, 4, 4], tool: 4, gate: 4 }
  const end = (markup, gate) => tick(markup, 4, gate).match(/ttg-tick-(square|arrow)/)[1]
  assert.deepEqual(
    [4, 5].map((gate) => end(ttgMapChart(chart).markup, gate)),
    ['square', 'arrow'],
  )
  const picked = ttgMapChart({ ...chart, editing: true, selection: { gate: 5 } }).markup
  assert.deepEqual(
    [4, 5].map((gate) => end(picked, gate)),
    ['arrow', 'square'],
  )
  // One picked in another group leaves this one starting from the printer's gate
  assert.deepEqual(
    [4, 5].map((gate) => end(ttgMapChart({ ...chart, editing: true, selection: { gate: 1 } }).markup, gate)),
    ['square', 'arrow'],
  )
})

test("a bracket's line is as strong as the strongest gate it leads to, and the strongest part is drawn last", () => {
  const { markup } = ttgMapChart({
    numGates: 6,
    ttgMap: [0, 1, 2, 3, 4, 5],
    groups: [1, 1, 1, 1, 1, 5],
    tool: 1,
    gate: 1,
    gateStatus: [1, 1, 1, 0, 1, 1],
  })
  const spine = (d) => markup.match(new RegExp(`<path data-part="ttg-spine" d="${d}"[^>]*>`))[0]
  assert.doesNotMatch(spine('M 142 30 L 142 48'), /opacity/) // To gate 2, the first to be taken
  assert.match(spine('M 142 30 L 142 48'), /stroke-width="3"/) // And so thicker, in the picked gate's group
  assert.match(spine('M 142 48 L 142 66'), /stroke-width="2"/)
  assert.match(spine('M 142 48 L 142 66'), /opacity="0.55"/) // On towards gate 4, past the empty gate 3
  assert.match(spine('M 142 66 L 142 84'), /opacity="0.55"/)
  assert.match(spine('M 142 12 L 142 30'), /opacity="0.55"/) // Up to gate 0, taken last
  assert.ok(
    markup.lastIndexOf('<path data-part="ttg-spine"') ===
      markup.indexOf('<path data-part="ttg-spine" d="M 142 30 L 142 48"'),
  )
})

test('while the groups can be edited each gate has a handle to drag its group by', () => {
  const chart = { numGates: 3, ttgMap: [0, 1, 2], groups: [0, 1, 2] }
  assert.match(
    ttgMapChart({ ...chart, editing: true, groupsEditable: true }).markup,
    /<g data-part="ttg-group" data-gate="1" class="ttg-handle"><rect x="203" y="24" width="12" height="12" fill="transparent"\/><rect x="206" y="27" width="6" height="6"\/><\/g>/,
  )
  assert.doesNotMatch(ttgMapChart({ ...chart, groupsEditable: true }).markup, /ttg-group/)
  assert.doesNotMatch(ttgMapChart({ ...chart, editing: true }).markup, /ttg-group/)
})

test("a gate's handle dragged onto another joins the two gates, or parts them where they are already together", () => {
  const groups = [0, 1, 1, 3]
  // A gate on its own joins the group that is there, whichever of the two is dragged
  assert.deepEqual(groupDrop(0, 2, groups), { edits: { 0: 1 } })
  assert.deepEqual(groupDrop(2, 0, groups), { edits: { 0: 1 } })
  // Two on their own make a group; one from a group dropped on one of another moves to it
  assert.deepEqual(groupDrop(0, 3, groups), { edits: { 0: 3 } })
  assert.deepEqual(groupDrop(1, 4, [0, 1, 1, 3, 3]), { edits: { 1: 3 } })
  // Already together: the dragged gate leaves, by its own number where that is free, else the lowest unused
  assert.deepEqual(groupDrop(2, 1, groups), { edits: { 2: 2 } })
  assert.deepEqual(groupDrop(1, 2, groups), { edits: { 1: 2 } })
  assert.equal(groupDrop(1, 1, groups), null)
  assert.equal(groupDrop(1, undefined, groups), null) // Dropped on no gate
})

test('edited groups are sent as the whole list in one command, and not at all where nothing changed', () => {
  assert.deepEqual(groupEditCommands([0, 1, 1, 3], { 0: 1 }), ['MMU_ENDLESS_SPOOL GROUPS=1,1,1,3 QUIET=1'])
  assert.deepEqual(groupEditCommands([0, 1, 1, 3], { 2: 1 }), [])
  assert.deepEqual(groupEditCommands([0, 1, 1, 3], {}), [])
})

test('a gate is labelled with the lowest tool mapped to it, marked where others share it, and not at all with none', () => {
  const map = [0, 2, 2, 1, 2]
  assert.deepEqual(
    [0, 1, 2, 3].map((gate) => gateToolLabel(map, gate)),
    ['T0', 'T3', 'T1+', ''],
  )
  assert.equal(gateToolLabel(undefined, 0), '')
})

test('pending edits lie over the live map, so a change made elsewhere is kept', () => {
  assert.deepEqual(mappedWith([0, 1, 2, 3], { 1: 3 }), [0, 3, 2, 3])
  assert.deepEqual(mappedWith([2, 1, 2, 3], { 1: 3 }), [2, 3, 2, 3])
  assert.deepEqual(mappedWith([0, 1], {}), [0, 1])
})

test('an edit is sent as the whole map in one command, and not at all where nothing changed', () => {
  assert.deepEqual(ttgEditCommands([0, 1, 2, 3], { 2: 0, 0: 3 }), ['MMU_TTG_MAP MAP=3,1,0,3 QUIET=1'])
  assert.deepEqual(ttgEditCommands([0, 1, 2, 3], { 1: 1 }), []) // Dragged back to its own gate
  assert.deepEqual(ttgEditCommands([0, 1, 2, 3], {}), [])
})

test('a dragged gate takes the picked arrows that end on it, or all of its arrows where none of them is picked', () => {
  const map = [0, 0, 0, 3]
  assert.deepEqual(movedTools(0, map, { gate: 0 }), [0, 1, 2])
  assert.deepEqual(movedTools(0, map, { tool: 1 }), [1]) // Narrowed to one tool
  assert.deepEqual(movedTools(0, map, { tools: [0, 2], gate: 0 }), [0, 2])
  assert.deepEqual(movedTools(0, map, { tool: 3 }), [0, 1, 2]) // What is picked is on another gate
  assert.deepEqual(movedTools(0, map, null), [0, 1, 2])
  assert.deepEqual(movedTools(1, map, null), []) // No tool is mapped to it
})

test('dropping those arrows on a gate maps their tools to it', () => {
  const map = [0, 0, 0, 3]
  assert.deepEqual(ttgDrop([1], 3, map), { edits: { 1: 3 }, selection: { tools: [1], gate: 3 } })
  assert.deepEqual(ttgDrop([0, 1, 2], 2, map), {
    edits: { 0: 2, 1: 2, 2: 2 },
    selection: { tools: [0, 1, 2], gate: 2 },
  })
  assert.equal(ttgDrop([1], 0, map), null) // Where it already is
  assert.equal(ttgDrop([], 3, map), null)
  assert.equal(ttgDrop([1], undefined, map), null) // Not dropped on a gate
})
