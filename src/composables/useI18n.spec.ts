/*
 * Happy Hare Console
 * Tests: useI18n
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for useI18n.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { setLocale } from '../core/i18n.ts'
import { t } from './useI18n'

test('a component is drawn again in the language chosen', async () => {
  const wrapper = mount(defineComponent({ render: () => h('p', t('Common.Cancel')) }))
  expect(wrapper.text()).toBe('Cancel')
  setLocale('xx', { Common: { Cancel: 'Lecnac' } })
  await nextTick()
  expect(wrapper.text()).toBe('Lecnac')
  setLocale('en')
  await nextTick()
  expect(wrapper.text()).toBe('Cancel')
})
