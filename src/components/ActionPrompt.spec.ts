/*
 * Happy Hare Console
 * Tests: ActionPrompt
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for ActionPrompt.vue
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ActionPrompt from './ActionPrompt.vue'
import { PROMPT_END } from '../core/action-prompt.ts'
import { setEngine } from '../composables/useEngine'
import type { Engine } from '../composables/useEngine'
import { usePrompt } from '../stores/prompt'

test('a prompt shows its buttons, which send their G-code, and closing it tells the printer', async () => {
  HTMLDialogElement.prototype.showModal ??= function () {}
  setActivePinia(createPinia())
  const send = vi.fn()
  setEngine({ send } as unknown as Engine)
  const wrapper = mount(ActionPrompt, { attachTo: document.body })
  const prompt = usePrompt()
  for (const line of ['begin Pause Notice', 'text Paused', 'footer_button UNLOCK|MMU_UNLOCK|primary', 'show'])
    expect(prompt.accept(`// action:prompt_${line}`)).toBe(true)
  await flushPromises()
  expect([wrapper.get('h2').text(), wrapper.get('p').text()]).toEqual(['Pause Notice', 'Paused'])
  await wrapper.get('footer button').trigger('click')
  expect(send.mock.calls).toEqual([['MMU_UNLOCK']])
  await wrapper.get('.prompt-close').trigger('click')
  expect(send.mock.calls.at(-1)).toEqual([PROMPT_END])
  expect(wrapper.find('dialog').exists()).toBe(false)
  wrapper.unmount()
})
