/*
 * Happy Hare Console
 * Prompt store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The dialog a macro has asked for, if one is showing
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { NO_PROMPT, promptStep } from '../core/action-prompt.ts'

export const usePrompt = defineStore('prompt', () => {
  const state = shallowRef(NO_PROMPT)
  const shown = computed(() => state.value.shown)
  // True where the line was part of a prompt, which is then not console text
  function accept(line: string) {
    const next = promptStep(state.value, line)
    if (next) state.value = next
    return Boolean(next)
  }
  function clear() {
    state.value = NO_PROMPT
  }
  return { shown, accept, clear }
})
