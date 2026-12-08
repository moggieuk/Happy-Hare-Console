/*
 * Happy Hare Console
 * Tests: ConsolePanel
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for ConsolePanel.vue
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import ConsolePanel from './ConsolePanel.vue'
import { useConsoleLog } from '../stores/consoleLog'
import { useSettings } from '../stores/settings'

test('host actions are drawn only while they are asked for', async () => {
  const pinia = createPinia()
  const wrapper = mount(ConsolePanel, { global: { plugins: [pinia] } })
  useConsoleLog(pinia).line('// Loaded\n// action:prompt_begin Happy Hare Pause Notice\n// action:paused')
  await wrapper.vm.$nextTick()
  expect(wrapper.findAll('#mini-console > div').length).toBe(1)
  await wrapper.get('#show-actions').setValue(true)
  expect(useSettings(pinia).values.showActions).toBe(true)
  expect(wrapper.findAll('#mini-console > .console-action').length).toBe(2)
  await wrapper.get('#show-actions').setValue(false)
  expect(wrapper.findAll('#mini-console > div').length).toBe(1)
  wrapper.unmount()
})
