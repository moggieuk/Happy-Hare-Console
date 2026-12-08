/*
 * Happy Hare Console
 * Tests: scene markup
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The scene's markup for every step of the recorded fixtures, held to what it was when the golden file was
 *       written
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A change that is meant to alter the drawing rewrites it: UPDATE_SCENE_GOLDEN=1 node --test src/scene/scene-
// golden.test.mjs SCENE_GOLDEN_DUMP=<directory> also writes each drawing there, to compare two checkouts with diff.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { recordedStore, drawnStep } from './scene-fixture.mjs'

const GOLDEN = new URL('../fixtures/scene-golden.json', import.meta.url)
const FIXTURES = ['emu', 'ercf-vvd', 'boxturtle-eject', 'ercf-eject']
// Each drawn at one step of every fixture, on top of the usual settings
const VARIATIONS = {
  bare: { unitLogos: false, unitNames: false, toolNumbers: false },
  narrow: { width: 500, spoolSpacing: 40, spoolAngle: 70 },
  heating: { heatingPreview: true },
  gates: { previewGateCount: 12 },
  nozzle: { nozzleDiameter: 0.8 },
}
// Long fractions are cut short, so the last digits of a sum do not decide the result
const digest = (drawn) =>
  crypto
    .createHash('sha1')
    .update(JSON.stringify(drawn).replace(/-?\d+\.\d{4,}/g, (number) => String(Number(Number(number).toFixed(3)))))
    .digest('hex')
    .slice(0, 12)

async function drawings(fixture) {
  const store = recordedStore(fixture),
    drawn = {},
    count = store.events.length
  for (let step = 0; step < count; step++) {
    drawn[step] = await drawnStep(store, step)
    if (step) drawn[`${step} midway`] = await drawnStep(store, step, { midway: true })
  }
  for (const [name, settings] of Object.entries(VARIATIONS))
    drawn[`${count >> 1} ${name}`] = await drawnStep(store, count >> 1, { settings })
  return drawn
}

test('the scene draws every step of the recorded fixtures as it did', async () => {
  const golden = fs.existsSync(GOLDEN) ? JSON.parse(fs.readFileSync(GOLDEN)) : {},
    now = {},
    changed = []
  for (const fixture of FIXTURES) {
    now[fixture] = {}
    for (const [key, drawn] of Object.entries(await drawings(fixture))) {
      now[fixture][key] = digest(drawn)
      if (now[fixture][key] !== golden[fixture]?.[key]) changed.push(`${fixture} ${key}`)
      if (process.env.SCENE_GOLDEN_DUMP)
        fs.writeFileSync(
          `${process.env.SCENE_GOLDEN_DUMP}/${fixture}-${key.replace(' ', '-')}.svg`,
          drawn.markup.replaceAll('><', '>\n<'),
        )
    }
  }
  if (process.env.UPDATE_SCENE_GOLDEN) return fs.writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n')
  assert.deepEqual(changed, [], 'the scene is drawn differently: see the top of this file if that is meant')
  assert.deepEqual(Object.keys(golden), FIXTURES)
})
