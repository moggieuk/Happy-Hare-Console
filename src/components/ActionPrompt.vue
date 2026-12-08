<!--
  Happy Hare Console
  Action prompt

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The dialog a macro asks for: its text and the buttons that answer it

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { PROMPT_END } from '../core/action-prompt.ts'
import type { PromptButton } from '../core/action-prompt.ts'
import { engine } from '../composables/useEngine'
import { usePage } from '../stores/page'
import { usePrompt } from '../stores/prompt'
import { t } from '../composables/useI18n'

const THEME = ['primary', 'secondary', 'accent', 'info', 'success', 'warning', 'error']
const prompt = usePrompt(),
  page = usePage()
const dialog = ref<HTMLDialogElement | null>(null)
watch(
  () => prompt.shown,
  async (shown) => {
    if (!shown) return
    await nextTick()
    if (!dialog.value?.open) dialog.value?.showModal()
  },
)

// A color is one of the theme's names, or any the browser knows
const theme = (button: PromptButton) => (THEME.includes(button.color) ? button.color : undefined)
const tint = (button: PromptButton) =>
  button.color && !theme(button) && CSS.supports('color', button.color) ? { background: button.color } : undefined

// Closed here at once, as the printer may be busy; its answer closes every other client's
function close() {
  prompt.clear()
  if (!page.offline) engine().send(PROMPT_END)
}
</script>

<template>
  <dialog v-if="prompt.shown" ref="dialog" class="prompt" @cancel.prevent="close">
    <header>
      <h2>{{ prompt.shown.headline }}</h2>
      <button
        type="button"
        class="prompt-close"
        :title="t('Common.Close')"
        :aria-label="t('Common.Close')"
        @click="close"
      >
        ×
      </button>
    </header>
    <template v-for="(item, index) in prompt.shown.items" :key="index">
      <p v-if="'text' in item">{{ item.text }}</p>
      <div v-else class="prompt-buttons">
        <button
          v-for="(button, at) in item.buttons"
          :key="at"
          type="button"
          :data-color="theme(button)"
          :style="tint(button)"
          :disabled="page.offline"
          @click="engine().send(button.gcode)"
        >
          {{ button.label }}
        </button>
      </div>
    </template>
    <footer v-if="prompt.shown.footer.length" class="prompt-buttons">
      <button
        v-for="(button, at) in prompt.shown.footer"
        :key="at"
        type="button"
        :data-color="theme(button)"
        :style="tint(button)"
        :disabled="page.offline"
        @click="engine().send(button.gcode)"
      >
        {{ button.label }}
      </button>
    </footer>
  </dialog>
</template>
