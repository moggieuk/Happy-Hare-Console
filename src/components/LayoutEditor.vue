<!--
  Happy Hare Console
  Panel layout editor

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A map of the page in tiles: a tile is dragged to a new place in its column, and a main tile is clicked
        between full and half width

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { PANELS, DEFAULT_LAYOUT, moveTile, toggleHalf, mainRows, canHalve } from '../core/layout.ts'
import type { MessageKey } from '../core/i18n.ts'
import { useUi } from '../stores/ui'
import { t } from '../composables/useI18n'

const START_PX = 5
const NAMES: Record<string, MessageKey> = Object.fromEntries([...PANELS.side, ...PANELS.main])
const LONG_NAMES: Record<string, MessageKey> = Object.fromEntries(
  PANELS.main.map(([id, name, long]) => [id, long || name]),
)

const ui = useUi()
const editor = ref<HTMLElement | null>(null)
const drag = ref<string | null>(null)
let pending: { id: string; x: number; y: number } | null = null

function tile(id: string) {
  const main = ui.layout.main.find((item) => item.id === id),
    half = main ? Boolean(main.half) : undefined
  const drawer = ui.isDrawer(id)
  const name = t(LONG_NAMES[id] || NAMES[id])
  return {
    id,
    drawer,
    absent: !ui.onPage(id),
    tooltip: drawer
      ? t('Layout.TileDrawer', { name })
      : canHalve(id)
        ? half
          ? t('Layout.TileHalf', { name })
          : t('Layout.TileFull', { name })
        : name,
    label: t(half === false ? LONG_NAMES[id] : NAMES[id]),
  }
}
const side = computed(() => ui.layout.side.map(tile))
const rows = computed(() =>
  (mainRows(ui.layout) as string[][]).map((row) => ({
    lone: row.length === 1 && Boolean(ui.layout.main.find((item) => item.id === row[0])?.half),
    tiles: row.map(tile),
  })),
)

// Where in its column the dragged tile would stand: after every other tile above the pointer, or left of it in
// the pointer's own row
function placeAt(x: number, y: number) {
  const column = editor.value!.querySelector(ui.layout.side.includes(drag.value!) ? '.layout-side' : '.layout-main')!
  return [...column.querySelectorAll<HTMLElement>('.layout-tile')]
    .filter((other) => other.dataset.tile !== drag.value)
    .filter((other) => {
      const box = other.getBoundingClientRect()
      return box.bottom <= y || (box.top <= y && box.left + box.width / 2 < x)
    }).length
}
function move(event: PointerEvent) {
  if (!drag.value && pending && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) >= START_PX) {
    drag.value = pending.id
    document.body.classList.add('dragging-layout')
  }
  if (!drag.value) return
  event.preventDefault()
  ui.setLayout(moveTile(ui.layout, drag.value, placeAt(event.clientX, event.clientY)))
}
function end() {
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', end)
  document.removeEventListener('pointercancel', end)
  if (drag.value) {
    // The press that ends a drag is not a click on the tile
    const swallow = (event: Event) => {
      event.stopPropagation()
      event.preventDefault()
    }
    document.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }))
  }
  drag.value = pending = null
  document.body.classList.remove('dragging-layout')
}
function press(event: PointerEvent) {
  const pressed = (event.target as Element).closest<HTMLButtonElement>('.layout-tile')
  if (!pressed || pressed.disabled || event.button !== 0 || drag.value || pending) return
  pending = { id: pressed.dataset.tile!, x: event.clientX, y: event.clientY }
  document.addEventListener('pointermove', move, { passive: false })
  document.addEventListener('pointerup', end)
  document.addEventListener('pointercancel', end)
}
onBeforeUnmount(end)
</script>

<template>
  <div id="layout-editor" ref="editor" @pointerdown="press">
    <div class="layout-map">
      <div class="layout-side">
        <button
          v-for="item in side"
          :key="item.id"
          type="button"
          class="layout-tile"
          :class="{ absent: item.absent, dragging: drag === item.id }"
          :data-tile="item.id"
          :data-tooltip="item.tooltip"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="layout-main">
        <div v-for="row in rows" :key="row.tiles[0].id" class="layout-row" :class="{ lone: row.lone }">
          <button
            v-for="item in row.tiles"
            :key="item.id"
            type="button"
            class="layout-tile"
            :class="{ absent: item.absent, dragging: drag === item.id }"
            :data-tile="item.id"
            :data-tooltip="item.tooltip"
            :disabled="item.drawer"
            @click="ui.setLayout(toggleHalf(ui.layout, item.id))"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
    </div>
    <div class="layout-help">
      <span class="note">{{ t('Layout.Help') }}</span>
      <button type="button" class="layout-reset" @click="ui.setLayout(DEFAULT_LAYOUT)">{{ t('Common.Reset') }}</button>
    </div>
  </div>
</template>
