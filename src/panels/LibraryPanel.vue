<!--
  Happy Hare Console
  Spoolman library panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The Spoolman library: a drawer at the foot of the playback window, two shelves deep, unless a panel of
        its own is chosen

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
// A spool is dragged from the rack to a gate, between gates, or from a gate back to the rack: see spool-drop.js
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { followParameterLink } from '../composables/useParameterLink'
import { createSpoolDrag } from '../composables/spool-drag.ts'
import { sceneLinksActive } from '../core/parking.ts'
import { canAssign, dragRefusal, dropAction, spoolmanModeLine, spoolmanModeParts } from '../core/spool-drop.ts'
import { COLORS, rackLayout, spoolGhostMarkup, spoolLibraryMarkup } from '../core/spool-library.ts'
import { useLibrary } from '../stores/library'
import { usePage } from '../stores/page'
import { useSettings } from '../stores/settings'
import type { LiveMmu } from '../core/types.ts'
import { t, tc } from '../composables/useI18n'

// What is being carried: a spool, and the gate it was taken from where it was in one
type Dragged = NonNullable<ReturnType<typeof draggedSpool>>

const library = useLibrary(),
  page = usePage(),
  settings = useSettings(),
  frame = useFrame()
const panel = ref<InstanceType<typeof Panel> | null>(null)
const wall = ref<HTMLElement | null>(null),
  rack = ref<HTMLElement | null>(null),
  aside = ref<HTMLElement | null>(null)
const drawer = computed(() => settings.values.libraryLayout === 'drawer')
const spoolStyle = computed(() => ({ style: settings.values.spoolStyle, realism: settings.values.spoolRealism }))
const markup = computed(() => spoolLibraryMarkup(library.shown, spoolStyle.value))
const line = computed(() => (page.offline ? '' : spoolmanModeLine(library.mode)))
const parts = computed(() => spoolmanModeParts(library.mode))
const linked = computed(() => sceneLinksActive({ offline: page.offline, connected: page.identified, running: false }))
const count = computed(() => {
  const all = library.entries.length,
    shown = library.shown.length
  return !library.spools
    ? ''
    : shown === all
      ? tc('Panels.Library.Count', all)
      : tc('Panels.Library.CountShown', all, { shown })
})
watchEffect(() => {
  library.opened = !panel.value?.collapsed
})
// Where nothing can be dragged, nothing offers to be
watchEffect(() => document.body.classList.toggle('spools-fixed', page.offline || !canAssign(library.mode)))

// The spools are sized to the wall: see rackLayout. What the wall would be on a page at its full width is the wall as
// it is and the width the page has lost, while the page still has its two columns
let fullWidth = 0
function size() {
  const card = wall.value?.parentElement,
    shelf = rack.value,
    main = document.querySelector('main')
  if (!card || !shelf || !main) return
  const style = getComputedStyle(main),
    padding = getComputedStyle(shelf)
  const width = shelf.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight)
  if (!(width > 0)) return
  // A panel set to half the main area's width holds eight to a shelf
  const half =
    card.classList.contains('half') && !drawer.value && card.offsetWidth < card.parentElement!.clientWidth * 0.75
  if (!half && style.gridTemplateColumns.trim().split(/\s+/).length > 1)
    fullWidth = width + Math.max(0, parseFloat(style.maxWidth) - parseFloat(style.width))
  const layout = half ? rackLayout(width, width, 8, 8) : rackLayout(width, fullWidth || width)
  wall.value!.style.setProperty('--unit', `${(layout.unit * 0.999).toFixed(3)}px`)
}
watch([markup, drawer], () =>
  nextTick(() => {
    size()
    engine().redraw()
  }),
)

