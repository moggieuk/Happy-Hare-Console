/*
 * Happy Hare Console
 * Scene fixture
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Draws a step of a recorded fixture with the real scene, into a stand-in for the page that keeps the
 *       markup
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import fs from 'node:fs'
import { createStore } from '../core/store.js'
import { TelemetryReplay } from '../core/telemetry.ts'
import { visibleSteps } from '../core/steps.ts'
import { viewModel } from '../core/view-model.js'
import { playbackFrame, duration } from '../core/playback-timing.ts'

export const SETTINGS = {
  spoolSpacing: 25,
  spoolAngle: 77,
  spoolStyle: 'cardboard-windowed',
  spoolRealism: true,
  unitLogos: true,
  unitNames: true,
  toolNumbers: true,
  dark: true,
  width: 850,
  reducedMotion: false,
  heatingPreview: false,
  previewGateCount: 0,
  nozzleDiameter: 0.4,
}

// What the scene sets on the nodes it finds once its markup is in the page
function fakeNode(set) {
  return {
    setAttribute(name, value) {
      set[name] = String(value)
    },
  }
}
function fakePage() {
  const page = { markup: '', viewBox: null, filament: {} }
  const host = {
    addEventListener() {},
    setAttribute(name, value) {
      if (name === 'viewBox') page.viewBox = value
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    append() {},
    replaceChildren() {
      page.markup = ''
    },
    set innerHTML(markup) {
      page.markup = markup
    },
    get innerHTML() {
      return page.markup
    },
  }
  globalThis.document = {
    activeElement: null,
    addEventListener() {},
    getElementById: (id) => (id === 'filament' ? fakeNode(page.filament) : null),
  }
  return { page, host }
}

export function recordedStore(fixture) {
  const records = JSON.parse(fs.readFileSync(new URL(`../fixtures/${fixture}.json`, import.meta.url)))
  const replay = new TelemetryReplay()
  replay.accept(records)
  return createStore({
    viewMode: 'playback',
    offline: true,
    live: false,
    paused: true,
    sourceReplay: replay,
    sourceRecords: records,
    rawEvents: replay.events,
    events: visibleSteps(replay.events),
    session: replay.session,
  })
}

// The scene as drawn for one step: the markup, and what is set on it afterwards. `midway` draws the step half played
export async function drawnStep(store, cursor, { settings = SETTINGS, midway = false } = {}) {
  const { page, host } = fakePage()
  const { createScene } = await import('./scene.js')
  const scene = createScene(host, { now: () => 0, requestFrame() {}, rackHeld: () => false, rackMoved() {} })
  const event = store.events[cursor]
  if (midway) {
    const ms = duration(event, 1, 1),
      frame = playbackFrame(event, ms / 2, ms, event.before?.mmu_gripped)
    Object.assign(store, {
      live: true,
      paused: false,
      played: store.events[cursor - 1]?.seq ?? 0,
      displayed: frame.state,
      playing: { event, start: 0, selectionGrip: event.before?.mmu_gripped, fraction: frame.fraction },
    })
  } else Object.assign(store, { live: false, paused: true, playing: null, displayed: null, cursor })
  const { warnings, unitSensors } = scene.render(viewModel(store, { now: 0 }), { ...SETTINGS, ...settings })
  return { markup: page.markup, viewBox: page.viewBox, filament: page.filament, warnings, unitSensors }
}
