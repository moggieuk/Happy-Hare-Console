/*
 * Happy Hare Console
 * Scene drawing test
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The scene's Vue components draw every step of the recorded fixtures as they did: the same nodes, with the
 *       same attributes and text, in the same order. A part that is pressed opens its menu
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
import { SCENE_MENU } from './keys.ts'
import type { MenuSubject } from './keys.ts'
import { createSceneModel } from '../model/scene.ts'
import type { Drawing } from '../model/scene.ts'
import type { Settings, View } from '../model/context.ts'
import { SETTINGS } from '../scene-fixture.mjs'
import { BYPASS } from '../../core/bypass.ts'
import { createStore } from '../../core/store.ts'
import { TelemetryReplay } from '../../core/telemetry.ts'
import type { TelemetryRecord } from '../../core/types.ts'
import { visibleSteps } from '../../core/steps.ts'
import { viewModel } from '../../core/view-model.ts'
import { playbackFrame, duration } from '../../core/playback-timing.ts'

const FIXTURES = ['emu', 'ercf-vvd', 'boxturtle-eject', 'ercf-eject', 'qidi-plus4-per-gate']
const VARIATIONS: Record<string, Partial<Settings>> = {
  bare: { unitLogos: false, unitNames: false, toolNumbers: false },
  narrow: { width: 500, spoolSpacing: 40, spoolAngle: 70 },
  gates: { previewGateCount: 12 },
}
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

// A change that is meant to alter the drawing rewrites what is held of it: npx vitest run -u
// The digest of a drawing: what is held of each, in fixtures/scene-golden
function digest(drawn: unknown) {
  let high = 0xdeadbeef,
    low = 0x41c6ce57
  for (const character of JSON.stringify(drawn)) {
    const code = character.codePointAt(0)!
    high = Math.imul(high ^ code, 2654435761)
    low = Math.imul(low ^ code, 1597334677)
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909)
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909)
  return (high >>> 0).toString(16).padStart(8, '0') + (low >>> 0).toString(16).padStart(8, '0')
}
const held = (fixture: string) => `../../fixtures/scene-golden/${fixture}.json`
const written = (digests: Record<string, string>) => JSON.stringify(digests, null, 1) + '\n'

// The scene in a page of its own <svg>, kept from one drawing to the next as the page keeps it
function scene(menu: (subject: MenuSubject, event: MouseEvent) => void = () => {}) {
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
  app.provide(SCENE_MENU, menu)
  const page = document.body.appendChild(document.createElement('div'))
  app.mount(page)
  return {
    page,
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
// One view drawn by a scene that is then taken away
async function once(view: View, settings: Settings) {
  const drawer = scene()
  const drawn = await drawer.draw(view, settings)
  drawer.remove()
  return drawn
}

for (const fixture of FIXTURES)
  test(`${fixture} is drawn as it was`, { timeout: 600_000 }, async () => {
    const store = await recordedStore(fixture),
      count = store.events.length,
      digests: Record<string, string> = {}
    for (let step = 0; step < count; step++) {
      digests[`${step}`] = digest(await once(show(store, step, false), SETTINGS))
      if (step) digests[`${step} midway`] = digest(await once(show(store, step, true), SETTINGS))
    }
    for (const [name, settings] of Object.entries(VARIATIONS))
      digests[`${count >> 1} ${name}`] = digest(
        await once(show(store, count >> 1, false), { ...SETTINGS, ...settings }),
      )
    // The page keeps one scene and redraws it: forward through every step and the middle of it, then back again
    const kept = scene()
    for (let step = 0; step < count; step++) {
      if (step) digests[`then ${step} midway`] = digest(await kept.draw(show(store, step, true), SETTINGS))
      digests[`then ${step}`] = digest(await kept.draw(show(store, step, false), SETTINGS))
    }
    for (let step = count - 1; step >= 0; step--)
      digests[`back to ${step}`] = digest(await kept.draw(show(store, step, false), SETTINGS))
    kept.remove()
    await expect(written(digests)).toMatchFileSnapshot(held(fixture))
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
        cutters: [
          ...(s.cutters as Loose[]).filter((cutter) => cutter.kind !== 'mmu'),
          { kind: 'mmu', position: 30, blade_pos: 12, cut_length: 10 },
        ],
        mmu_cutter_pressed: true,
        mmu_offcut: { length: 15, color: 'ff8800', tip_shape: 'cone', hair_length: 5 },
      })
    },
    ['mmu-cut-section', 'mmu-offcut', 'mmu-offcut-tip', 'blade-dimension', 'cut-length-dimension'],
  ],
  [
    'ercf-vvd',
    "what the toolhead's cut is expected to leave",
    ({ s }) => {
      const configuration = s.configuration as { parameters: Loose[]; macros: Loose }
      configuration.parameters[0].form_tip_macro = '_MMU_CUT_TIP'
      Object.assign(configuration.macros, {
        'macro:_MMU_CUT_TIP_VARS:blade_pos': 37.5,
        'macro:_MMU_CUT_TIP_VARS:retract_length': 32.5,
        'macro:_MMU_CUT_TIP_VARS:pushback_length': 15,
      })
    },
    ['cut-pushback-arrow', 'cut-fragment-span'],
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
  [
    'emu',
    'filament at the gate of a used up spool',
    ({ s }) => {
      ;(s.spool_percentages as number[])[1] = 0
      ;(s.gate_status as number[])[1] = 1
    },
    ['spool-low-warning'],
  ],
]

test('what the recordings do not hold is drawn as it was', { timeout: 600_000 }, async () => {
  const digests: Record<string, string> = {},
    missing: string[] = []
  for (const [fixture, name, change, shows, changed] of EXTRAS) {
    const store = await recordedStore(fixture)
    const view = show(store, store.events.length >> 1, false)
    change({ view: view as Loose, s: view.state as unknown as Loose, units: (view.unitInfo ?? []) as Loose[] })
    const drawn = await once(view, { ...SETTINGS, ...changed })
    const markup = drawn.drawn.join('\n')
    missing.push(...shows.filter((part) => !markup.includes(part)).map((part) => `${name}: no ${part}`))
    digests[name] = digest(drawn)
  }
  expect(missing).toEqual([])
  await expect(written(digests)).toMatchFileSnapshot(held('extras'))
})

test("the extruder sensor's name moves out of the way of a toolhead blade beside it", async () => {
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  const s = view.state as unknown as { cutters: Loose[]; sensors: Record<string, { position: number }> }
  const sensor = Object.keys(s.sensors).find((name) => name.split(':').at(-1) === 'extruder')!
  const anchor = async (position: number) => {
    s.cutters = [{ kind: 'toolhead', position, before_extruder: true }]
    const drawer = scene(() => {})
    await drawer.draw(view, SETTINGS)
    return drawer.page.querySelector(`[data-sensor="${sensor}"] text`)!.getAttribute('text-anchor')
  }
  expect(await anchor(s.sensors[sensor].position + 2)).toBe('end')
  expect(await anchor(s.sensors[sensor].position + 40)).toBe('start')
})

test("the encoder's offset from a gate's exit sensor is drawn left of the sensor's name", async () => {
  const store = await recordedStore('boxturtle-eject')
  const view = show(store, 0, false)
  const s = view.state as unknown as { encoder_reference: Loose; devices: Loose }
  Object.assign(s.encoder_reference, { endstop: 'mmu_exit', offset: 14 })
  s.devices['unit0:encoder'] = s.devices['unit2:encoder']
  const drawer = scene(() => {})
  // Wide enough apart that the first gate's sensors are where the dimension would otherwise be
  await drawer.draw(view, { ...SETTINGS, spoolSpacing: 54 })
  const name = [...drawer.page.querySelectorAll('[data-sensor*="mmu_exit_"] text')].find((text) => text.textContent)!
  const arrow = drawer.page.querySelector('#encoder-offset path')!.getAttribute('d')!
  const reach = Math.max(...[...arrow.matchAll(/[MHL](-?[\d.]+)/g)].map((match) => Number(match[1])))
  expect(name.getAttribute('text-anchor')).toBe('end')
  expect(reach).toBeLessThan(Number(name.getAttribute('x')) - name.textContent!.length * 4)
  drawer.remove()
})

test("a cut fragment's length stops above the heater block and points at the fragment from there", async () => {
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  const drawer = scene(() => {})
  const state = view.state as unknown as Loose & { layout: { nozzle: number } }
  const label = async (start: number) => {
    state.retained_segment = { start, end: start + 10, color: 'ff0000' }
    await drawer.draw(view, SETTINGS)
    return {
      y: Number(drawer.page.querySelector('#cut-fragment-length')!.getAttribute('y')),
      pointer: drawer.page.querySelector('#cut-fragment-pointer')?.getAttribute('d'),
    }
  }
  const above = await label(state.layout.nozzle - 90),
    below = await label(state.layout.nozzle - 20)
  expect(above.pointer).toBeUndefined()
  expect(above.y).toBeLessThan(369)
  expect(below.y).toBe(369)
  expect(Number(below.pointer!.split(' ').at(-1))).toBeGreaterThan(375)
  drawer.remove()
})

test("the toolhead's name is beside the hot end, on two lines when it is long, and absent when there is none", async () => {
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  const drawer = scene(() => {})
  const lines = async (name: string) => {
    ;(view.state as unknown as Loose).toolhead_name = name
    await drawer.draw(view, SETTINGS)
    return [...drawer.page.querySelectorAll('#toolhead-name tspan')].map((line) => line.textContent)
  }
  expect(await lines('')).toEqual([])
  expect(await lines('Jabberwocky')).toEqual(['Jabberwocky'])
  expect(await lines('Stealthburner Clockwork2 Revo Voron')).toEqual(['Stealthburner', 'Clockwork2 Revo Voron'])
  drawer.remove()
})

test("the Bowden's heading has beneath it the maximum an uncalibrated one is homed over, and the excess filament", async () => {
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  Object.assign(view, { offline: false, connected: true, running: false })
  const state = view.state as unknown as { unit: string; units: string[]; gate: number } & {
    bowden_unabsorbed_mm: number
    configuration: {
      calibration: Record<string, { bowden_lengths: Record<number, number> }>
      parameters: Record<number, Loose>
    }
  }
  state.configuration.parameters[state.units.indexOf(state.unit)].bowden_homing_max = 2000
  const drawer = scene(() => {})
  const label = async (length: number, excess: number) => {
    state.configuration.calibration[state.unit].bowden_lengths[state.gate] = length
    state.bowden_unabsorbed_mm = excess
    await drawer.draw(view, SETTINGS)
    const heading = drawer.page.querySelector('#bowden-length')!
    return {
      heading: heading.textContent!.trim(),
      top: Number(heading.querySelector('tspan')!.getAttribute('y')),
      notes: [...drawer.page.querySelectorAll('#bowden-max tspan, #bowden-excess tspan')].map((line) => ({
        text: line.textContent,
        y: Number(line.getAttribute('y')),
      })),
    }
  }
  const calibrated = await label(550, 0)
  expect(calibrated.heading).toBe('Bowden · 550mm')
  expect(calibrated.notes).toEqual([])
  const uncalibrated = await label(-1, 1384)
  expect(uncalibrated.heading).toBe('Bowden · Uncalibrated')
  expect(uncalibrated.top).toBe(calibrated.top)
  expect(uncalibrated.notes.map((note) => note.text)).toEqual([
    'Using max 2000mm',
    'Excess filament',
    'compression · +1384.0mm',
  ])
  // Each line is under the one before it, and all of them under the heading
  const heights = [uncalibrated.top, ...uncalibrated.notes.map((note) => note.y)]
  expect(heights).toEqual([...heights].sort((a, b) => a - b))
  expect(new Set(heights).size).toBe(heights.length)
  expect(drawer.page.querySelector('#bowden-max')!.getAttribute('data-parameter')).toBe('bowden_homing_max')
  expect(drawer.page.querySelector('#bowden-length')!.getAttribute('data-parameter')).toBe('calibrated_bowden_length')
  drawer.remove()
})

test('the nozzle keeps what it held as the incoming end closes the last hundredth of a millimeter on it', async () => {
  const store = await recordedStore('ercf-vvd')
  const loaded = store.events.findIndex((event) => event.state.filament_pos === 10)
  const view = show(store, loaded, false)
  const s = view.state as unknown as Loose & { tips: number[]; gate: number; layout: { nozzle: number } }
  const funnel = (short: number) => {
    Object.assign(s, { nozzle_fill_fraction: 0, nozzle_fill_from: '112233' })
    s.tips[s.gate] = s.layout.nozzle - short
    return createSceneModel(HOOKS).render(view, SETTINGS).nozzle.funnel
  }
  expect(funnel(0.005)).toBe(funnel(0))
})

test("the mark on the encoder's wheel is larger and green while the encoder's sensor is triggered", async () => {
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  const sensor = (view.state as unknown as { sensors: Record<string, { state: boolean | null }> }).sensors[
    'unit0:encoder'
  ]
  const mark = async (state: boolean) => {
    sensor.state = state
    const drawer = scene(() => {})
    await drawer.draw(view, SETTINGS)
    const dot = drawer.page.querySelector('[data-part="encoder-mark"]')!
    drawer.remove()
    return [dot.getAttribute('r'), dot.getAttribute('fill')]
  }
  expect(await mark(true)).toEqual(['3', '#399b64'])
  expect(await mark(false)).toEqual(['2', '#9d8e52'])
})

test('the bypass badge reads in capitals and has no border, though it keeps the size a border gives', async () => {
  const store = await recordedStore('ercf-vvd')
  const drawer = scene(() => {})
  await drawer.draw(show(store, 0, false), SETTINGS)
  const bypass = drawer.page.querySelector('[data-part="gate-status-pill"][data-bypass]')!
  const gate = drawer.page.querySelector('[data-part="gate-status-pill"]:not([data-bypass])')!
  expect(bypass.querySelector('text')!.textContent).toBe('BYPASS')
  expect(bypass.querySelector('rect')!.getAttribute('stroke')).toBe('transparent')
  expect(bypass.querySelector('rect')!.getAttribute('stroke-width')).toBe(
    gate.querySelector('rect')!.getAttribute('stroke-width'),
  )
  drawer.remove()
})

test("a filament fed in by hand and waiting at its entry sensor has its tip on its end, not at the gate's park", async () => {
  const store = await recordedStore('boxturtle-eject')
  const view = show(store, 0, false)
  const state = view.state as unknown as { fed_in_gates: number[]; gate_status: number[]; tip_shapes: string[] }
  state.tip_shapes = state.gate_status.map(() => 'cone')
  const drawn = () =>
    createSceneModel(HOOKS)
      .render(view, SETTINGS)
      .branches.filter((branch) => branch.tip)
  // The cone's first point is a corner of its base, which sits on the end of the filament below it, a few px either way
  const gap = ({ parked, tip }: ReturnType<typeof drawn>[number]) =>
    Math.abs(Number(/^M\S+ (\S+)/.exec(tip!.cone)![1]) - parked!.bottom)
  const parked = drawn()
  expect(parked.length).toBeGreaterThan(0)
  const reach = parked[0].parked!.bottom
  expect(gap(parked[0])).toBeLessThan(6)
  state.fed_in_gates = [parked[0].gate]
  const fed = drawn().find((branch) => branch.gate === parked[0].gate)!
  // It ends lower down, at the entry sensor, and its tip is there with it
  expect(fed.parked!.bottom).toBeGreaterThan(reach + 20)
  expect(gap(fed)).toBeLessThan(6)
})

test('a unit with an encoder on each gate has a wheel on every branch, below the shared exit', async () => {
  const store = await recordedStore('qidi-plus4-per-gate')
  const drawer = scene(() => {})
  await drawer.draw(show(store, 0, false), SETTINGS)
  const wheels = [...drawer.page.querySelectorAll('[data-part="encoder-wheel"] > circle[r="11"]')]
  expect(wheels.map((wheel) => wheel.parentElement!.getAttribute('data-gate'))).toEqual(['0', '1', '2', '3'])
  const shared = drawer.page.querySelector('[data-sensor$=":mmu_shared_exit"] circle')!
  for (const wheel of wheels)
    expect(Number(wheel.getAttribute('cy'))).toBeGreaterThan(Number(shared.getAttribute('cy')))
})

test('a gate, a scanner and a reader that is clicked opens its menu', async () => {
  const opened: MenuSubject[] = []
  const store = await recordedStore('ercf-vvd')
  const view = show(store, 0, false)
  const units = (view.unitInfo ?? []) as Loose[],
    td1 = (view.state as unknown as Loose).td1 as { devices: string[] }
  units[0].nfcReader = 'nfc0'
  td1.devices = td1.devices.map(() => 'TD1-A')
  const drawer = scene((subject) => opened.push(subject))
  await drawer.draw(view, SETTINGS)
  const click = (selector: string) => {
    const element = drawer.page.querySelector<SVGElement>(selector)!
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    return Number(element.dataset.gate)
  }
  const pill = click('[data-part="gate-status-pill"]:not([data-bypass])')
  click('[data-part="espooler"][data-bypass]')
  const scanner = click('[data-part="td1"]')
  click('[data-part="nfc-reader"]')
  drawer.remove()
  expect(opened).toEqual([pill, BYPASS, { gate: scanner }, { nfc: 0 }])
})