const mmu = (): Partial<LiveMmu> => engine().store.unitObjects.mmu || {}
function draggedSpool(element: HTMLElement) {
  const store = engine().store
  if (!store.connected || !page.commandable || !canAssign(mmu().spoolman_support)) return null
  const state = frame.value?.state,
    map = state?.gate_map || {}
  if (element.classList.contains('library-spool')) {
    const spool = library.entries.find((entry) => entry.id === Number(element.dataset.spoolId))
    return spool && !(spool.place && !spool.place.here) ? { spool, fromGate: null } : null
  }
  const gate = Number(element.dataset.gate),
    id = map.spool_id?.[gate]
  if (!state || !(id && id > 0) || 'bypass' in element.dataset) return null
  // A spool Spoolman has not told of is carried as the gate describes it
  const spool = library.entries.find((entry) => entry.id === id) || {
    id,
    color: state.gate_colors?.[gate],
    alpha: state.gate_color_alpha?.[gate] || 'ff',
    colored: true,
    material: map.material?.[gate] || '',
    name: map.filament_name?.[gate] || '',
    vendor: map.vendor?.[gate] || '',
    temperature: map.temperature?.[gate],
    initial: map.initial_weight?.[gate],
    remaining: map.remaining_weight?.[gate],
    percent: state.spool_percentages?.[gate] ?? null,
  }
  return { spool: { ...spool, place: { here: true, gate } }, fromGate: gate }
}
function refusedSpool(element: HTMLElement) {
  const context = { mode: mmu().spoolman_support, connected: engine().store.connected }
  if (element.classList.contains('library-spool'))
    return dragRefusal({
      ...context,
      place: library.entries.find((entry) => entry.id === Number(element.dataset.spoolId))?.place,
    })
  const gate = Number(element.dataset.gate)
  if ('bypass' in element.dataset) return ''
  return dragRefusal({ ...context, gate, spoolId: frame.value?.state?.gate_map?.spool_id?.[gate] })
}

let resized: ResizeObserver | null = null,
  drag: ReturnType<typeof createSpoolDrag> | null = null
onMounted(() => {
  const card = wall.value!.parentElement!,
    scene = document.getElementById('scene')
  resized = new ResizeObserver(size)
  resized.observe(card)
  if (!scene) return
  drag = createSpoolDrag({
    wall: wall.value!,
    library: card,
    aside: aside.value,
    scene,
    sourceOf: draggedSpool,
    refusal: refusedSpool,
    actionFor: (source: Dragged, target) => {
      const now = mmu()
      return dropAction(source, target, {
        mode: now.spoolman_support,
        connected: engine().store.connected,
        enabled: now.enabled,
        loadedGate: (now.filament_pos ?? 0) > 0 ? now.gate : -1,
        gateSpoolIds: now.gate_spool_id || frame.value?.state?.gate_map?.spool_id || [],
        gateStatus: now.gate_status || [],
      })
    },
    ghost: (source: Dragged) => spoolGhostMarkup(source.spool, spoolStyle.value),
    run: (action) => action.commands.forEach((script) => engine().send(script)),
  })
  library.dragWith(drag.active)
})
onBeforeUnmount(() => {
  resized?.disconnect()
  drag?.destroy()
  document.body.classList.remove('spools-fixed')
})
</script>

<template>
  <Teleport defer to="[data-panel=scene]" :disabled="!drawer">
    <Panel
      id="spool-library"
      ref="panel"
      class="collapsible"
      :class="drawer ? 'library-drawer' : 'card'"
      panel="library"
      :name="t('Panels.Library.Title')"
      start-collapsed
      heading-class="library-heading"
      :drawer="drawer"
      :hidden="!library.available || page.offline"
    >
      <template #heading>
        <!-- As a drawer its title opens and shuts it, as its arrow does -->
        <h2 :data-short="t('Panels.Library.Short')" @click="drawer && panel?.toggle()">
          {{ t('Panels.Library.Title') }}
        </h2>
        <div class="library-search">
          <input
            id="library-filter"
            v-model="library.filter"
            type="search"
            :placeholder="t('Panels.Library.FilterPlaceholder')"
            :aria-label="t('Panels.Library.FilterLabel')"
          />
          <select id="library-color" v-model="library.color" :aria-label="t('Panels.Library.ColorLabel')">
            <option value="">{{ t('Panels.Library.AnyColor') }}</option>
            <option v-for="color in COLORS" :key="color.id" :value="color.id">{{ t(color.name) }}</option>
          </select>
        </div>
        <div class="library-tools">
          <span id="library-count">{{ count }}</span>
          <button
            id="library-refresh"
            type="button"
            :data-tooltip="t('Panels.Library.RefreshTooltip')"
            @click="library.read()"
          >
            {{ t('Panels.Library.Refresh') }}
          </button>
        </div>
      </template>
      <p id="library-status" :hidden="!library.error">{{ library.error }}</p>
      <div id="spool-wall" ref="wall"><div id="spool-rack" ref="rack" v-html="markup" /></div>
      <p id="library-mode" ref="aside" :hidden="!line" @click="followParameterLink" @keydown="followParameterLink">
        <template v-if="line && linked && parts">
          <span
            class="library-mode-link"
            role="button"
            tabindex="0"
            data-parameter="spoolman_support"
            :aria-label="t('Panels.Library.EditMode')"
            >{{ parts.label }}</span
          >
          · {{ parts.note }}
        </template>
        <template v-else>{{ line }}</template>
      </p>
    </Panel>
  </Teleport>
</template>
