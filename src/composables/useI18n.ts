/*
 * Happy Hare Console
 * Translations in components
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The page's text for components: the same lookups as core/i18n.ts, which a component that
 *       uses them is drawn again by when the language changes
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { shallowRef } from 'vue'
import { onLocale, t as translate, tc as translateCount } from '../core/i18n.ts'
import type { MessageKey, Params } from '../core/i18n.ts'

// Counts the language's changes: reading it is what ties a component to them
export const localeVersion = shallowRef(0)
onLocale(() => localeVersion.value++)

export function t(key: MessageKey, params?: Params) {
  void localeVersion.value
  return translate(key, params)
}
export function tc(key: MessageKey, count: number, params?: Params) {
  void localeVersion.value
  return translateCount(key, count, params)
}
