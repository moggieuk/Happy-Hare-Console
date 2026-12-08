/*
 * Happy Hare Console
 * Tests: connection
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for connection.ts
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
import { createTransport } from './transport.ts'
import { createConnection } from './connection.ts'

test('a message that cannot be read is passed over, and the next one is heard', () => {
  const store = createStore({ connectionUrl: 'http://printer.local/' })
  const heard = []
  const socket = { readyState: 1, send() {}, close() {} }
  const page = { connecting() {}, opened() {}, closed() {}, notified: (method) => heard.push(method) }
  createConnection(store, createTransport(store), { settings: {}, page, socket: () => socket }).connect()
  socket.onmessage({ data: '{"method": "notify_gcode' })
  socket.onmessage({ data: '{"method": "notify_gcode_response", "params": ["ok"]}' })
  assert.deepEqual(heard, ['notify_gcode_response'])
})
