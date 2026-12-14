/*
 * Happy Hare Console
 * Tests: ui
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for ui.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { beforeEach, expect, test } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { DEFAULT_LAYOUT } from '../core/layout.ts'
import { useSettings } from './settings'
import { useUi } from './ui'

const panel = (id: string, startCollapsed = false) => ({
  panel: id,
  id,
  startCollapsed,
  present: true,
  drawer: false,
})

beforeEach(() => {
  setActivePinia(createPinia())
  const settings = useSettings()
  settings.set('layout', DEFAULT_LAYOUT)
  settings.set('collapsed', {})
})

test('two half panels share a row, and are opened and shut together', async () => {
  const ui = useUi()
  const toolhead = ui.register(panel('toolhead-movement', true)).entry
  const trace = ui.register(panel('trace')).entry
  await nextTick()
  expect([ui.half('toolhead-movement'), ui.half('trace')]).toEqual([true, true])
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([false, false]) // Open, since one of them was
  ui.toggle(trace)
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([true, true])
  expect(useSettings().values.collapsed).toEqual({ 'toolhead-movement': true, trace: true })
})

test('a half panel with nothing beside it has the whole row', async () => {
  const ui = useUi()
  const toolhead = ui.register(panel('toolhead-movement', true)).entry
  const trace = ui.register(panel('trace')).entry
  toolhead.present = false
  await nextTick()
  expect(ui.half('trace')).toBe(false)
  ui.toggle(trace)
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([true, true])
  expect(useSettings().values.collapsed).toEqual({ trace: true })
})

test("a height given to one of two panels in a row is the other's too, until the usual layout is set", async () => {
  const ui = useUi()
  ui.register(panel('toolhead-movement'))
  ui.register(panel('trace'))
  ui.register(panel('console'))
  await nextTick()
  expect(ui.height('trace')).toBe(null)
  ui.resize('trace', 480)
  expect([ui.height('toolhead-movement'), ui.height('trace'), ui.height('console')]).toEqual([480, 480, null])
  expect(useSettings().values.layout).toEqual(DEFAULT_LAYOUT) // Not saved while it is dragged
  ui.setHeight('trace', 520)
  expect([ui.height('toolhead-movement'), ui.height('trace')]).toEqual([520, 520])
  expect(
    useSettings()
      .values.layout.main.filter((tile) => tile.height)
      .map((tile) => tile.id),
  ).toEqual(['toolhead-movement', 'trace'])
  ui.setLayout(DEFAULT_LAYOUT)
  expect([ui.height('toolhead-movement'), ui.height('trace')]).toEqual([null, null])
})
