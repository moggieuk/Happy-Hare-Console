/*
 * Happy Hare Console
 * Tests: Panel
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for Panel.vue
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
import Panel from './Panel.vue'
import { useSettings } from '../stores/settings'
import { useUi } from '../stores/ui'

test('the arrow beside the title shuts the panel and opens it again', async () => {
  const wrapper = mount(Panel, {
    attachTo: document.body,
    global: { plugins: [createPinia()] },
    props: { panel: 'console', name: 'Console test' },
    attrs: { class: 'card' },
    slots: { heading: '<h2>Console</h2>', default: '<p>lines</p>' },
  })
  const toggle = wrapper.get('.collapse-toggle')
  expect(wrapper.classes()).toEqual(['card'])
  expect(toggle.attributes('aria-label')).toBe('Collapse Console test')
  await toggle.trigger('click')
  expect(wrapper.classes()).toContain('collapsed')
  expect(toggle.attributes('aria-expanded')).toBe('false')
  // A class given to the element by other code is not lost when the panel is opened again
  wrapper.element.classList.add('drop-target')
  await toggle.trigger('click')
  expect(wrapper.classes()).toEqual(['card', 'drop-target'])
  wrapper.unmount()
})

test('a shut panel stays shut when its own class changes', async () => {
  const wrapper = mount(Panel, {
    attachTo: document.body,
    global: { plugins: [createPinia()] },
    props: { panel: 'library', name: 'Library test' },
    attrs: { class: 'library-drawer' },
    slots: { heading: '<h2>Library</h2>' },
  })
  await wrapper.get('.collapse-toggle').trigger('click')
  await wrapper.setProps({ class: 'card' })
  expect(wrapper.classes()).toEqual(['card', 'collapsed'])
  wrapper.unmount()
})

test('a panel that shares its place with another is opened and shut under an id of its own', async () => {
  const pinia = createPinia()
  const wrapper = mount(Panel, {
    attachTo: document.body,
    global: { plugins: [pinia] },
    props: { panel: 'trace', view: 'status-capture', name: 'Status capture' },
    slots: { heading: '<h2>Status capture</h2>' },
  })
  await wrapper.get('.collapse-toggle').trigger('click')
  expect(useSettings(pinia).values.collapsed).toMatchObject({ 'status-capture': true })
  expect(useSettings(pinia).values.collapsed).not.toHaveProperty('trace')
  wrapper.unmount()
})

test('the handle along its foot gives a panel its height, saved when it is let go', async () => {
  const pinia = createPinia()
  const mounted = (panel: string) =>
    mount(Panel, {
      attachTo: document.body,
      global: { plugins: [pinia] },
      props: { panel, name: 'Test' },
      slots: { heading: '<h2>Test</h2>' },
    })
  const wrapper = mounted('console')
  const saved = () => useSettings(pinia).values.layout.main.find((tile) => tile.id === 'console')?.height
  const handle = wrapper.get('.panel-resize')
  expect(handle.attributes('aria-label')).toBe('Resize Test')
  handle.element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 100 }))
  document.dispatchEvent(new PointerEvent('pointermove', { clientY: 500, cancelable: true }))
  await wrapper.vm.$nextTick()
  expect((wrapper.element as HTMLElement).style.minHeight).toBe('400px')
  expect(wrapper.classes()).toContain('resized')
  expect(saved()).toBeUndefined()
  document.dispatchEvent(new PointerEvent('pointerup'))
  expect(saved()).toBe(400)
  expect(useUi(pinia).height('console')).toBe(400)

  await handle.trigger('keydown', { key: 'ArrowDown' })
  expect(saved()).toBe(416)
  await handle.trigger('keydown', { key: 'ArrowUp' })
  expect(saved()).toBe(400)
  // Shut, it has neither the height nor the handle
  await wrapper.get('.collapse-toggle').trigger('click')
  expect((wrapper.element as HTMLElement).style.minHeight).toBe('')
  expect(wrapper.find('.panel-resize').exists()).toBe(false)
  await wrapper.get('.collapse-toggle').trigger('click')
  await wrapper.get('.panel-resize').trigger('dblclick')
  expect(saved()).toBeUndefined()
  expect(wrapper.classes()).not.toContain('resized')
  wrapper.unmount()

  const library = mounted('library')
  expect(library.find('.panel-resize').exists()).toBe(false)
  library.unmount()
})
