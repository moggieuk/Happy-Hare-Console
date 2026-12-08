/*
 * Happy Hare Console
 * Scene drawing test
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The scene's Vue components draw every step of the recorded fixtures as scene.js does: the same nodes, with
 *       the same attributes and text, in the same order
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test } from 'vitest'
import { createApp, h, nextTick, shallowRef } from 'vue'
import SceneDrawing from './SceneDrawing.vue'
import { createSceneModel } from '../model/scene.ts'
import type { Drawing } from '../model/scene.ts'
import type { Settings, View } from '../model/context.ts'
import { createScene } from '../scene.js'
import { SETTINGS } from '../scene-fixture.mjs'
import { createStore } from '../../core/store.ts'
import { TelemetryReplay } from '../../core/telemetry.ts'
import type { TelemetryRecord } from '../../core/types.ts'
import { visibleSteps } from '../../core/steps.ts'
import { viewModel } from '../../core/view-model.ts'
import { playbackFrame, duration } from '../../core/playback-timing.ts'

const FIXTURES = ['emu', 'ercf-vvd', 'boxturtle-eject', 'ercf-eject']
const VARIATIONS: Record<string, Partial<Settings>> = {
  bare: { unitLogos: false, unitNames: false, toolNumbers: false },
  narrow: { width: 500, spoolSpacing: 40, spoolAngle: 70 },
  heating: { heatingPreview: true },
  gates: { previewGateCount: 12 },
  nozzle: { nozzleDiameter: 0.8 },
}
const SVG = 'http://www.w3.org/2000/svg'
const HOOKS = { now: () => 0, requestFrame() {}, rackHeld: () => false, rackMoved() {} }

// jsdom lays nothing out: every label measures the same
Object.assign(SVGElement.prototype, {
  getBBox: () => ({ x: 600, y: 40, width: 120, height: 12 }),
  getComputedTextLength: () => 64,
})
globalThis.matchMedia = (() => ({ matches: false })) as unknown as typeof matchMedia

// One line a node, in document order: comments and the space between nodes are not part of the drawing
const number = (text: string) => text.replace(/-?\d+\.\d{4,}/g, (digits) => String(Number(Number(digits).toFixed(3))))
function lines(node: Element, depth = 0, out: string[] = []) {
  const attributes = [...node.attributes]
    .map(({ name, value }) => `${name}="${number(name === 'style' ? value.replace(/[\s;]/g, '') : value)}"`)
    .sort()
  // jsdom's parser does not know every SVG element's capitals
  out.push(`${' '.repeat(depth)}<${node.tagName.toLowerCase()} ${attributes.join(' ')}>`)
  for (const child of node.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) lines(child as Element, depth + 1, out)
    else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
      out.push(`${' '.repeat(depth + 1)}${number(child.textContent.trim())}`)
  }
  return out
}

const RECORDINGS = import.meta.glob<{ default: TelemetryRecord[] }>('../../fixtures/*.json')
async function recordedStore(fixture: string) {
  const records = (await RECORDINGS[`../../fixtures/${fixture}.json`]()).default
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
type Store = Awaited<ReturnType<typeof recordedStore>>
function show(store: Store, cursor: number, midway: boolean) {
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
  return viewModel(store, { now: 0 }) as View
}

// Each renderer in a page of its own <svg>, kept from one drawing to the next as the page keeps it
function classicScene() {
  const host = document.body.appendChild(document.createElementNS(SVG, 'svg'))
  const scene = createScene(host, HOOKS)
  return {
    draw(view: View, settings: Settings) {
      const result = scene.render(view, settings)
      return { drawn: lines(host), result }
    },
    remove: () => host.remove(),
  }
}
function componentScene() {
  const model = createSceneModel(HOOKS)
  const drawing = shallowRef<Drawing | null>(null)
  const app = createApp({
    render: () =>
      h(
        'svg',
        { viewBox: drawing.value?.viewBox },
        drawing.value ? [h(SceneDrawing, { drawing: drawing.value, renderers: model.spoolRenderers })] : [],
      ),
  })
  const page = document.body.appendChild(document.createElement('div'))
  app.mount(page)
  return {
    async draw(view: View, settings: Settings) {
      const drawn = (drawing.value = model.render(view, settings))
      // The labels are measured once they are in the page, and placed in the drawing after it
      await nextTick()
      await nextTick()
      return {
        drawn: lines(page.firstElementChild!),
        result: { warnings: drawn.warnings, unitSensors: drawn.unitSensors },
      }
    },
    remove() {
      app.unmount()
      page.remove()
    },
  }
}
type Scene = ReturnType<typeof classicScene> | ReturnType<typeof componentScene>
// One view drawn by a scene that is then taken away
async function once(scene: Scene, view: View, settings: Settings) {
  const drawn = await scene.draw(view, settings)
  scene.remove()
  return drawn
}

// The two drawings of one view, and where they first differ: null where they are the same
async function compared(make: () => View, settings: Settings) {
  return difference(await once(classicScene(), make(), settings), await once(componentScene(), make(), settings))
}
type Drawn = Awaited<ReturnType<Scene['draw']>>
function difference(before: Drawn, after: Drawn) {
  const at = before.drawn.findIndex((line, index) => line !== after.drawn[index])
  const same =
    at < 0 &&
    before.drawn.length === after.drawn.length &&
    JSON.stringify(before.result) === JSON.stringify(after.result)
  return {
    before,
    after,
    difference: same ? null : `line ${at}\n  scene.js   ${before.drawn[at]}\n  components ${after.drawn[at]}`,
  }
}
for (const fixture of FIXTURES)
  test(`the components draw ${fixture} as scene.js does`, { timeout: 600_000 }, async () => {
    const store = await recordedStore(fixture),
      count = store.events.length,
      differing: string[] = []
    const cases: [string, number, boolean, Partial<Settings>][] = []
    for (let step = 0; step < count; step++) {
      cases.push([`${step}`, step, false, {}])
      if (step) cases.push([`${step} midway`, step, true, {}])
    }
    for (const [name, settings] of Object.entries(VARIATIONS))
      cases.push([`${count >> 1} ${name}`, count >> 1, false, settings])
    for (const [name, step, midway, changed] of cases) {
      const result = await compared(() => show(store, step, midway), { ...SETTINGS, ...changed })
      if (!result.difference) continue
      differing.push(`${name}: ${result.difference}`)
    }
    expect(differing.slice(0, 5).join('\n'), `${differing.length} of ${cases.length} drawings differ`).toBe('')
  })

// The page keeps one scene and redraws it: the components are patched from each drawing to the next
for (const fixture of FIXTURES)
  test(`the components follow ${fixture} from step to step as scene.js does`, { timeout: 600_000 }, async () => {
    const store = await recordedStore(fixture),
      differing: string[] = []
    const classic = classicScene(),
      components = componentScene()
    const steps = store.events.map((_, step) => step)
    // Forward through every step and the middle of it, then back again
    const order = [
      ...steps.flatMap((step) => (step ? [[step, true] as const, [step, false] as const] : [[step, false] as const])),
      ...steps.reverse().map((step) => [step, false] as const),
    ]
    for (const [step, midway] of order) {
      const found = difference(
        classic.draw(show(store, step, midway), SETTINGS),
        await components.draw(show(store, step, midway), SETTINGS),
      ).difference
      if (found) differing.push(`${step}${midway ? ' midway' : ''}: ${found}`)
    }
    classic.remove()
    components.remove()
    expect(differing.slice(0, 5).join('\n'), `${differing.length} of ${order.length} drawings differ`).toBe('')
  })

// What the recordings do not hold, put into one of their steps. Each names what it must bring into the drawing
type Loose = Record<string, unknown>
interface Parts {
  view: Loose
  s: Loose
  units: Loose[]
}
const TAG = { unit: 0, uid: '04A1B2C3', deep_read: true }
const EXTRAS: [fixture: string, name: string, change: (parts: Parts) => void, shows: string[], Partial<Settings>?][] = [
  [
    'ercf-vvd',
    'links to the editor',
    ({ view }) => Object.assign(view, { offline: false, connected: true, running: false }),
    ['editable-dimension', 'scene-link'],
  ],
  [
    'ercf-vvd',
    'a scanner in the shared Bowden',
    ({ s }) => {
      const td1 = s.td1 as { devices: string[] }
      Object.assign(td1, { devices: td1.devices.map(() => 'TD1-A'), colors: ['ff0000'], modes: ['auto'] })
      Object.assign(s.gate_map as Loose, { td: [1.25] })
    },
    ['data-part="td1"', 'td1-td'],
  ],
  [
    'boxturtle-eject',
    'a scanner on every gate',
    ({ s }) => {
      const td1 = s.td1 as { devices: string[] }
      Object.assign(td1, { devices: td1.devices.map((_, gate) => `TD1-${gate}`), modes: ['disabled'] })
      Object.assign(s.gate_map as Loose, { td: td1.devices.map(() => 1.25) })
    },
    ['data-part="td1"', 'td1-none'],
  ],
  [
    'ercf-vvd',
    'a tag held by the shared reader',
    ({ view, s, units }) => {
      units[0].nfcReader = 'nfc0'
      view.clock = { now: 1018, running: true }
      s.nfc = {
        pending: TAG,
        spool_id: 7,
        deadline: 1030,
        timeout: 20,
        readers: [{ unit: 0, shared: { present: true, uid: TAG.uid } }],
        td1: { td: 1.5, color: '00ff00' },
        driver: 'nfc',
      }
    },
    ['nfc-reader-countdown', 'nfc-reader-pulse', 'td1-waiting', 'nfc-reader-detail'],
  ],
  ['ercf-vvd', 'an idle shared reader', ({ units }) => (units[0].nfcReader = 'nfc0'), ['data-part="nfc-reader"']],
  ['ercf-vvd', 'an off-path scanner', ({ units }) => (units[0].td1Device = 'TD1-X'), ['data-part="td1-reader"']],
  [
    'ercf-vvd',
    'a spool waiting for the next gate',
    ({ view, s }) => {
      view.clock = { now: 1018, running: true }
      s.nfc = { spool_id: 5, deadline: 1021, timeout: 20, readers: null, td1: null, driver: null }
    },
    ['data-part="next-spool"', 'nfc-reader-time'],
  ],
  [
    'ercf-vvd',
    'a cutter at the MMU, pressed',
    ({ s }) => {
      Object.assign(s, {
        // The state is the step's own, changed once for each drawing
        cutters: [
          ...(s.cutters as Loose[]).filter((cutter) => cutter.kind !== 'mmu'),
          { kind: 'mmu', position: 30, blade_pos: 12 },
        ],
        mmu_cutter_pressed: true,
        mmu_offcut: { length: 15, color: 'ff8800', tip_shape: 'cone', hair_length: 5 },
      })
    },
    ['mmu-cut-section', 'mmu-offcut', 'mmu-offcut-tip', 'blade-dimension'],
  ],
  [
    'ercf-vvd',
    'excess filament and progress along the Bowden',
    ({ s }) => Object.assign(s, { bowden_unabsorbed_mm: 14.2, bowden_progress: 40 }),
    ['bowden-excess', 'bowden-progress'],
  ],
  [
    'ercf-vvd',
    'a sensor changing',
    ({ view }) => (view.sensorPulse = { sensor: 'default:toolhead', start: -200, reverse: false }),
    ['sensor-pulse'],
  ],
  [
    'emu',
    'a buffer sensor changing',
    ({ view }) => (view.sensorPulse = { sensor: 'unit0:filament_tension', start: -200, reverse: true }),
    ['sensor-pulse'],
  ],
  [
    'ercf-vvd',
    'heated gates',
    ({ s, units }) => {
      s.has_per_gate_heaters = true
      Object.assign(units[0], {
        heating: true,
        heatingGates: [1, 2],
        heater: '45°C',
        heaterIcon: 'heater',
        temperature: '31°C',
        humidity: '12%',
        tooltip: 'Drying',
      })
    },
    ['spool-glass-divider', 'unit-heater', 'heating-glow'],
  ],
  [
    'boxturtle-eject',
    'a live view',
    ({ view, s }) => {
      view.viewMode = 'live'
      view.homing = { endstops: [Object.keys(s.sensors as Loose)[0]], triggered: false }
    },
    ['homing-sensor-ring'],
  ],
  ['ercf-vvd', 'reduced motion', () => {}, ['espooler'], { reducedMotion: true }],
]

test('the components draw what the recordings do not hold as scene.js does', { timeout: 600_000 }, async () => {
  const differing: string[] = [],
    missing: string[] = []
  for (const [fixture, name, change, shows, changed] of EXTRAS) {
    const store = await recordedStore(fixture)
    const make = () => {
      const view = show(store, store.events.length >> 1, false)
      change({ view: view as Loose, s: view.state as unknown as Loose, units: (view.unitInfo ?? []) as Loose[] })
      return view
    }
    const result = await compared(make, { ...SETTINGS, ...changed })
    const drawn = result.after.drawn.join('\n')
    missing.push(...shows.filter((part) => !drawn.includes(part)).map((part) => `${name}: no ${part}`))
    if (!result.difference) continue
    differing.push(`${name}: ${result.difference}`)
  }
  expect(missing).toEqual([])
  expect(differing.join('\n')).toBe('')
})
