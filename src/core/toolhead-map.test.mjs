/*
 * Happy Hare Console
 * Tests: toolhead-map
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for toolhead-map.ts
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
  keyPositions,
  heightMarks,
  toolheadMapChart,
  positionText,
  parkStatus,
  liveToolhead,
  trailStep,
  travelFraction,
  NO_TRAIL,
  textScale,
  nameRoom,
} from './toolhead-map.ts'

const limits = { min: [0, 0, 0], max: [350, 350, 340] }
const marker = (markup, id) =>
  markup.match(new RegExp(`<g data-part="thm-marker" data-kind="[a-z]+" data-id="${id}"[^>]*>.*?</g>`))[0]
const part = (markup, name) => markup.match(new RegExp(`<(?:path|rect|g|circle) data-part="thm-${name}"[^>]*>`))[0]

test('a park that moves neither axis has no marker, and one that moves a single axis is a line across the plate', () => {
  const markers = keyPositions(
    {
      _MMU_SEQUENCE_VARS: {
        park_toolchange: [-999, -999, 1, 5, 2],
        park_runout: [30, -999, 1, 5, 2],
        park_cancel: [-999, 300, 10, 0, 5],
      },
    },
    limits,
  )
  assert.deepEqual(markers, [
    {
      id: 'park_runout',
      label: 'Runout',
      kind: 'line',
      axis: 'x',
      value: 30,
      param: 'macro:_MMU_SEQUENCE_VARS:park_runout',
    },
    {
      id: 'park_cancel',
      label: 'Cancel',
      kind: 'line',
      axis: 'y',
      value: 300,
      param: 'macro:_MMU_SEQUENCE_VARS:park_cancel',
    },
  ])
})

test('parks at the same place are each marked, with a name of their own joined to the place', () => {
  const markers = keyPositions(
    { _MMU_SEQUENCE_VARS: { park_pause: [50, 50, 5, 0, 2], park_complete: [50, 50, 10, 0, 5] } },
    limits,
  )
  assert.deepEqual(markers, [
    { id: 'park_pause', label: 'Pause', kind: 'park', x: 50, y: 50, param: 'macro:_MMU_SEQUENCE_VARS:park_pause' },
    {
      id: 'park_complete',
      label: 'Complete',
      kind: 'park',
      x: 50,
      y: 50,
      param: 'macro:_MMU_SEQUENCE_VARS:park_complete',
    },
  ])
  const { markup } = toolheadMapChart({ limits, markers })
  assert.match(markup, /data-id="park_pause"[^>]*data-parameter="macro:_MMU_SEQUENCE_VARS:park_pause"/)
  assert.match(markup, /data-id="park_complete"[^>]*data-parameter="macro:_MMU_SEQUENCE_VARS:park_complete"/)
  // Both names start at one place, each on a line of its own: level, or at 40 degrees and then level
  const pointers = [...markup.matchAll(/data-part="thm-pointer"(?: data-block="\d")? d="([^"]+)"/g)].map((m) =>
    m[1].match(/-?[\d.]+/g).map(Number),
  )
  assert.equal(pointers.length, 2)
  assert.equal(pointers[0].at(-2), pointers[1].at(-2))
  const [x1, y1, x2, y2, x3] = pointers.find((p) => p.length === 6)
  assert.ok(Math.abs(Math.abs(y2 - y1) / Math.abs(x2 - x1) - Math.tan((40 * Math.PI) / 180)) < 0.08)
  assert.ok(Math.abs(x3 - x2) >= 1.5)
})

test('the cut starts beside the pin along the cutting axis', () => {
  const cut = { pin_loc_xy: [14, 250], pin_loc_compressed_xy: [0.5, 250], pin_park_dist: 5 }
  const along = (axis) =>
    keyPositions({ _MMU_CUT_TIP_VARS: { ...cut, cutting_axis: axis } }, limits).find((m) => m.id === 'pin_park')
  assert.deepEqual([along('x').x, along('x').y], [19, 250])
  assert.deepEqual([along('y').x, along('y').y], [14, 255])
  assert.equal(keyPositions({ _MMU_CUT_TIP_VARS: cut }, limits).find((m) => m.id === 'pin_compressed').x, 0.5)
})

test('Blobifier and its brush are placed from the back of the travel', () => {
  const markers = keyPositions(
    { _BLOBIFIER_VARS: { purge_x: 10, y_offset: 2, brush_start: 67, brush_width: 35, brush_y_offset: 0 } },
    limits,
  )
  assert.deepEqual(
    markers.map(({ id, x, x2, y }) => [id, x, x2, y]),
    [
      ['blobifier', 10, undefined, 348],
      ['brush', 67, 102, 350],
      ['y_offset', 0, undefined, 348],
      ['brush_y_offset', 0, undefined, 350],
    ],
  )
  // The offsets from the back are a tick with a ring on it, outside the plate, level with what they place
  const { markup } = toolheadMapChart({ limits, markers })
  assert.match(marker(markup, 'y_offset'), /data-parameter="macro:_BLOBIFIER_VARS:y_offset"/)
  assert.match(
    marker(markup, 'y_offset'),
    /<path d="M -3 9.3 L -0.5 9.3 M 2.5 9.3 L 5 9.3"\/><circle cx="1" cy="9.3" r="1.5"\/>/,
  )
  assert.match(marker(markup, 'blobifier'), /<circle cx="[\d.]+" cy="9.3" r="3"\/>/)
})

test('the saved and next positions are marked only while parking holds them', () => {
  const park = { saved_xyz: [120, 80, 3], next_xy: [60, 70] }
  assert.deepEqual(keyPositions({ _MMU_PARK: { ...park, saved_pos: false, next_pos: false } }, limits), [])
  assert.deepEqual(
    keyPositions({ _MMU_PARK: { ...park, saved_pos: true, next_pos: true } }, limits).map((m) => m.id),
    ['saved', 'next'],
  )
})

test('the parking plane is a height mark once it is set', () => {
  assert.deepEqual(heightMarks({ _MMU_PARK: { toolchange_z: -1 }, _MMU_SEQUENCE_VARS: { min_toolchange_z: 1 } }), [
    { label: 'Min', z: 1, param: 'macro:_MMU_SEQUENCE_VARS:min_toolchange_z' },
  ])
  assert.deepEqual(heightMarks({ _MMU_PARK: { toolchange_z: 11 } }), [{ label: 'Park', z: 11 }])
})

test('the height the print is left at is a mark while the toolhead is parked', () => {
  const park = { saved_xyz: [100, 120, 4.2] }
  assert.deepEqual(heightMarks({ _MMU_PARK: { ...park, saved_pos: true } }), [{ label: 'Saved', z: 4.2 }])
  assert.deepEqual(heightMarks({ _MMU_PARK: { ...park, saved_pos: false } }), [])
})

test("the toolhead's way in to the cut and to the brush, and the shaker when it is on, are marked", () => {
  const cut = { pin_loc_xy: [14, 250], pin_park_dist: 5, safe_margin_xy: [30, 30] }
  const approach = keyPositions({ _MMU_CUT_TIP_VARS: cut }, limits).find((m) => m.id === 'pin_approach')
  assert.deepEqual([approach.x, approach.y, approach.param], [49, 250, 'macro:_MMU_CUT_TIP_VARS:safe_margin_xy'])
  assert.equal(
    keyPositions({ _MMU_CUT_TIP_VARS: { ...cut, pin_loc_xy: [340, 250] } }, limits).find((m) => m.id === 'pin_approach')
      .x,
    350,
  )
  const blob = { brush_start: 67, brush_clearance_x: 20, y_offset: 2, shaker_pos_x: 5 }
  const at = (vars) =>
    keyPositions({ _BLOBIFIER_VARS: vars }, limits)
      .filter((m) => m.kind === 'park' || m.kind === 'derived')
      .map(({ id, x, y }) => [id, x, y])
  assert.deepEqual(at(blob), [['brush_approach', 47, 348]])
  assert.deepEqual(at({ ...blob, brush_start: 40, enable_shaker: 1 }), [
    ['brush_approach', 30, 348],
    ['shaker', 5, 348],
  ])
})

test("Blobifier's working heights are marks that link to their variables, and close ones have their names spread apart", () => {
  const marks = heightMarks({
    _BLOBIFIER_VARS: { tray_top: 0.7, purge_start: 0.2, brush_top: 6, shaker_arm_z: 2, enable_shaker: 0 },
  })
  assert.deepEqual(
    marks.map(({ label, z }) => [label, Number(z.toFixed(2))]),
    [
      ['Tray', 0.7],
      ['Purge', 0.9],
      ['Brush', 6],
    ],
  )
  assert.equal(marks[1].param, 'macro:_BLOBIFIER_VARS:purge_start')
  assert.deepEqual(
    heightMarks({ _BLOBIFIER_VARS: { tray_top: 1 }, _MMU_SEQUENCE_VARS: { min_toolchange_z: 1 } }).map((m) => m.label),
    ['Min / Tray'],
  )
  const { markup } = toolheadMapChart({ limits, zMarks: marks })
  const rows = [
    ...markup.matchAll(
      /<g data-part="thm-zmark" class="scene-link"[^>]*data-parameter="[^"]+"[^>]*>.*?<text x="[\d.]+" y="([\d.]+)"/g,
    ),
  ].map((m) => Number(m[1]))
  assert.equal(rows.length, 3)
  assert.ok(
    rows.every((row, i) => !i || row - rows[i - 1] >= 5.5),
    String(rows),
  )
  assert.match(
    markup,
    /<path data-part="thm-pointer"(?: data-block="\d")? d="M 290 [\d.]+ L 295 [\d.]+"\/><text x="296" y="[\d.]+">Brush · 6\.0mm<\/text>/,
  )
  assert.equal(new Set([...markup.matchAll(/<text x="([\d.]+)" y="[\d.]+">[A-Z][a-z]+ · /g)].map((m) => m[1])).size, 1)
})

test('a position set by a macro variable links to that variable, and a saved position does not', () => {
  const markers = keyPositions(
    { _BLOBIFIER_VARS: { purge_x: 10 }, _MMU_PARK: { saved_xyz: [1, 2, 3], saved_pos: true } },
    limits,
  )
  const { markup } = toolheadMapChart({ limits, markers })
  assert.match(
    marker(markup, 'blobifier'),
    /class="scene-link" role="button" tabindex="0" data-parameter="macro:_BLOBIFIER_VARS:purge_x"/,
  )
  assert.doesNotMatch(marker(markup, 'saved'), /data-parameter/)
})

test('the toolhead speeds up from rest and slows to rest, and a short move never reaches its speed', () => {
  // 20 mm at 100 mm/s and 1000 mm/s²: 0.1 s and 5 mm to reach speed, 0.3 s in all
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)
  near(travelFraction(1 / 3, 20, 100, 1000), 5 / 20)
  near(travelFraction(0.5, 20, 100, 1000), 0.5)
  assert.ok(Math.abs(travelFraction(1 / 6, 20, 100, 1000) - 1.25 / 20) < 1e-9)
  // 1 mm: halfway through its time it is halfway, a quarter of the way through an eighth of the way
  assert.ok(Math.abs(travelFraction(0.25, 1, 100, 1000) - 0.125) < 1e-9)
  assert.equal(travelFraction(0.25, 20, 100, undefined), 0.25)
})

test('names that would lie over each other or over a marker are moved apart and joined to their markers by a line', () => {
  const markers = keyPositions(
    { _MMU_CUT_TIP_VARS: { pin_loc_xy: [14, 250], pin_loc_compressed_xy: [0.5, 250], pin_park_dist: 5 } },
    limits,
  )
  const { markup } = toolheadMapChart({ limits, markers })
  const named = ['pin', 'pin_park', 'pin_compressed'].map((id) => marker(markup, id))
  // A place set outright is an open circle, one worked out from another a small diamond
  assert.match(named[0], /data-kind="park".*<circle /)
  assert.match(
    named[1],
    /data-kind="derived".*<path d="M [\d.]+ [\d.]+ L [\d.]+ [\d.]+ L [\d.]+ [\d.]+ L [\d.]+ [\d.]+ Z"/,
  )
  const rows = named.map((text) => Number(text.match(/<text x="[\d.]+" y="([\d.]+)"/)[1]))
  assert.equal(new Set(rows).size, 3)
  assert.equal(named.filter((text) => /data-part="thm-pointer"/.test(text)).length, 2)
  // The names are stacked in one column, a row apart, each line leaving its marker on a diagonal and then running level to its name
  assert.equal(new Set(named.map((text) => text.match(/<text x="([\d.]+)"/)[1])).size, 1)
  assert.deepEqual(
    [...rows].sort((a, b) => a - b).map((row, i, all) => (i ? Number((row - all[i - 1]).toFixed(1)) : 0)),
    [0, 5.5, 5.5],
  )
  assert.match(
    marker(markup, 'pin_compressed'),
    /data-part="thm-pointer"(?: data-block="\d")? d="M [\d.]+ [\d.]+ L ([\d.]+) ([\d.]+) L [\d.]+ \2"/,
  )
  const [, x1, y1, x2, y2] = marker(markup, 'pin_compressed')
    .match(/d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)/)
    .map(Number)
  assert.ok(
    x2 > x1 && Math.abs(Math.abs(y2 - y1) / (x2 - x1) - Math.tan((40 * Math.PI) / 180)) < 0.08,
    `${x1},${y1} to ${x2},${y2}`,
  )
  // One on its own keeps its name beside it, with no line
  const alone = toolheadMapChart({ limits, markers: [{ id: 'a', label: 'A', kind: 'park', x: 100, y: 100 }] }).markup
  assert.doesNotMatch(alone, /thm-pointer/)
})

test('a stack of names with no clear place is moved clear of the stack in its way, and each stays a stack of its own', () => {
  const travel = { min: [-2, -2, 0], max: [350, 350, 340] }
  const markers = keyPositions(
    {
      _MMU_SEQUENCE_VARS: { park_pause: [50, 30, 5, 0, 2], park_complete: [50, 50, 10, 0, 5] },
      _MMU_CUT_TIP_VARS: {
        cutting_axis: 'x',
        pin_loc_xy: [15, 0.5],
        pin_park_dist: 5,
        pin_loc_compressed_xy: [-0.5, 0.5],
        safe_margin_xy: [30, 30],
      },
    },
    travel,
  )
  const text = 1.57
  const { markup } = toolheadMapChart({ limits: travel, markers, text })
  const names = markers.map(({ id, label }) => {
    const [, x, y, anchor] = marker(markup, id).match(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="(start|end)"/)
    const wide = label.length * 2.7 * text,
      left = anchor === 'end' ? Number(x) - wide : Number(x)
    return { id, x, left, right: left + wide, row: Number(y) }
  })
  const over = names.flatMap((a, i) =>
    names
      .slice(i + 1)
      .filter((b) => a.left < b.right && b.left < a.right && Math.abs(a.row - b.row) < 5.5 * text - 0.11)
      .map((b) => `${a.id} over ${b.id}`),
  )
  assert.deepEqual(over, [])
  // The cutter's names keep their column
  const cutter = names.filter(({ id }) => id.startsWith('pin'))
  assert.equal(new Set(cutter.map(({ x }) => x)).size, 1)
  // Every line leaves its marker the same way, each group's at an angle and in a color of its own
  const lines = markers
    .map(({ id }) =>
      marker(markup, id).match(/thm-pointer" data-block="(\d)" d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)/),
    )
    .filter(Boolean)
    .map(([, block, x1, y1, x2, y2]) => ({ block, right: x2 - x1 > 0, up: y2 - y1 <= 0, slope: (y1 - y2) / (x2 - x1) }))
  assert.ok(lines.every(({ right, up }) => right && up))
  const steep = lines.filter(({ slope }) => slope > 0)
  assert.ok(new Set(steep.map(({ block }) => block)).size > 1)
  const angles = steep.map(({ slope }) =>
    [40, 50, 60].find((angle) => Math.abs(slope - Math.tan((angle * Math.PI) / 180)) < 0.08),
  )
  assert.ok(angles.every(Boolean), `slopes ${steep.map(({ slope }) => slope)}`)
  assert.equal(new Set(angles).size, new Set(steep.map(({ block }) => block)).size)
})
test("a name is not written across the plate's outline: beside a marker on the edge it starts a row in", () => {
  const { markup } = toolheadMapChart({ limits, markers: [{ id: 'a', label: 'A', kind: 'park', x: 100, y: 350 }] })
  assert.match(
    marker(markup, 'a'),
    /<circle cx="75\.7" cy="8" r="3"\/><path data-part="thm-pointer"[^>]*\/><text x="[\d.]+" y="15\.2"/,
  )
})

test('the height strip dims earlier moves, colors the move in progress and marks the height with a dot', () => {
  const { markup } = toolheadMapChart({
    limits,
    path: [
      { from: [0, 0, 0], to: [0, 0, 10] },
      { from: [0, 0, 10], to: [0, 0, 5] },
    ],
    head: [0, 0, 5],
  })
  assert.match(part(markup, 'rise'), /d="M 256 238 L 273 38" stroke="#808080"/)
  assert.match(part(markup, 'profile'), /d="M 273 38 L 290 138" stroke="#2ca9bc"/)
  assert.match(markup, /<circle data-part="thm-level" cx="290" cy="138" r="2.4" fill="#2ca9bc" stroke="none"\/>/)
})

test("the plate keeps the travel's proportions, with Y running up", () => {
  assert.equal(toolheadMapChart({ limits }).viewBox, '0 -6.4 335.8 254')
  assert.equal(toolheadMapChart({ limits: { min: [0, 0, 0], max: [300, 200, 200] } }).viewBox, '0 -6.4 335.8 177')
  const { markup } = toolheadMapChart({
    limits,
    markers: [
      { id: 'a', label: 'A', kind: 'park', x: 0, y: 0 },
      { id: 'b', label: 'B', kind: 'park', x: 350, y: 350 },
    ],
  })
  assert.match(marker(markup, 'a'), /<circle cx="10" cy="238" r="3"\/>/)
  assert.match(marker(markup, 'b'), /<circle cx="240" cy="8" r="3"\/>/)
})

test('the axes are drawn just outside the plate, from the corner the travel starts at, wherever 0,0 is', () => {
  const axes = (limits, flips = {}) =>
    toolheadMapChart({ limits, ...flips }).markup.match(/<g data-part="thm-origin"><path d="([^"]+)"/)[1]
  assert.equal(axes({ min: [-100, -100, 0], max: [100, 100, 200] }), 'M 14 248 L 0 248 L 0 234')
  assert.equal(axes({ min: [5, 5, 0], max: [205, 205, 200] }), 'M 14 248 L 0 248 L 0 234')
  assert.equal(
    axes({ min: [0, 0, 0], max: [200, 200, 200] }, { flipX: true, flipY: true }),
    'M 236 -2 L 250 -2 L 250 12',
  )
})

test('the origin corner flips the axes it is told to', () => {
  const at = (flips) =>
    marker(
      toolheadMapChart({ limits, markers: [{ id: 'a', label: 'A', kind: 'park', x: 0, y: 0 }], ...flips }).markup,
      'a',
    ).match(/cx="[\d.]+" cy="[\d.]+"/)[0]
  assert.equal(at({}), 'cx="10" cy="238"')
  assert.equal(at({ flipX: true }), 'cx="240" cy="238"')
  assert.equal(at({ flipY: true }), 'cx="10" cy="8"')
  assert.equal(at({ flipX: true, flipY: true }), 'cx="240" cy="8"')
})

test('gcode positions are shifted by the origin onto the travel', () => {
  const { markup } = toolheadMapChart({
    limits,
    origin: [35, 0, 0],
    markers: [{ id: 'a', label: 'A', kind: 'park', x: 0, y: 0 }],
    path: [{ from: [0, 0, 0], to: [35, 0, 0], origin: [35, 0, 0] }],
  })
  assert.match(marker(markup, 'a'), /cx="33"/)
  assert.match(part(markup, 'move'), /d="M 33 238 L 56 238"/)
})

test('earlier moves are one dim path and the move in progress reaches only as far as the toolhead', () => {
  const path = [
    { from: [0, 0, 0], to: [175, 0, 0] },
    { from: [175, 0, 0], to: [175, 350, 0] },
  ]
  const { markup } = toolheadMapChart({ limits, path, head: [175, 175, 0] })
  assert.match(part(markup, 'path'), /d="M 10 238 L 125 238" stroke="#808080"/)
  assert.match(part(markup, 'move'), /d="M 125 238 L 125 123" stroke="#2ca9bc"/)
  assert.match(
    markup,
    /<g data-part="thm-head" stroke="#2ca9bc"><title>Toolhead · X 175.0 {2}Y 175.0 {2}Z 0.0<\/title><circle cx="125" cy="123"/,
  )
})

test('the height strip is scaled to the heights reached, so a small hop shows', () => {
  const { markup } = toolheadMapChart({
    limits,
    path: [{ from: [0, 0, 10], to: [0, 0, 11] }],
    head: [0, 0, 11],
    zMarks: [{ label: 'Park', z: 11 }],
  })
  // The figures at the ends of the scale are centered on the strip's top and bottom edges
  assert.match(markup, /<text data-part="thm-scale" x="293" y="9\.7">12\.6<\/text>/)
  assert.match(markup, /<text data-part="thm-scale" x="293" y="239\.7">0<\/text>/)
  // 10 mm and 11 mm of 12.65 mm: most of the way up the strip, and visibly apart
  assert.match(part(markup, 'profile'), /d="M 256 56\.2 L 290 38"/)
  assert.match(part(markup, 'height'), /d="M 253 38 L 292 38"/)
  assert.equal(positionText([1.04, 2, -0.01]), 'X 1.0  Y 2.0  Z 0.0')
})

test('status gives the travel, the toolhead where it is now, the gcode offset and the macros by name', () => {
  const objects = {
    toolhead: { axis_minimum: [0, 0, 0, 0], axis_maximum: [350, 350, 340, 0], position: [10, 20, 5, 0] },
    gcode_move: { position: [10, 20, 5, 0], gcode_position: [10, 20, 3, 0] },
    mmu: { operation: '', action: 'Idle' },
    'gcode_macro _MMU_PARK': { saved_pos: false },
  }
  assert.equal(liveToolhead({}), null)
  assert.deepEqual(liveToolhead(objects), {
    limits: { min: [0, 0, 0], max: [350, 350, 340] },
    head: [10, 20, 5],
    origin: [0, 0, 2],
    macros: { _MMU_PARK: { saved_pos: false } },
    operation: '',
    active: false,
  })
  const moving = liveToolhead({
    ...objects,
    motion_report: { live_position: [11, 20, 5, 0] },
    mmu: { operation: 'toolchange', action: 'Idle' },
  })
  assert.deepEqual([moving.head, moving.operation, moving.active], [[11, 20, 5], 'toolchange', true])
})

test('the trail is laid while an operation is under way, kept after it and begun again by the next', () => {
  let trail = trailStep(NO_TRAIL, [0, 0, 0], false)
  trail = trailStep(trail, [5, 0, 0], true)
  trail = trailStep(trail, [5, 0, 0], true)
  trail = trailStep(trail, [5, 5, 0], true)
  assert.deepEqual(trail.path, [
    { from: [0, 0, 0], to: [5, 0, 0] },
    { from: [5, 0, 0], to: [5, 5, 0] },
  ])
  trail = trailStep(trail, [9, 9, 0], false)
  assert.equal(trail.path.length, 2)
  assert.deepEqual(trailStep(trail, [9, 9, 1], true).path, [{ from: [9, 9, 0], to: [9, 9, 1] }])
})

test('names keep their size on a narrower chart, down to a half-width panel, and are given the room', () => {
  // The room right of the strip is what the longest name there needs
  const zMarks = [{ label: 'Cutter', z: 12.5 }],
    room = nameRoom(zMarks)
  assert.ok(
    nameRoom() < room && room < 56 && nameRoom([{ label: 'A name far too long to be given room for', z: 1 }]) === 56,
  )
  // The park height comes and goes, so the chart is no wider with it than without
  assert.equal(nameRoom([{ label: 'Park', z: 15 }]), nameRoom())
  const size = (width) =>
    (5 * textScale(width, 0, null, room) * width) /
    Number(
      toolheadMapChart({
        limits: { min: [0, 0, 0], max: [200, 200, 200] },
        zMarks,
        text: textScale(width, 0, null, room),
      }).viewBox.split(' ')[2],
    )
  assert.equal(textScale(692), 1)
  assert.ok(Math.abs(size(692) - 10) < 0.01 && Math.abs(size(560) - 10) < 0.01 && Math.abs(size(460) - 10) < 0.01)
  assert.ok(size(300) < 7)
  // Held to a short box, the chart is narrower than its room, and the names are sized for that
  assert.equal(textScale(692, 350, { min: [0, 0, 0], max: [200, 200, 200] }), textScale((350 * 346) / 254))
})

test('where the toolhead is reads under the plate, level with the strip caption', () => {
  const { markup } = toolheadMapChart({ limits: { min: [0, 0, 0], max: [200, 200, 200] }, head: [1, 2, 3] })
  const y = /data-part="thm-caption"[^>]* y="([\d.]+)"/.exec(markup)[1]
  assert.match(
    markup,
    new RegExp(`data-part="thm-position" x="125" y="${y}" text-anchor="middle">X 1.0  Y 2.0  Z 3.0<`),
  )
  assert.doesNotMatch(toolheadMapChart({ limits: { min: [0, 0, 0], max: [200, 200, 200] } }).markup, /thm-position/)
})

test('while the position is saved the panel says what the toolhead parked for and how far the filament is drawn back', () => {
  const park = { saved_pos: true, saved_xyz: [120, 80, 12.4] }
  assert.equal(parkStatus({ _MMU_PARK: { ...park, saved_pos: false } }, 'toolchange', 2), '')
  assert.equal(parkStatus({ _MMU_PARK: park }, 'toolchange', 2), 'Parked for toolchange · retracted 2 mm')
  // A recording does not hold the operation
  assert.equal(parkStatus({ _MMU_PARK: park }), 'Parked')
  assert.equal(
    keyPositions({ _MMU_PARK: park }).find((marker) => marker.id === 'saved').label,
    'Saved position · Z 12.4',
  )
})
