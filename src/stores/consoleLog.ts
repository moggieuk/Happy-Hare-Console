/*
 * Happy Hare Console
 * Console log store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The mini console: the commands sent and what came back, the latest 500 lines, and the command being
 *       typed
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { consoleMarkup } from '../composables/consoleMarkup'

interface ConsoleLine {
  id: number
  kind: string
  time: string
  command?: string
  html?: string
  tail: string
}
const LIMIT = 500

export const useConsoleLog = defineStore('consoleLog', () => {
  const lines = shallowRef<ConsoleLine[]>([])
  const command = ref('MMU_LOAD')
  const toEnd = ref(0)
  let next = 0
  function line(text: unknown, kind = 'response') {
    const time = new Date().toLocaleTimeString('en-GB', { hour12: false }) + ' '
    const added = String(text)
      .split('\n')
      .map((entry): ConsoleLine => {
        // Klipper marks an error with '!!' and other output with '//': the row's color says so here
        // and a host action, such as a macro's prompt, is a row the panel draws only when asked
        const marked = entry.startsWith('!!') || entry.startsWith('Unknown command:') ? 'error' : kind
        const shown = kind !== 'command' && entry.startsWith('// action:') ? 'action' : marked
        return kind === 'command'
          ? { id: next++, kind: shown, time, command: entry, tail: entry }
          : {
              id: next++,
              kind: shown,
              time,
              ...consoleMarkup(shown === 'action' ? entry : entry.replace(/^!!\s*|^\/\/( |$)/, '')),
            }
      })
    lines.value = [...lines.value, ...added].slice(-LIMIT)
  }
  // True when the newest row already shows this message: a failed command's error is also echoed as output. Host
  // actions are passed over
  function endsWith(text: unknown) {
    const last = lines.value.findLast(({ kind }) => kind !== 'action')?.tail ?? ''
    return (
      last.replace(/^!!\s*/, '') ===
      String(text)
        .split('\n')
        .at(-1)!
        .replace(/^!!\s*/, '')
    )
  }
  // Brings the newest line into view; later lines then follow, as they do whenever the log is already at its end
  function scrollToEnd() {
    toEnd.value++
  }
  function clear() {
    lines.value = []
  }
  return { lines, command, toEnd, line, endsWith, scrollToEnd, clear }
})
