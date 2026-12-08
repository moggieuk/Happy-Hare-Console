<!--
  Happy Hare Console
  Console panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The mini console: what Happy Hare printed, and a box to send it commands

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useConsoleLog } from '../stores/consoleLog'
import { usePage } from '../stores/page'
import { useSettings } from '../stores/settings'

const log = useConsoleLog(),
  page = usePage(),
  settings = useSettings()
const showActions = computed({
  get: () => settings.values.showActions,
  set: (show) => settings.set('showActions', show),
})
// Host actions stay in the log, and are drawn while they are asked for
const shown = computed(() => (showActions.value ? log.lines : log.lines.filter(({ kind }) => kind !== 'action')))
const list = ref<HTMLElement | null>(null)
const toEnd = () => {
  if (list.value) list.value.scrollTop = list.value.scrollHeight
}
// A log already at its end follows the lines added to it
watch(shown, async () => {
  const box = list.value
  if (!box || box.scrollHeight - box.scrollTop - box.clientHeight >= 32) return
  await nextTick()
  toEnd()
})
watch(() => log.toEnd, toEnd)

function recall(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  const input = event.currentTarget as HTMLInputElement
  log.command = engine().history.navigate(event.key === 'ArrowUp' ? -1 : 1, input.value)
  nextTick(() => input.setSelectionRange(input.value.length, input.value.length))
}
function run() {
  const script = log.command.trim()
  if (!script) return
  engine().send(script)
  if (page.connected) log.command = ''
}
</script>

<template>
  <Panel class="card collapsible" panel="console" name="Console" heading-class="">
    <template #heading
      ><h2
        tabindex="0"
        data-tooltip="Live commands and responses · latest 500 lines. Independent of trace replay."
        aria-description="Live commands and responses · latest 500 lines. Independent of trace replay."
      >
        Console
      </h2>
      <label class="console-options"
        ><input id="show-actions" v-model="showActions" type="checkbox" />Show actions</label
      >
      <button id="clear-console" type="button" @click="log.clear()">Clear</button></template
    >
    <div id="mini-console" ref="list" role="log" aria-label="Simulator console" aria-live="polite">
      <div v-for="line in shown" :key="line.id" :class="`console-${line.kind}`">
        <span class="console-time">{{ line.time }}</span><span
          v-if="line.command !== undefined"
          class="console-command-text"
          >{{ line.command }}</span
        ><span v-else class="console-output" v-html="line.html" />
      </div>
    </div>
    <form id="command-form" class="command-row" @submit.prevent="run">
      <label for="command">Console command</label>
      <div class="command-input">
        <input
          id="command"
          v-model="log.command"
          autocomplete="off"
          spellcheck="false"
          :disabled="page.offline"
          @keydown="recall"
        /><button id="send" type="submit" :disabled="page.offline || page.busy">Run</button>
      </div>
    </form>
  </Panel>
</template>
