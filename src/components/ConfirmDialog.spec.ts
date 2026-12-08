/*
 * Happy Hare Console
 * Tests: ConfirmDialog
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for ConfirmDialog.vue
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ConfirmDialog from './ConfirmDialog.vue'
import { confirmAction } from '../composables/useConfirm'

test('the action runs only when it is confirmed', async () => {
  HTMLDialogElement.prototype.showModal ??= function () {}
  const wrapper = mount(ConfirmDialog, { attachTo: document.body })
  const action = vi.fn(),
    cancelled = vi.fn()
  confirmAction('Reset the map?', 'Reset', action, { cancelled })
  await flushPromises()
  expect(wrapper.get('p').text()).toBe('Reset the map?')
  await wrapper.get('[value="cancel"]').trigger('click')
  expect([action.mock.calls.length, cancelled.mock.calls.length]).toEqual([0, 1])
  expect(wrapper.find('dialog').exists()).toBe(false)
  confirmAction('Reset the map?', 'Reset', action, { cancelled })
  await flushPromises()
  await wrapper.get('[value="ok"]').trigger('click')
  expect([action.mock.calls.length, cancelled.mock.calls.length]).toEqual([1, 1])
  wrapper.unmount()
})
