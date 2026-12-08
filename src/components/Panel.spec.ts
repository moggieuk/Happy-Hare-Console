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
