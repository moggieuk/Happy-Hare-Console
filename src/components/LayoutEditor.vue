<!--
  Happy Hare Console
  Panel layout editor

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A map of the page in tiles, to scale: a tile is dragged to a new place, a side tile into the main area
        too, and a main tile is clicked between full, two thirds, half and third width, and quarter where the side
        column is empty

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  PANELS,
  DEFAULT_LAYOUT,
  ROW_SPAN,
  spanIn,
  widthIn,
  widthOf,
  sideEmpty,
  moveTile,
  cycleWidth,
  mainRows,
  canSetWidth,
  canBeSide,
  fixedWidth,
  setWidth,
  widthToFit,
} from '../core/layout.ts'
import type { Width } from '../core/layout.ts'
import { key } from '../core/i18n.ts'
import type { MessageKey } from '../core/i18n.ts'
import { useUi } from '../stores/ui'
import { useSettings } from '../stores/settings'
import { t } from '../composables/useI18n'
import { swallowClick } from '../composables/swallowClick.ts'

const START_PX = 5
const NAMES: Record<string, MessageKey> = Object.fromEntries([...PANELS.side, ...PANELS.main])
const LONG_NAMES: Record<string, MessageKey> = Object.fromEntries(
  PANELS.main.map(([id, name, long]) => [id, long || name]),
)

const WIDTH_TIPS = {
  full: key('Layout.TileFull'),
  twoThirds: key('Layout.TileTwoThirds'),
  half: key('Layout.TileHalf'),
  third: key('Layout.TileThird'),
  quarter: key('Layout.TileQuarter'),
}

const ui = useUi()
const settings = useSettings()
// The page as it first was: the panels where they started, its usual width, and Sensors & Components folded
// away as it starts. The other panels are left open or closed as they are
function reset() {
  ui.setLayout(DEFAULT_LAYOUT)
  settings.set('pageWidth', 'fixed')
  settings.set(
    'collapsed',
    Object.fromEntries(Object.entries(settings.values.collapsed).filter(([id]) => id !== 'sensor-readout')),
  )
}
const editor = ref<HTMLElement | null>(null)
const drag = ref<string | null>(null)
let pending: { id: string; x: number; y: number } | null = null
// The width the dragged tile had when it was picked up, where its width can be set: it has it again wherever it
// fits
let origin: Width | null = null

function tile(id: string) {
  const main = ui.layout.main.find((item) => item.id === id),
    width = main && widthIn(ui.layout, main)
  const name = t(LONG_NAMES[id] || NAMES[id])
  return {
    id,
    // How many of its row's columns a main tile has
    span: main ? spanIn(ui.layout, main) : 0,
    absent: !ui.onPage(id),
    // One whose width a click changes has a mark in its corner
    sizable: Boolean(main) && canSetWidth(id),
    tooltip: canSetWidth(id) && width ? t(WIDTH_TIPS[width], { name }) : name,
    // A wide tile has room for the panel's longer name
    label: t((width === 'full' || width === 'twoThirds') && LONG_NAMES[id] ? LONG_NAMES[id] : NAMES[id]),
  }
}
const side = computed(() => ui.layout.side.map(tile))
// With nothing in the side column the main area has its room, and all that is left of it is where a tile is put
// to have it back
const empty = computed(() => sideEmpty(ui.layout))
const rows = computed(() =>
  (mainRows(ui.layout) as string[][]).map((row) => {
    const tiles = row.map(tile)
    // The room the row has left: on the page its last panel has it, and another panel that fits can be put there
    // It is not drawn after a panel of a fixed width, which stays the width it is
    const spare = fixedWidth(row.at(-1)!) ? 0 : ROW_SPAN - tiles.reduce((sum, item) => sum + item.span, 0)
    return { tiles, spare }
  }),
)

