/*
 * Happy Hare Console
 * Tests: alerts
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for alerts.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAlerts } from './alerts.ts'

const page = () => {
  const nodes = {},
    pending = []
  const node = () => ({ hidden: true, leaving: false, order: 0, text: '' })
  const $ = (id) => (nodes[id] ||= node())
  const clock = { t: 0 }
  const run = () => {
    for (let i = 0, n = pending.length; i < n; i++) {
      const fn = pending[i]
      pending[i] = null
      fn?.()
    }
  } // One round of timers
  return {
    $,
    nodes,
    pending,
    clock,
    run,
    show: createAlerts($, {
      later: (fn) => pending.push(fn) - 1,
      cancel: (i) => {
        if (i !== undefined) pending[i] = null
      },
      now: () => clock.t,
    }),
  }
}
test('the newest box to appear goes above the others, and a box already showing keeps its place', () => {
  const { show, $ } = page()
  show('a', 'first')
  show('b', 'second')
  assert.ok($('b').order < $('a').order)
  const placed = $('a').order
  show('a', 'first, updated')
  assert.equal($('a').order, placed)
  assert.equal($('a').text, 'first, updated')
})
test('a box that no longer applies stays to be read, then fades, and comes back on top if it applies again', () => {
  const { show, $, clock, run } = page()
  show('a', 'one')
  clock.t = 3000
  show('b', 'two')
  show('a', '')
  assert.equal($('a').hidden, false)
  assert.equal($('a').leaving, false) // Seen for 3s of its 10
  assert.equal($('a').text, 'one')
  run()
  assert.ok($('a').leaving)
  run()
  assert.equal($('a').hidden, true)
  clock.t = 30000
  show('a', 'again')
  assert.ok($('a').order < $('b').order)
  show('b', '')
  assert.ok($('b').leaving) // It had its time already
  show('b', 'still')
  run()
  assert.equal($('b').hidden, false)
  assert.equal($('b').leaving, false)
})
test('a third box sends a lingering one off at once, and a box told not to linger goes straight away', () => {
  const { show, $, clock, run } = page()
  show('a', 'one')
  show('b', 'two')
  show('a', '')
  assert.equal($('a').leaving, false)
  clock.t = 1000
  show('c', 'three')
  assert.ok($('a').leaving)
  assert.equal($('b').leaving, false)
  show('c', '', { linger: false })
  assert.ok($('c').leaving)
  run()
  assert.equal($('c').hidden, true)
})
