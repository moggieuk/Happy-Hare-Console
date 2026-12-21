/*
 * Happy Hare Console
 * Tests: SettingsMenu
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for SettingsMenu.vue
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
import SettingsMenu from './SettingsMenu.vue'
import { useSettings } from '../stores/settings'
import { usePage } from '../stores/page'

test('the menu opens from its button, and one speed of a pair is chosen at a time', async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  const settings = useSettings(pinia)
  expect(wrapper.get('#console-settings').isVisible()).toBe(false)
  await wrapper.get('#settings-toggle').trigger('click')
  expect(wrapper.get('#console-settings').isVisible()).toBe(true)
  expect(wrapper.get('#console-version span').text()).toBe('Development build')
  expect(wrapper.get('#console-version a').attributes('href')).toBe(
    'https://moggieuk.github.io/Happy-Hare-Doc/Happy-Hare-Console/',
  )
  expect(wrapper.find('#compress-bowden').exists()).toBe(false) // Live status is always real time
  usePage(pinia).viewMode = 'playback'
  await wrapper.vm.$nextTick()
  await wrapper.get('#compress-bowden').setValue(true)
  expect(settings.values.bowdenSpeed).toBe(4)
  await wrapper.get('#compress-bowden-2').setValue(true)
  expect(settings.values.bowdenSpeed).toBe(2)
  expect((wrapper.get('#compress-bowden').element as HTMLInputElement).checked).toBe(false)
  await wrapper.get('#compress-bowden-2').setValue(false)
  expect(settings.values.bowdenSpeed).toBe(1)
  expect(wrapper.get('#playback-speed-value').text()).toBe('') // Real time is named at the slider's end
  await wrapper.get('#playback-speed').setValue(4)
  expect(settings.values.playbackSpeed).toBe(4)
  expect(wrapper.get('#playback-speed-value').text()).toBe('x4')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await wrapper.vm.$nextTick()
  expect(wrapper.get('#console-settings').isVisible()).toBe(false)
  wrapper.unmount()
})
test('Ctrl-D brings the debug controls out in the open menu, and puts them away again', async () => {
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [createPinia()] } })
  const press = async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true }))
    await wrapper.vm.$nextTick()
  }
  expect(wrapper.find('#debug-settings').exists()).toBe(false)
  await press()
  expect(wrapper.get('#console-settings').isVisible()).toBe(true)
  expect(wrapper.get('#debug-settings').isVisible()).toBe(true)
  await wrapper.get('#slow-animation').setValue(true)
  await press()
  expect(wrapper.find('#debug-settings').exists()).toBe(false)
  await press()
  expect((wrapper.get('#slow-animation').element as HTMLInputElement).checked).toBe(false)
  wrapper.unmount()
})
