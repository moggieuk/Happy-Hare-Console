/*
 * Happy Hare Console
 * Tests: spool-library
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for spool-library.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  libraryEntries,
  locatorLines,
  libraryTooltip,
  spoolLibraryMarkup,
  spoolsQuery,
  LIBRARY_VIEW_ANGLE,
  rackLayout,
  filterEntries,
  colorIsNear,
  COLORS,
} from './spool-library.ts'
import { renderSpool } from '../scene/spool.ts'

const spool = (id, extra = {}, over = {}) => ({
  id,
  filament: {
    name: 'PETG Matte',
    material: 'PETG',
    vendor: { name: 'eSun' },
    color_hex: '36AD79FF',
    settings_extruder_temp: 240,
  },
  remaining_weight: 250,
  initial_weight: 1000,
  extra,
  ...over,
})
const units = [
  { display_name: 'ERCF-0', gates: [0, 1, 2, 3] },
  { display_name: 'BoxTurtle-1', gates: [4, 5, 6, 7] },
]
const options = { style: 'cardboard-windowed', realism: false }

test('the library lists every spool in id order with its colour, how full it is and its caption', () => {
  const entries = libraryEntries(
    [spool(12), spool(3, {}, { filament: { material: 'ABS', multi_color_hexes: 'AA0000,00BB00' } })],
    { gateSpoolIds: [], units, hostname: 'mmu-sim' },
  )
  assert.deepEqual(
    entries.map((e) => [e.id, e.color, e.percent, e.material, e.place]),
    [
      [3, 'aa0000', 25, 'ABS', null],
      [12, '36ad79', 25, 'PETG', null],
    ],
  )
  assert.match(
    libraryTooltip(entries[1]),
    /Spool ID: 12\nMaterial: PETG\nFilament: PETG Matte\nVendor: eSun\nColor: #36ad79\nTemperature: 240 °C\nWeight: 250 of 1000 g \(25%\)/,
  )
  assert.deepEqual(spoolsQuery, {
    request_method: 'GET',
    path: '/v1/spool',
    query: 'sort=id:asc',
    use_v2_response: true,
  })
})

test("a spool in one of this printer's gates is an empty place located by unit and gate, whatever Spoolman says", () => {
  const [entry] = libraryEntries([spool(12, { printer_name: '"voron-24"', mmu_gate_map: '1' })], {
    gateSpoolIds: [-1, -1, -1, -1, -1, 12],
    units,
    hostname: 'mmu-sim',
  })
  assert.deepEqual(entry.place, { here: true, stored: false, printer: 'mmu-sim', unit: 'BoxTurtle-1', gate: 5 })
  // The printer is not the MMU unit: the badge names both
  assert.deepEqual(locatorLines(entry.place), ['mmu-sim', 'BoxTurtle-1', 'Gate 5'])
  assert.match(libraryTooltip(entry), /In mmu-sim, BoxTurtle-1, gate 5 \(stored locally only\)$/)
  // Spoolman has it too once it names this printer and this gate
  const [known] = libraryEntries([spool(12, { printer_name: '"mmu-sim"', mmu_gate_map: '5' })], {
    gateSpoolIds: [-1, -1, -1, -1, -1, 12],
    units,
    hostname: 'mmu-sim',
  })
  assert.equal(known.place.stored, true)
  assert.match(libraryTooltip(known), /In mmu-sim, BoxTurtle-1, gate 5$/)
})

test("a spool Spoolman places in another printer's MMU is an empty place located by that printer", () => {
  const at = (extra) => libraryEntries([spool(7, extra)], { gateSpoolIds: [], units, hostname: 'mmu-sim' })[0].place
  assert.deepEqual(at({ printer_name: '"voron-24"', mmu_gate_map: '5' }), {
    here: false,
    stored: true,
    printer: 'voron-24',
    gate: 5,
  })
  assert.deepEqual(locatorLines(at({ printer_name: '"voron-24"', mmu_gate_map: '5' })), ['voron-24', 'Gate 5'])
  // This printer's own record is not believed over its gate map, and one with no gate or no printer is on the wall
  assert.equal(at({ printer_name: '"mmu-sim"', mmu_gate_map: '2' }), null)
  assert.equal(at({ printer_name: '"voron-24"', mmu_gate_map: '-1' }), null)
  assert.equal(at({ printer_name: '""', mmu_gate_map: '3' }), null)
})

test('a spool with nothing recorded still has a place on the wall', () => {
  const [entry] = libraryEntries(
    [
      {
        id: 4,
        filament: null,
        extra: { printer_name: 'not json', mmu_gate_map: 'x' },
        remaining_weight: null,
        initial_weight: null,
      },
    ],
    { gateSpoolIds: [], units, hostname: 'mmu-sim' },
  )
  assert.deepEqual([entry.color, entry.percent, entry.material, entry.place], ['808182', null, '', null])
  assert.match(libraryTooltip(entry), /Weight: unavailable/)
  // The filament's own weight stands in for a spool with no initial weight
  assert.equal(
    libraryEntries([spool(5, {}, { initial_weight: null, filament: { weight: 500 } })], { gateSpoolIds: [], units })[0]
      .percent,
    50,
  )
})

test('the wall has a cell for each spool: a spool on the shelf, or a dimmed one under a badge that locates it', () => {
  const entries = libraryEntries([spool(1), spool(2), spool(3, { printer_name: '"voron-24"', mmu_gate_map: '5' })], {
    gateSpoolIds: [2],
    units,
    hostname: 'mmu-sim',
  })
  const markup = spoolLibraryMarkup(entries, options)
  assert.equal(markup.match(/<figure /g).length, 3)
  assert.deepEqual(
    [...markup.matchAll(/data-spool-id="(\d+)"/g)].map((m) => m[1]),
    ['1', '2', '3'],
  )
  const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  const cells = markup.split('<figure ').slice(1)
  assert.match(cells[0], /data-part="spool-fill-label"/)
  // The shelf's label: the spool's id, and its material on a line of its own
  assert.match(
    cells[0],
    /<figcaption><span class="library-id">#1<\/span><span class="library-material">PETG<\/span><\/figcaption>/,
  )
  for (const cell of cells.slice(1)) {
    // The spool it is, drawn dim and without its percentage, under a badge saying where it has gone
    assert.match(cell, /^class="library-spool library-away[ "]/)
    assert.match(cell, /spool-face/)
    assert.doesNotMatch(cell, /spool-fill-label/)
  }
  assert.match(cells[1], /class="library-locator"><span>mmu-sim<\/span><span>ERCF-0<\/span><span>Gate 0<\/span>/)
  assert.match(cells[2], /class="library-locator"><span>voron-24<\/span><span>Gate 5<\/span>/)
  // Only one that another printer holds is marked as not to be moved from here
  assert.deepEqual(
    cells.map((cell) => /library-elsewhere/.test(cell)),
    [false, false, true],
  )
  // and only one whose place Spoolman does not have as known to this printer alone
  assert.deepEqual(
    cells.map((cell) => /library-local/.test(cell)),
    [false, true, false],
  )
})

test("the wall is seen from 77 degrees, whatever angle the scene's spools are set to", () => {
  assert.equal(LIBRARY_VIEW_ANGLE, (77 * Math.PI) / 180)
  const entries = libraryEntries([spool(1)], { gateSpoolIds: [], units })
  const drawn = renderSpool({
    idPrefix: 'library-1',
    style: 'cardboard-windowed',
    color: '36ad79',
    fillPercent: 25,
    showFillPercent: true,
    viewAngle: LIBRARY_VIEW_ANGLE,
    shadowStyle: 'crisp',
    windingLines: false,
    tag: false,
  })
  assert.ok(spoolLibraryMarkup(entries, { ...options, viewAngle: (20 * Math.PI) / 180 }).includes(drawn))
})

test("a spool stands on its shelf: its cell ends at the spool's foot", () => {
  const markup = spoolLibraryMarkup(libraryEntries([spool(1)], { gateSpoolIds: [], units }), options)
  const [, , , , height] = markup.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/).map(Number)
  assert.equal(Number(markup.match(/viewBox="-?[\d.]+ (-?[\d.]+)/)[1]) + height, 17)
})

test('a full-width wall holds sixteen spools to a shelf; narrower it holds fewer, down to ten, and then draws them smaller', () => {
  const full = rackLayout(900, 900)
  assert.deepEqual([full.unit, full.perRow], [2.5, 16])
  // Narrower: the same size, fewer to a shelf
  assert.deepEqual(
    [900, 800, 700, 600, 563].map((width) => [rackLayout(width, 900).unit, rackLayout(width, 900).perRow]),
    [
      [2.5, 16],
      [2.5, 14],
      [2.5, 12],
      [2.5, 10],
      [2.5, 10],
    ],
  )
  // Narrower than ten of them: ten, drawn to fit
  const narrow = rackLayout(450, 900)
  assert.deepEqual([narrow.unit, narrow.perRow], [2, 10])
  assert.ok(narrow.perRow * 22.5 * narrow.unit <= 450)
  // Wider than the page usually allows: the same size, and more to a shelf
  assert.deepEqual(rackLayout(1800, 900), { unit: 2.5, perRow: 32 })
})

test('a translucent spool keeps its alpha: wound translucent, and said so in its tooltip', () => {
  const [entry] = libraryEntries([spool(1, {}, { filament: { material: 'PETG', color_hex: '36AD7980' } })], {
    gateSpoolIds: [],
    units,
  })
  assert.deepEqual([entry.color, entry.alpha], ['36ad79', '80'])
  assert.match(libraryTooltip(entry), /Color: #36ad7980/)
  assert.match(spoolLibraryMarkup([entry], options), /fill="#36ad7980"/)
  assert.equal(libraryEntries([spool(2)], { gateSpoolIds: [], units })[0].alpha, 'ff')
})

test('a filament with no colour is the default grey, and translucent', () => {
  const [entry] = libraryEntries([{ id: 4, filament: { material: 'PLA' }, extra: {} }], { gateSpoolIds: [], units })
  assert.deepEqual([entry.color, entry.alpha, entry.colored], ['808182', 'e3', false])
})

test('the text filter finds spools by material, filament name or vendor, every word of it', () => {
  const entries = libraryEntries(
    [
      spool(1),
      spool(
        2,
        {},
        { filament: { material: 'ABS', name: 'ABS Basic', vendor: { name: 'Polymaker' }, color_hex: 'ff0000' } },
      ),
      spool(
        3,
        {},
        { filament: { material: 'PETG', name: 'PETG Silk', vendor: { name: 'Polymaker' }, color_hex: '0000ff' } },
      ),
    ],
    { gateSpoolIds: [], units },
  )
  const ids = (filter) => filterEntries(entries, filter).map((entry) => entry.id)
  assert.deepEqual(ids({}), [1, 2, 3])
  assert.deepEqual(ids({ text: 'petg' }), [1, 3])
  assert.deepEqual(ids({ text: 'polymaker' }), [2, 3])
  assert.deepEqual(ids({ text: '  Silk  poly ' }), [3])
  assert.deepEqual(ids({ text: 'nylon' }), [])
  assert.deepEqual(ids({ text: 'petg', color: 'Blue' }), [3])
})

test('the colour filter takes a spool whose colour is near any shade of the name, and names overlap', () => {
  assert.ok(['Red', 'Gray'].every((color) => COLORS.some(({ id }) => id === color)))
  const near = (hex, name) => colorIsNear(hex, name)
  for (const [hex, name] of [
    ['ff0000', 'Red'],
    ['8b0000', 'Red'],
    ['d62828', 'Red'],
    ['90ee90', 'Green'],
    ['006400', 'Green'],
    ['1e90ff', 'Blue'],
    ['000080', 'Blue'],
    ['101010', 'Black'],
    ['f8f8f8', 'White'],
    ['808182', 'Gray'],
    ['ffa500', 'Orange'],
    ['ffd700', 'Yellow'],
    ['ff69b4', 'Pink'],
    ['8a2be2', 'Purple'],
    ['8b4513', 'Brown'],
    ['008080', 'Teal'],
  ])
    assert.ok(near(hex, name), `${hex} should be ${name}`)
  for (const [hex, name] of [
    ['ff0000', 'Blue'],
    ['00ff00', 'Red'],
    ['000000', 'White'],
    ['ffffff', 'Black'],
    ['0000ff', 'Yellow'],
  ])
    assert.ok(!near(hex, name), `${hex} should not be ${name}`)
  // A colour between two names is found under both
  assert.ok(near('ff5a1f', 'Red') && near('ff5a1f', 'Orange'))
  assert.ok(near('20b2aa', 'Teal') && near('20b2aa', 'Green'))
  assert.equal(near('ff0000', ''), true) // No colour chosen
  assert.equal(near('ff0000', 'Mauve-ish'), false)
})

test('a spool has a tag when Spoolman has an RFID for it, in its extra field or as a tag of its own', () => {
  const spools = [
    spool(1),
    spool(2, { rfid_tag: '"04A1B2C3D4E5F6"' }),
    spool(3, { rfid_tag: '""' }),
    spool(4, {}, { tags: [{ uid: '04AA' }] }),
    spool(5, { rfid_tag: '04BB' }),
  ]
  const entries = libraryEntries(spools, { gateSpoolIds: [], units })
  assert.deepEqual(
    entries.map((entry) => entry.tagged),
    [false, true, false, true, true],
  )
  // The tooltip ends with the RFIDs
  assert.match(libraryTooltip(entries[1]), /\nRFID: 04A1B2C3D4E5F6$/)
  assert.match(
    libraryTooltip(
      libraryEntries([spool(6, { rfid_tag: '04BB' }, { tags: [{ uid: '04AA' }] })], { gateSpoolIds: [], units })[0],
    ),
    /\nRFID: 04AA, 04BB$/,
  )
  assert.doesNotMatch(libraryTooltip(entries[0]), /RFID/)
  // Only a tagged spool is drawn with the target; the others have their window back
  const cells = spoolLibraryMarkup(entries, options).split('<figure ').slice(1)
  assert.deepEqual(
    cells.map((cell) => /spool-rotation-dot/.test(cell)),
    [false, true, false, true, true],
  )
})

test('a spool whose id is not a whole number is left out', () => {
  const entries = libraryEntries([spool(1), spool('"><b>')], { gateSpoolIds: [], units })
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [1],
  )
})
