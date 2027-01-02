<!--
  Happy Hare Console
  Panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A panel of the page: placed and sized as the layout says, opened and shut by the arrow beside its
        title and, where it can be, made taller or shorter by the handle along its foot

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onUpdated, ref, watchEffect } from 'vue'
import { useUi } from '../stores/ui'
import { canResize, keepsSize } from '../core/layout.ts'
import { t } from '../composables/useI18n'

defineOptions({ inheritAttrs: false })
const props = withDefaults(
  defineProps<{
    panel: string
    name: string
    // Its own id, for one of two panels that share a place in the layout
    view?: string
    tag?: string
    collapsible?: boolean
    startCollapsed?: boolean
    headingClass?: string
    hidden?: boolean
    // Held in another panel, so with no place of its own in the layout
    drawer?: boolean
  }>(),
  { view: '', tag: 'div', collapsible: true, startCollapsed: false, headingClass: 'panel-heading' },
)

const ui = useUi()
const root = ref<HTMLElement | null>(null)
const { entry, remove } = ui.register({
  panel: props.panel,
  id: props.view || props.panel,
  startCollapsed: props.startCollapsed,
  present: true,
})
const collapsed = computed(() => props.collapsible && ui.collapsed(entry))

// The contents of a panel made for the side column are held together: moved to the main area they keep their size,
// in the middle of the panel
const held = keepsSize(props.panel)

// What the fixed panels in its row take of the row, each with the gap after it
const rowFixed = computed(
  () =>
    ui
      .share(props.panel)
      .rowFixed.map((width) => `(min(${width}px, var(--fixed-cap)) + var(--gap))`)
      .join(' + ') || '0px',
)

// In the side column a panel is as tall as its contents
const resizable = computed(() => canResize(props.panel) && !collapsed.value && ui.inMain(props.panel))
const height = computed(() => (resizable.value ? ui.height(props.panel) : null))
const STEP_PX = 16
let drag: { y: number; from: number; moved: boolean } | null = null
const measured = () => root.value!.getBoundingClientRect().height
// The height it has on the page: the one it was given, or more where a panel beside it that cannot be made
// shorter is taller. That is the height kept, so the handle always moves the panel from where it is seen to be
const shown = () => Math.max(height.value ?? 0, measured())
function move(event: PointerEvent) {
  if (!drag) return
  event.preventDefault()
  drag.moved = true
  ui.resize(props.panel, drag.from + event.clientY - drag.y)
}
function end() {
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', end)
  document.removeEventListener('pointercancel', end)
  document.body.classList.remove('resizing-panel')
  if (drag?.moved) ui.setHeight(props.panel, shown())
  drag = null
}
function press(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  event.preventDefault()
  drag = { y: event.clientY, from: measured(), moved: false }
  document.body.classList.add('resizing-panel')
  document.addEventListener('pointermove', move, { passive: false })
  document.addEventListener('pointerup', end)
  document.addEventListener('pointercancel', end)
}
const step = (by: number) => ui.setHeight(props.panel, shown() + by)

watchEffect(() => {
  entry.present = !props.hidden
})
// The classes are set one at a time: a spool being dragged gives the library's element one of its own
function classes() {
  root.value?.classList.toggle('collapsed', collapsed.value)
  root.value?.classList.toggle('shared', ui.shared(props.panel))
  root.value?.classList.toggle('resized', height.value !== null)
}
onMounted(() => watchEffect(classes))
// A change to the panel's own class replaces them all
onUpdated(classes)
onBeforeUnmount(() => {
  end()
  remove()
})
defineExpose({ expand: () => ui.expand(entry), toggle: () => ui.toggle(entry), collapsed })
</script>

<template>
  <component
    :is="tag"
    ref="root"
    v-bind="$attrs"
    :hidden="hidden"
    :data-panel="panel"
    :data-fixed-width="!drawer && ui.share(panel).fixed ? '' : undefined"
    :data-row-end="!drawer && ui.endsFixedRow(panel) ? '' : undefined"
    :style="
      drawer
        ? undefined
        : {
            order: ui.order(panel),
            // Its part of the row: see `main > section` in the stylesheet
            '--share': ui.share(panel).share,
            '--row-fixed': rowFixed,
            '--own-width': ui.share(panel).fixed ? `${ui.share(panel).fixed}px` : undefined,
            // The least it is: a panel beside it whose contents are a fixed size may hold the row taller
            minHeight: height === null ? undefined : `${height}px`,
          }
    "
  >
    <div class="heading" :class="headingClass">
      <button
        v-if="collapsible"
        type="button"
        class="collapse-toggle"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? t('Common.ExpandPanel', { name }) : t('Common.CollapsePanel', { name })"
        @click="ui.toggle(entry)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <slot name="heading" />
    </div>
    <div v-if="held" class="panel-body"><slot /></div>
    <slot v-else />
    <div
      v-if="resizable"
      class="panel-resize"
      role="separator"
      aria-orientation="horizontal"
      tabindex="0"
      :aria-label="t('Common.ResizePanel', { name })"
      :aria-valuenow="height ?? undefined"
      @pointerdown="press"
      @dblclick="ui.setHeight(panel, null)"
      @keydown.up.prevent="step(-STEP_PX)"
      @keydown.down.prevent="step(STEP_PX)"
    />
  </component>
</template>
