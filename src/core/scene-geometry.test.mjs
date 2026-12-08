/*
 * Happy Hare Console
 * Tests: scene-geometry
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for scene-geometry.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneLayout } from './scene-geometry.ts'
import { recordedStore, SETTINGS } from '../scene/scene-fixture.mjs'

test('the scene layout maps a filament position to a distance along the tube and back, for either kind of selector', () => {
  for (const fixture of ['boxturtle-eject', 'ercf-vvd']) {
    const state = recordedStore(fixture).events[0].state,
      layout = sceneLayout(state, SETTINGS)
    assert.equal(Boolean(layout.virtual), fixture === 'boxturtle-eject')
    assert.equal(Boolean(layout.lane), fixture !== 'boxturtle-eject')
    assert.deepEqual(layout.displayGates, layout.unitGates)
    const positions = [-50, 0, 100, layout.sensorEntry, layout.entry, (layout.entry + layout.end) / 2, layout.end]
    const distances = positions.map(layout.pathDistance)
    assert.deepEqual(
      distances,
      [...distances].sort((a, b) => a - b),
    )
    assert.ok(Math.abs(distances.at(-1) - layout.length) < 1e-6)
    for (const position of [100, (layout.entry + layout.end) / 2])
      assert.ok(Math.abs(layout.tipAtPathDistance(layout.pathDistance(position)) - position) < 0.01)
    assert.equal(sceneLayout(state, { ...SETTINGS, previewGateCount: 3 }).displayGates.length, 3)
  }
})
