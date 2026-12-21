/*
 * Happy Hare Console
 * Tests: consoleLog
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for consoleLog.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { beforeEach, expect, test } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useConsoleLog } from './consoleLog'

beforeEach(() => setActivePinia(createPinia()))

test("an error is shown as one without Klipper's mark", () => {
  const log = useConsoleLog()
  log.line('!! Gate 3 is empty')
  expect(log.lines.map(({ kind, tail }) => [kind, tail])).toEqual([['error', 'Gate 3 is empty']])
})

test('a host action is a row of its own kind, which the check for an echoed error looks past', () => {
  const log = useConsoleLog()
  log.line('!! Gate 3 is empty\n// action:paused')
  expect(log.lines.map(({ kind }) => kind)).toEqual(['error', 'action'])
  expect(log.endsWith('Gate 3 is empty')).toBe(true)
})

test('a line is stamped with the 24 hour time to the second', () => {
  const log = useConsoleLog()
  log.line('ok')
  expect(log.lines[0].time).toMatch(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d $/)
})

test("output is shown without Klipper's comment mark, and a host action keeps it", () => {
  const log = useConsoleLog()
  log.line('// Unloading gate 0...\n//   indented\n//\n// action:paused')
  expect(log.lines.map(({ tail }) => tail)).toEqual(['Unloading gate 0...', '  indented', '', '// action:paused'])
})
