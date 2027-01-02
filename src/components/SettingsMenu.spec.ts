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
import { useUi } from '../stores/ui'
import { DEFAULT_LAYOUT, moveTile } from '../core/layout.ts'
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
  // Recorded status is played at the same speed, but has no moves to shorten
  expect(wrapper.get('#telemetry-settings-divider').text()).toBe('Status playback')
  expect(wrapper.find('#playback-speed').exists()).toBe(true)
  expect(wrapper.find('#compress-bowden').exists()).toBe(false)
  usePage(pinia).viewMode = 'playback'
  await wrapper.vm.$nextTick()
  await wrapper.get('#compress-bowden').setValue(true)
  expect(settings.values.bowdenSpeed).toBe(4)
  await wrapper.get('#compress-bowden-2').setValue(true)
  expect(settings.values.bowdenSpeed).toBe(2)
  expect((wrapper.get('#compress-bowden').element as HTMLInputElement).checked).toBe(false)
  await wrapper.get('#compress-bowden-2').setValue(false)
  expect(settings.values.bowdenSpeed).toBe(1)
  expect(wrapper.get('#playback-speed-value').text()).toBe('x2')
  await wrapper.get('#playback-speed').setValue(1)
  expect(wrapper.get('#playback-speed-value').text()).toBe('') // Real time is named at the slider's end
  expect(wrapper.findAll('#playback-options .slider-ends > span').map((end) => end.classes('at'))).toEqual([
    true,
    false,
  ])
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
test('slow motion greys out the telemetry playback options, which it overrides', async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  usePage(pinia).viewMode = 'playback'
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true }))
  await wrapper.vm.$nextTick()
  const options = wrapper.get('#playback-options').element as HTMLFieldSetElement
  expect(options.disabled).toBe(false)
  await wrapper.get('#slow-animation').setValue(true)
  expect(options.disabled).toBe(true)
  expect(options.contains(wrapper.get('#playback-speed').element)).toBe(true)
  expect(options.contains(wrapper.get('#compress-purge').element)).toBe(true)
  // Stopping at each stretch of printing is the section's last choice, and is not made until it is ticked
  const pause = wrapper.get('#pause-on-printing').element as HTMLInputElement
  expect(options.lastElementChild?.contains(pause)).toBe(true)
  expect(pause.checked).toBe(false)
  wrapper.unmount()
})

test("the layout's Reset also gives the page its usual width again", async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  const settings = useSettings(pinia)
  await wrapper.get('#settings-toggle').trigger('click')
  await wrapper.get('#page-width').setValue(true)
  expect(settings.values.pageWidth).toBe('fill')
  await wrapper.get('.layout-reset').trigger('click')
  expect(settings.values.pageWidth).toBe('fixed')
  expect((wrapper.get('#page-width').element as HTMLInputElement).checked).toBe(false)
  wrapper.unmount()
})

test('an address that asks for the whole width has it whatever is set, with the choice shown and held', async () => {
  history.replaceState(null, '', '?expand=true')
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  history.replaceState(null, '', location.pathname)
  await wrapper.get('#settings-toggle').trigger('click')
  const box = wrapper.get('#page-width').element as HTMLInputElement
  expect([useSettings(pinia).values.pageWidth, box.checked, box.disabled]).toEqual(['fixed', true, true])
  expect(box.closest('label')?.classList.contains('overridden')).toBe(true)
  wrapper.unmount()
})

test("the layout's Reset folds Sensors & Components away again, and leaves the other panels as they are", async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  const settings = useSettings(pinia)
  settings.set('collapsed', { 'sensor-readout': false, trace: true })
  await wrapper.get('#settings-toggle').trigger('click')
  await wrapper.get('.layout-reset').trigger('click')
  expect(settings.values.collapsed).toEqual({ trace: true })
  wrapper.unmount()
})

test('the layout map marks the room a row has left, but not after a panel of a fixed width', async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  await wrapper.get('#settings-toggle').trigger('click')
  const ui = useUi(pinia)
  const row = (id: string) => wrapper.get(`.layout-main [data-tile="${id}"]`).element.parentElement!
  // The connection's panel after the toolhead's half leaves a sixth of the row, which no panel is drawn to take
  ui.setLayout(moveTile(DEFAULT_LAYOUT, 'connection', 2, 'main'))
  await wrapper.vm.$nextTick()
  expect(row('connection').querySelector('.layout-spare')).toBeNull()
  // Before it, the toolhead's panel ends the row and has what is left
  ui.setLayout(moveTile(DEFAULT_LAYOUT, 'connection', 1, 'main'))
  await wrapper.vm.$nextTick()
  expect(row('connection')).toBe(row('toolhead-movement'))
  expect(row('connection').querySelector('.layout-spare')).not.toBeNull()
  wrapper.unmount()
})

test('with the side column empty the map leaves only a place to drop a panel, and a tile can be a quarter', async () => {
  const pinia = createPinia()
  const wrapper = mount(SettingsMenu, { attachTo: document.body, global: { plugins: [pinia] } })
  await wrapper.get('#settings-toggle').trigger('click')
  const ui = useUi(pinia)
  expect(wrapper.get('.layout-map').classes()).not.toContain('side-empty')
  ui.setLayout(DEFAULT_LAYOUT.side.reduce((layout, id) => moveTile(layout, id, 99, 'main'), DEFAULT_LAYOUT))
  await wrapper.vm.$nextTick()
  expect(wrapper.get('.layout-map').classes()).toContain('side-empty')
  expect(wrapper.findAll('.layout-side .layout-tile')).toHaveLength(0)
  // Half, then third, then quarter: three of a row's twelve columns
  const trace = wrapper.get('.layout-main [data-tile="trace"]')
  await trace.trigger('click')
  await trace.trigger('click')
  expect(trace.attributes('style')).toContain('span 3')
  wrapper.unmount()
})
