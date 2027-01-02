/*
 * Happy Hare Console
 * Tests: telemetry-stream
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for telemetry-stream.ts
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
  TelemetryStream,
  recordControl,
  historyEnd,
  historyPending,
  streamKept,
  streamLabel,
  connectIdle,
} from './telemetry-stream.ts'
const batch = { stream_id: 'a', delivery_id: 1, records: [] }
test('accept a batch before acknowledging it; no HTTP polling', async () => {
  const calls = []
  const stream = new TelemetryStream(
    async (method, args) => {
      calls.push([method, args])
      return batch
    },
    () => {
      calls.push(['accepted'])
    },
    assert.fail,
  )
  await stream.start()
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['server.mmu.telemetry.subscribe', 'accepted', 'server.mmu.telemetry.ack'],
  )
  await stream.stop()
  assert.equal(calls.at(-1)[0], 'server.mmu.telemetry.unsubscribe')
  await stream.receive(batch)
  assert.equal(calls.length, 4)
})
test('disconnect while subscribing cannot apply a late baseline', async () => {
  let resolve
  let applied = false
  const stream = new TelemetryStream(
    () => new Promise((r) => (resolve = r)),
    () => {
      applied = true
    },
    assert.fail,
  )
  const starting = stream.start()
  await stream.stop(false)
  resolve(batch)
  await starting
  assert.equal(applied, false)
})
test('history renewal requests a fresh baseline instead of retaining unbounded records', async () => {
  let accepted = 0
  const calls = []
  const stream = new TelemetryStream(
    async (method) => {
      calls.push(method)
      return batch
    },
    () => ++accepted === 1,
    assert.fail,
  )
  await stream.start()
  assert.deepEqual(calls, [
    'server.mmu.telemetry.subscribe',
    'server.mmu.telemetry.subscribe',
    'server.mmu.telemetry.ack',
  ])
})
test('failed replay unsubscribes instead of acknowledging lost data', async () => {
  const calls = [],
    errors = []
  const stream = new TelemetryStream(
    async (method) => {
      calls.push(method)
      return batch
    },
    () => {
      throw Error('invalid')
    },
    (e) => errors.push(e.message),
  )
  await stream.start()
  assert.deepEqual(errors, ['invalid'])
  assert.deepEqual(calls, ['server.mmu.telemetry.subscribe', 'server.mmu.telemetry.unsubscribe'])
})

test('all available history is requested by default and on reconnect', async () => {
  const requests = []
  const stream = new TelemetryStream(
    async (method, args) => {
      if (method.endsWith('subscribe')) requests.push(args)
      return batch
    },
    () => {},
    assert.fail,
  )
  await stream.start()
  await stream.start('start')
  await stream.start()
  assert.deepEqual(requests, Array(3).fill({ history: 'start', sync_feedback: true }))
})
test('history renewal uses current checkpoint without replacing the user history choice', async () => {
  let accepted = 0
  const requests = []
  const stream = new TelemetryStream(
    async (method, args) => {
      if (method.endsWith('.subscribe')) requests.push(args)
      return batch
    },
    () => ++accepted === 1,
    assert.fail,
  )
  await stream.start('start')
  await stream.start()
  // Every one asks for the sync controller's updates, which are sent only to a page that does
  assert.deepEqual(
    requests.map((request) => [request.history, request.sync_feedback]),
    [
      ['start', true],
      ['current', true],
      ['start', true],
    ],
  )
})

test('the telemetry log line follows the printer stream and reflects the telemetry_mode status variable', () => {
  const base = { viewMode: 'playback', offline: false, simulator: false, connected: true, mode: 'on' }
  assert.deepEqual(recordControl(base), { visible: true, value: 'on' })
  assert.equal(recordControl({ ...base, mode: null }).value, 'off')
  for (const change of [{ viewMode: 'live' }, { offline: true }, { simulator: true }, { connected: false }])
    assert.equal(recordControl({ ...base, ...change }).visible, false, JSON.stringify(change))
})
test('a batch repeated while it is still being accepted, or after, is not replayed twice', async () => {
  const calls = []
  let accepted = 0,
    release
  const stream = new TelemetryStream(
    async (method) => {
      calls.push(method)
      return { stream_id: 'a', delivery_id: 1, records: [] }
    },
    () => {
      accepted++
      if (accepted === 2) return new Promise((r) => (release = r))
    },
    assert.fail,
  )
  await stream.start()
  const slow = { stream_id: 'a', delivery_id: 2, records: [] }
  const first = stream.receive(slow) // Accepting it takes longer than the sender waits
  await stream.receive(slow) // The repeat arrives meanwhile
  assert.equal(accepted, 2)
  release()
  await first
  await stream.receive(slow) // A repeat after it was acknowledged: the acknowledgement was lost
  assert.equal(accepted, 2)
  assert.deepEqual(calls.slice(-2), ['server.mmu.telemetry.ack', 'server.mmu.telemetry.ack'])
})
test('history sent as the stream opens ends at the last step from before it, and is complete once a later one arrives', () => {
  const events = [
    { seq: 1, time: 10 },
    { seq: 2, time: 20 },
    { seq: 3, time: 30 },
  ]
  assert.deepEqual(historyEnd(events, 25), { event: events[1], complete: true })
  assert.deepEqual(historyEnd(events, 30), { event: events[2], complete: false })
  assert.deepEqual(historyEnd(events, 5), { event: null, complete: true })
})
test('history cut short by the batch limit is waited for, not shown part-way', () => {
  assert.equal(historyPending({ more: true }, 25), true)
  assert.equal(historyPending({ more: false }, 25), false)
  assert.equal(historyPending({}, 25), false)
  assert.equal(historyPending({ more: true }, null), false) // Following the stream: a burst is played as it comes
})
test('a view switch keeps an open stream; a closed one, or a dropped connection, starts again', () => {
  assert.equal(streamKept({ subscribed: true, active: true }), true)
  assert.equal(streamKept({ subscribed: true, active: false }), false)
  assert.equal(streamKept({ subscribed: false, active: true }), false)
})
test('a stream that is caught up says it is waiting while a move it has seen start has yet to report its outcome', () => {
  const at = (extra) =>
    streamLabel({ paused: false, live: true, playing: false, behind: 0, offline: false, awaiting: false, ...extra })
  assert.equal(at({}), 'Following stream')
  assert.equal(at({ awaiting: true }), 'WAITING')
  assert.equal(at({ awaiting: true, playing: true }), 'Playing') // Still showing what came before
  assert.equal(at({ awaiting: true, behind: 2 }), 'Playing')
  assert.equal(at({ awaiting: true, paused: true }), 'Paused')
  assert.equal(at({ awaiting: true, offline: true }), 'End of recording')
})
test('Connect is idle while connected to the address in the box, until that changes or the connection goes', () => {
  const at = (extra) =>
    connectIdle({
      offline: false,
      connected: true,
      typed: 'http://127.0.0.1:7131',
      url: 'http://127.0.0.1:7131/',
      ...extra,
    })
  assert.equal(at({}), true)
  // An address forgotten from those kept can be connected to again
  assert.equal(at({ kept: ['http://127.0.0.1:7131/'] }), true)
  assert.equal(at({ kept: [] }), false)
  assert.equal(at({ typed: ' 127.0.0.1:7131 ', url: 'http://127.0.0.1:7131' }), true) // The same address, however it is written
  assert.equal(at({ typed: 'http://127.0.0.1:7125' }), false)
  assert.equal(at({ typed: 'not a url at all ::' }), false)
  assert.equal(at({ connected: false }), false)
  assert.equal(at({ offline: true }), false) // A loaded recording: Reconnect goes back to the printer
})
