/*
 * Happy Hare Console
 * Tests: commands
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for commands.ts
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
import { createCommands } from './commands.ts'

test('a command sent from the console takes a paused telemetry view back to the stream; the Live view has none to follow', () => {
  const calls = []
  const store = createStore({ viewMode: 'playback', socket: { readyState: 1 } })
  const { send } = createCommands(store, {
    rpc: async (method, params) => {
      calls.push(params.script)
    },
    history: { add: (script) => calls.push('kept ' + script) },
    followLive: () => calls.push('follow'),
    page: { sending: (script) => calls.push('sending ' + script), failed: () => {}, draw: () => calls.push('draw') },
  })
  send('MMU_UNLOAD')
  assert.deepEqual(calls, ['follow', 'sending MMU_UNLOAD', 'MMU_UNLOAD', 'kept MMU_UNLOAD', 'draw'])
  calls.length = 0
  store.viewMode = 'live'
  send('MMU_HOME')
  assert.ok(!calls.includes('follow'))
})
