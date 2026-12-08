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
import { DEFAULT_LAYOUT } from '../core/layout.js'
import { useSettings } from './settings'
import { useUi } from './ui'

const panel = (id: string, name: string, startCollapsed = false) => ({
  panel: id,
  name,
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
  const toolhead = ui.register(panel('toolhead-movement', 'Toolhead movement', true)).entry
  const trace = ui.register(panel('trace', 'Movement trace')).entry
  await nextTick()
  expect([ui.half('toolhead-movement'), ui.half('trace')]).toEqual([true, true])
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([false, false]) // Open, since one of them was
  ui.toggle(trace)
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([true, true])
  expect(useSettings().values.collapsed).toEqual({ 'Toolhead movement': true, 'Movement trace': true })
})

test('a half panel with nothing beside it has the whole row', async () => {
  const ui = useUi()
  const toolhead = ui.register(panel('toolhead-movement', 'Toolhead movement', true)).entry
  const trace = ui.register(panel('trace', 'Movement trace')).entry
  toolhead.present = false
  await nextTick()
  expect(ui.half('trace')).toBe(false)
  ui.toggle(trace)
  expect([ui.collapsed(toolhead), ui.collapsed(trace)]).toEqual([true, true])
  expect(useSettings().values.collapsed).toEqual({ 'Movement trace': true })
})
