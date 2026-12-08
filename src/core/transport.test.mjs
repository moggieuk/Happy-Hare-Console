/*
 * Happy Hare Console
 * Tests: transport
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for transport.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from './store.ts'
import { createTransport, printerUrl, websocketUrl } from './transport.ts'

test('a request is settled by its own reply, and what is left is abandoned with the connection', async () => {
  const sent = []
  const store = createStore({ socket: { readyState: 1, send: (text) => sent.push(JSON.parse(text)) } })
  const { rpc, settle, abandon } = createTransport(store)
  const info = rpc('server.info'),
    script = rpc('printer.gcode.script', { script: 'MMU_HOME' })
  assert.deepEqual(
    sent.map((request) => request.method),
    ['server.info', 'printer.gcode.script'],
  )
  assert.equal(settle({ method: 'notify_gcode_response', params: ['ok'] }), false)
  assert.equal(settle({ id: sent[0].id, result: { klippy_state: 'ready' } }), true)
  assert.deepEqual(await info, { klippy_state: 'ready' })
  abandon('Connection changed')
  await assert.rejects(script, /Connection changed/)
  assert.equal(store.pending.size, 0)
  store.offline = true
  await assert.rejects(rpc('server.info'), /Select a live source/)
})

test('a printer address is completed as typed and its websocket is found from it', () => {
  assert.equal(printerUrl(' printer.local:7125 '), 'http://printer.local:7125/')
  assert.throws(() => printerUrl('ftp://printer.local'), /HTTP or WebSocket/)
  assert.equal(websocketUrl('https://printer.local/fluidd?x=1#top').href, 'wss://printer.local/websocket')
  assert.equal(websocketUrl('http://printer.local:7125/').href, 'ws://printer.local:7125/websocket')
})

test('a request that could not be sent is refused and not kept', async () => {
  const store = createStore({
    socket: {
      readyState: 1,
      send() {
        throw Error('The socket is closing')
      },
    },
  })
  await assert.rejects(createTransport(store).rpc('printer.gcode.script', { script: 'MMU_HOME' }), /closing/)
  assert.equal(store.pending.size, 0)
})