// Where the dragged tile would stand. A side tile, or the console's, goes to the column the pointer is over, another main tile stays in the
// main area. In the side column it stands after every other tile whose middle is above the pointer; in the main
// area after every other tile above the pointer, or left of it in the pointer's own row. `room` is how many columns
// that row has left where the tile would end it, the room it is being dragged to
function placeAt(x: number, y: number) {
  const main = editor.value!.querySelector('.layout-main')!
  const to = !canBeSide(drag.value!) || x >= main.getBoundingClientRect().left ? 'main' : 'side'
  const column = to === 'main' ? main : editor.value!.querySelector('.layout-side')!
  const others = (within: Element) =>
    [...within.querySelectorAll<HTMLElement>('.layout-tile')].filter((other) => other.dataset.tile !== drag.value)
  const index = others(column).filter((other) => {
    const box = other.getBoundingClientRect()
    if (to === 'side') return box.top + box.height / 2 < y
    return box.bottom <= y || (box.top <= y && box.left + box.width / 2 < x)
  }).length
  let room: number | null = null
  if (to === 'main') {
    const row = [...main.querySelectorAll('.layout-row')].find((each) => {
      const box = each.getBoundingClientRect()
      return box.top <= y && y < box.bottom
    })
    const before = row ? others(row) : []
    const ends = before.every((other) => {
      const box = other.getBoundingClientRect()
      return box.left + box.width / 2 < x
    })
    if (before.length && ends)
      room =
        ROW_SPAN -
        before.reduce(
          (sum, other) =>
            sum +
            spanIn(
              ui.layout,
              ui.layout.main.find((item) => item.id === other.dataset.tile)!,
            ),
          0,
        )
  }
  return { to, index, room } as const
}
function move(event: PointerEvent) {
  if (!drag.value && pending && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) >= START_PX) {
    drag.value = pending.id
    const tile = ui.layout.main.find((item) => item.id === pending!.id)
    origin = tile && canSetWidth(tile.id) ? widthOf(tile) : null
    document.body.classList.add('dragging-layout')
  }
  if (!drag.value) return
  event.preventDefault()
  const { to, index, room } = placeAt(event.clientX, event.clientY)
  const moved = moveTile(ui.layout, drag.value, index, to)
  // Dragged to the room a row has left, it is made to fit there
  const fitted = room === null ? origin : origin && widthToFit(origin, room, sideEmpty(moved))
  ui.setLayout(fitted ? setWidth(moved, drag.value, fitted) : moved)
}
function end() {
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', end)
  document.removeEventListener('pointercancel', end)
  if (drag.value) swallowClick()
  drag.value = pending = origin = null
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
    <!-- The tiles are worked with the pointer only, so the Tab key passes them by -->
    <div class="layout-map" :class="{ 'side-empty': empty }">
      <div class="layout-side" :data-tooltip="empty ? t('Layout.SideEmpty') : undefined">
        <button
          v-for="item in side"
          :key="item.id"
          type="button"
          tabindex="-1"
          class="layout-tile"
          :class="{ absent: item.absent, dragging: drag === item.id }"
          :data-tile="item.id"
          :data-tooltip="item.tooltip"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="layout-main">
        <div v-for="row in rows" :key="row.tiles[0].id" class="layout-row">
          <button
            v-for="item in row.tiles"
            :key="item.id"
            type="button"
            tabindex="-1"
            class="layout-tile"
            :class="{ absent: item.absent, dragging: drag === item.id, sizable: item.sizable }"
            :data-tile="item.id"
            :data-tooltip="item.tooltip"
            :style="{ gridColumn: `span ${item.span}` }"
            @click="ui.setLayout(cycleWidth(ui.layout, item.id))"
          >
            {{ item.label }}
          </button>
          <div v-if="row.spare" class="layout-spare" :style="{ gridColumn: `span ${row.spare}` }" aria-hidden="true">
            <span />
          </div>
        </div>
      </div>
    </div>
    <div class="layout-help">
      <span class="note">{{ t('Layout.Help') }}</span>
      <button type="button" class="layout-reset" @click="reset">{{ t('Common.Reset') }}</button>
    </div>
  </div>
</template>
