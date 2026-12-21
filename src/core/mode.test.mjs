/*
 * Happy Hare Console
 * Tests: mode
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for mode
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import { createStore } from './store.ts'
import assert from 'node:assert/strict'
import { createFrameLoop } from './frame.ts'
import { createTransport, RpcError } from './transport.ts'
import { createConnection } from './connection.ts'
import { createSession } from './session.ts'
import { createEditor } from './editor-control.ts'
import { createStatusView } from './status-view.ts'
import {
  detectConnection,
  hasMmuConfig,
  versionProblem,
  versionAtLeast,
  simulatorApi,
  realtimeSpeed,
  realtimeStop,
  stopFactor,
  savedRealtime,
} from './simulator.ts'
import { connectionControls } from './telemetry-stream.ts'
// A source identified and its view started, as the real modules do it. What was asked of it, in order
async function connection(kind, chosen = false, mode = 'live', offline = false, components = []) {
  const calls = []
  const store = createStore({
    connectionGeneration: 1,
    modeChosen: chosen,
    viewMode: mode,
    setup: null,
    offline,
    socket: { readyState: 1 },
  })
  const rpc = async (method) => {
    if (method === 'server.info') return { components }
    if (method === 'printer.objects.list') return { objects: ['mmu_machine', 'mmu'] }
    if (method === 'printer.objects.query')
      return {
        status: {
          mmu_machine: { happy_hare_version: '99.0.0' },
          mmu: {},
          configfile: { settings: {} },
          save_variables: { variables: {} },
        },
      }
    if (method === 'printer.objects.subscribe') {
      calls.push('subscribe')
      return { status: {}, eventtime: 0 }
    }
    if (kind !== 'simulator') throw Error(`Method not found: ${method}`)
    return { units: [] }
  }
  const session = createSession(store, {
    rpc,
    now: () => 0,
    stream: { active: false, start: async () => calls.push('telemetry'), stop: async () => {} },
    page: { status: () => {}, leaving: () => {}, viewChanged: (mode) => calls.push(mode), showStreamStatus: () => {} },
  })
  await createConnection(
    store,
    { rpc },
    {
      settings: { connect: async () => {} },
      page: {
        identified: async (probe) => {
          store.setup = probe
        },
        start: session.begin,
      },
    },
  ).identify()
  return calls
}
test('simulator and a printer with telemetry default to the stream, a printer without it to subscriptions', async () => {
  assert.deepEqual(await connection('simulator'), ['playback', 'subscribe', 'telemetry'])
  assert.deepEqual(await connection('live_machine'), ['subscribe'])
  assert.deepEqual(await connection('live_machine', false, 'live', false, ['mmu_telemetry']), [
    'playback',
    'subscribe',
    'telemetry',
  ])
  assert.deepEqual(await connection('live_machine', true, 'live', false, ['mmu_telemetry']), ['subscribe'])
})
test('the connection panel shows what the source in use allows', () => {
  const show = (o) =>
    connectionControls({
      connected: true,
      offline: false,
      viewMode: 'playback',
      telemetryAvailable: true,
      records: 0,
      ...o,
    })
  const printer = show({ kind: 'live_machine', telemetryAvailable: false, viewMode: 'live' })
  assert.deepEqual(
    [printer.sourceRow, printer.telemetryOption, printer.hint, printer.save, printer.simulator],
    [true, false, true, false, false],
  )
  const stream = show({ kind: 'live_machine' })
  assert.deepEqual([stream.telemetryOption, stream.hint, stream.save, stream.saveEnabled], [true, false, true, false])
  assert.equal(show({ kind: 'live_machine', records: 3 }).saveEnabled, true)
  const sim = show({ kind: 'simulator' })
  assert.deepEqual([sim.sourceRow, sim.simulator, sim.save], [true, true, true])
  const file = show({ kind: 'simulator', offline: true, records: 5 })
  assert.deepEqual([file.sourceRow, file.simulator, file.save, file.saveEnabled], [false, false, true, true])
  const unknown = show({ kind: undefined })
  assert.deepEqual([unknown.sourceRow, unknown.save, unknown.simulator], [false, false, false])
})
test('reconnect preserves explicitly selected live or playback mode, and status is subscribed to in both', async () => {
  assert.deepEqual(await connection('simulator', true, 'live'), ['subscribe'])
  assert.deepEqual(await connection('simulator', true, 'playback'), ['subscribe', 'telemetry'])
  assert.deepEqual(await connection('live_machine', true, 'playback'), ['subscribe', 'telemetry'])
})

test('an uploaded folder is a configuration only when it holds mmu.cfg', () => {
  assert.equal(hasMmuConfig(['cfg/mmu/base/mmu.cfg', 'cfg/printer.cfg']), true)
  assert.equal(hasMmuConfig(['mmu.cfg']), true)
  assert.equal(hasMmuConfig(['cfg/mmu/base/mmu_hardware.cfg', 'cfg/printer.cfg']), false)
})

test('a source older than the required Happy Hare, or without it, is a problem; one that cannot answer is not', async () => {
  const source =
    (version, objects = ['mmu_machine']) =>
    async (method) =>
      method === 'printer.objects.list' ? { objects } : { status: { mmu_machine: { happy_hare_version: version } } }
  assert.equal(await versionProblem(source('4.3.0')), null)
  assert.equal(await versionProblem(source('4.10.1')), null)
  assert.match(await versionProblem(source('4.2.0')), /This is Happy Hare 4\.2\.0\. The Console needs 4\.3\.0 or later/)
  assert.match(await versionProblem(source(null, ['mmu'])), /Happy Hare was not found/)
  assert.equal(
    await versionProblem(async () => {
      throw Error('Klippy Disconnected')
    }),
    null,
  )
  assert.equal(versionAtLeast('5.0', '4.3.0'), true)
  assert.equal(versionAtLeast('4.3', '4.3.0'), true)
  assert.equal(versionAtLeast('3.99.9', '4.3.0'), false)
})

test('reconnect leaves loaded recordings offline', async () => {
  assert.deepEqual(await connection('simulator', true, 'playback', true), [])
  assert.deepEqual(await connection('live_machine', true, 'playback', true), [])
})

test('a failed simulator probe is a live machine and nothing else calls sim.* afterwards', async () => {
  const methods = []
  const live = await detectConnection(async (method) => {
    methods.push(method)
    throw Error('Method not found')
  }, 2)
  assert.equal(live.connection_kind, 'live_machine')
  assert.deepEqual(methods, ['sim.console.setup'])
  const sim = await detectConnection(async (method, params) => ({ units: [], unit: params.unit }), 1)
  assert.equal(sim.connection_kind, 'simulator')
  assert.equal(sim.unit, 1)
})

test('a simulator too busy to answer the probe in time is asked again, not taken for a printer', async () => {
  let calls = 0
  const sim = await detectConnection(async () => {
    if (++calls < 3) throw new RpcError('sim.console.setup timed out', 'timeout')
    return { units: [] }
  })
  assert.equal(sim.connection_kind, 'simulator')
  assert.equal(calls, 3)
})

test('jumping to the end of a status capture shows the latest state at once, as the telemetry view does', () => {
  const shown = { tip: 1 },
    latest = { tip: 9 }
  const store = createStore({ replay: { follow() {} }, displayed: shown, liveTarget: latest })
  const view = createStatusView(
    { capture() {}, clear() {}, timeline() {}, show() {} },
    { store, now: () => 0, redraw: () => {} },
  )
  view.follow()
  assert.equal(store.liveFrom, latest)
  view.follow(true)
  assert.equal(store.liveFrom, shown) // A step played off the end carries on from it
})

test('a status capture played to its end goes back to the printer from its last state, not the frame before it', () => {
  const partway = { drop: 0.9 },
    last = { drop: 0 },
    from = []
  const store = createStore({
    viewMode: 'live',
    displayed: partway,
    replay: {
      following: false,
      frame() {
        this.following = true
        return last
      },
    },
  })
  createFrameLoop(store, {
    now: () => 0,
    scene: { advanceSpools: () => false, returnRackWhenIdle: () => {} },
    indicate: () => {},
    followStatus: () => from.push(store.displayed),
    render: () => {},
  }).frame()
  assert.deepEqual(from, [last])
})

test('the simulator is given the realtime factor that was chosen and a sensor its state', () => {
  const calls = []
  const api = simulatorApi((method, params) => calls.push([method, params]))
  api.realtime(0.5)
  api.sensor('unit0:gate', { triggered: true })
  assert.deepEqual(calls, [
    ['sim.console.realtime', { factor: 0.5 }],
    ['sim.console.sensor', { name: 'unit0:gate', triggered: true }],
  ])
})

test('the speed slider is even steps, from real time through x10 to instant', () => {
  assert.deepEqual([0, 1, 4, 9, 10].map(stopFactor), [1, 0.5, 0.2, 0.1, 0])
  assert.deepEqual([1, 0.5, 0.2, 0.1, 0].map(realtimeStop), [0, 1, 4, 9, 10])
  assert.deepEqual([0.1, 1 / 3, 0.5, 1].map(realtimeSpeed), [10, 3, 2, 1])
  // A simulator started faster than the slider goes is shown as it is, at the fastest stop
  assert.deepEqual([realtimeSpeed(0.02), realtimeStop(0.02)], [50, 9])
})

test('only a source that has no simulator methods is a printer: a simulator that fails the probe is asked again', async () => {
  // A unit left selected from another profile: the simulator is asked for its first
  const units = []
  const stale = await detectConnection(async (method, params) => {
    units.push(params.unit)
    if (params.unit !== 0) throw Error('Unknown MMU unit')
    return { units: ['unit0'] }
  }, 1)
  assert.equal(stale.connection_kind, 'simulator')
  assert.deepEqual(units, [1, 0])
  // A simulator that fails for a moment
  let calls = 0
  const sim = await detectConnection(
    async () => {
      if (++calls < 3) throw Error('AttributeError: mmu')
      return { units: [] }
    },
    0,
    async () => {},
  )
  assert.equal(sim.connection_kind, 'simulator')
  assert.equal(calls, 3)
  // One that never recovers is not asked for ever
  calls = 0
  const broken = await detectConnection(
    async () => {
      calls++
      throw Error('AttributeError: mmu')
    },
    0,
    async () => {},
  )
  assert.equal(broken.connection_kind, 'live_machine')
  assert.equal(calls, 5)
  // A connection that has gone is not asked again: whatever is concluded is discarded with it
  calls = 0
  await detectConnection(
    async () => {
      calls++
      throw new RpcError('Console disconnected', 'disconnected')
    },
    0,
    async () => {},
  )
  assert.equal(calls, 1)
})

test('a reconnect behind a loaded recording leaves what it was loaded with', () => {
  const sockets = [],
    objects = { mmu_machine: { num_units: 1 } },
    liveState = { loaded: true },
    target = { homing: 'gate', espoolers: { 0: 'rewind' } }
  const store = createStore({
    connectionGeneration: 0,
    connectionUrl: 'http://printer/',
    offline: true,
    viewMode: 'live',
    unitObjects: objects,
    liveState,
    liveTarget: target,
  })
  createConnection(store, createTransport(store), {
    page: { connecting: () => {}, opened: () => {}, closed: () => {} },
    socket: () => sockets[sockets.push({}) - 1],
  }).connect()
  sockets[0].onopen()
  sockets[0].onclose()
  clearTimeout(store.reconnectTimer)
  const c = { store }
  assert.equal(c.store.unitObjects, objects)
  assert.equal(c.store.liveState, liveState)
  assert.deepEqual(target, { homing: 'gate', espoolers: { 0: 'rewind' } })
})
test('a change of view overtaken by another while its stream stops changes nothing', async () => {
  let stopped
  const store = createStore({
    viewGeneration: 0,
    subscriptionGeneration: 0,
    offline: false,
    socket: { readyState: 0 },
    events: [],
  })
  const session = createSession(store, {
    stream: {
      active: true,
      stop: () =>
        new Promise((resolve) => {
          stopped ||= resolve
          if (stopped !== resolve) resolve()
        }),
    },
    page: { leaving: () => {}, viewChanged: () => {} },
  })
  const first = session.changeView('playback')
  await session.changeView('live')
  stopped()
  await first
  assert.equal(store.viewMode, 'live')
})
test('a status subscription replaced while a reply was awaited asks for nothing more', async () => {
  const calls = []
  const store = createStore({ subscriptionGeneration: 0 })
  await createSession(store, {
    rpc: async (method) => {
      calls.push(method)
      store.subscriptionGeneration++
      return { objects: [] }
    },
  }).subscribe()
  assert.deepEqual(calls, ['printer.objects.list'])
})
test('only the latest simulator setup reply is used', async () => {
  const replies = []
  const setup = (profile) => ({ profile, units: [], profiles: [], parameters: [] })
  const store = createStore({ offline: false, setup: null })
  const editor = createEditor(
    { shown() {}, listed() {} },
    { store, sim: { setup: () => new Promise((resolve) => replies.push(resolve)) } },
  )
  {
    const first = editor.refresh(),
      second = editor.refresh()
    replies[1](setup('new'))
    await second
    replies[0](setup('old'))
    await first
  }
  assert.equal(store.setup.profile, 'new')
})

test('a simulator connected to is asked for the saved speed only where it runs at another', () => {
  assert.deepEqual([savedRealtime(0.1, 1), savedRealtime(0, 1), savedRealtime(1, 0.02)], [0.1, 0, 1])
  assert.deepEqual([savedRealtime(0.1, 0.1), savedRealtime(1, undefined), savedRealtime(-1, 0.5)], [null, null, null])
})
