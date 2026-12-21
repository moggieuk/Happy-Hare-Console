<!--
  Happy Hare Console
  Gate action menu

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The action menu of a gate, a TD-1 scanner, a unit's NFC reader or an encoder, as a pop-up over the scene

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

interface MenuItem {
  id: string
  label: string
  icon: string
  command: string
  disabled: boolean
  // What a simulator's sensor is asked to do, in place of a command
  sensor?: { triggered?: boolean; enabled?: boolean }
}
const CLOSE_AFTER_MS = 8000
// `items(subject)` is the menu for what it is opened for, which `title(subject)` names
// Whatever the menu is opened for is its owner's to say
const props = defineProps<{ items(subject: unknown): MenuItem[]; title(subject: unknown): string }>()
const emit = defineEmits<{ run: [command: string, item: MenuItem, subject: unknown] }>()

const menu = ref<HTMLElement | null>(null)
const subject = shallowRef<unknown>(null),
  shown = shallowRef<MenuItem[]>([])
const place = ref({ left: '0px', top: '0px' })
let timer: ReturnType<typeof setTimeout> | undefined

function close() {
  clearTimeout(timer)
  subject.value = null
}
// Opens at a point given in page coordinates, kept inside what holds it
async function open(forSubject: unknown, clientX: number, clientY: number) {
  clearTimeout(timer)
  subject.value = forSubject
  shown.value = props.items(forSubject)
  timer = setTimeout(close, CLOSE_AFTER_MS)
  await nextTick()
  const element = menu.value,
    bounds = element?.parentElement?.getBoundingClientRect()
  if (!element || !bounds) return
  place.value = {
    left: `${Math.max(0, Math.min(clientX - bounds.left - 20, bounds.width - element.offsetWidth))}px`,
    top: `${Math.max(0, Math.min(clientY - bounds.top - 20, bounds.height - element.offsetHeight))}px`,
  }
}
// The printer's state changed: what can be sent may have changed with it
function refresh() {
  if (subject.value !== null) shown.value = props.items(subject.value)
}
function choose(item: MenuItem) {
  const chosenFor = subject.value
  close()
  emit('run', item.command, item, chosenFor)
}

const pressed = (event: Event) => {
  if (subject.value !== null && !menu.value?.contains(event.target as Node)) close()
}
const keyed = (event: KeyboardEvent) => {
  if (event.key === 'Escape') close()
}
onMounted(() => {
  document.addEventListener('pointerdown', pressed, true)
  document.addEventListener('keydown', keyed)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', pressed, true)
  document.removeEventListener('keydown', keyed)
  clearTimeout(timer)
})
defineExpose({ open, close, refresh, isOpen: () => subject.value !== null })
</script>

<template>
  <div id="gate-menu" ref="menu" role="menu" :hidden="subject === null" :style="place" @mouseleave="close">
    <template v-if="subject !== null">
      <div class="gate-menu-title">{{ title(subject) }}</div>
      <button
        v-for="item in shown"
        :key="item.id"
        type="button"
        role="menuitem"
        :data-item="item.id"
        :disabled="item.disabled"
        @click="choose(item)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>{{ item.label }}
      </button>
    </template>
  </div>
</template>
