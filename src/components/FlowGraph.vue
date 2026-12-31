<!--
  Happy Hare Console
  FlowGuard graph

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Draws a FlowGuard history between two times, with a strip of the whole of it beneath, and turns the
        pointer into a time to read or a stretch to zoom in to

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { duration, flowGraph, flowOverview, gateUnit, reasonParts } from '../core/flow-graph.ts'
import { followParameterLink } from '../composables/useParameterLink'
import { usePage } from '../stores/page'
import { useFrame } from '../composables/useFrame'
import { useFlowGraph } from '../stores/flowGraph'
import { useUi } from '../stores/ui'
import { t } from '../composables/useI18n'

const emit = defineEmits<{ hover: [time: number | null] }>()
const SIGNS = { in: '+', out: '−' }
const flow = useFlowGraph(),
  ui = useUi(),
  page = usePage(),
  published = useFrame()
const frame = ref<HTMLElement | null>(null)
const size = ref({ width: 600, height: 320 })
const OVERVIEW_HEIGHT = 34,
  // The strip's border, which its place and its size allow for: drawn inside them, it would shrink the drawing
  STRIP_BORDER = 1
// How far the pointer is dragged before it is a stretch to zoom in to, and how much one notch of the wheel zooms
const DRAG_PX = 4,
  WHEEL_ZOOM = 1.0015

const drawing = computed(() =>
  flowGraph(flow.history, {
    ...flow.range,
    ...size.value,
    hidden: new Set(flow.hidden),
    debug: ui.debug.flowDebug,
    signed: flow.signed,
    cursor: flow.cursor,
  }),
)
// What tripped it, with the parameter it names a link to that parameter while there is a printer to ask for it
const reason = computed(() => reasonParts(drawing.value.banner?.reason ?? ''))
// The unit of the printer followed that holds the gate it tripped on, for the link to look in: -1 where it has none,
// as a log of another printer's may
const tripUnit = computed(() =>
  gateUnit(published.value?.state.unit_layouts, drawing.value.banner?.gate ?? flow.history.header.gate),
)
// The whole history in little, as wide as the plot and under it, so that with all of it shown the two line up
const stripWidth = computed(() => Math.max(10, plot.value.right - plot.value.left))
const overview = computed(() => flowOverview(flow.history, stripWidth.value, OVERVIEW_HEIGHT))
const viewed = computed(() => {
  const from = overview.value.x(flow.range.from)
  return { x: from, width: Math.max(2, overview.value.x(flow.range.to) - from) }
})
const plot = computed(() => drawing.value.plot)
// The run that begins at each place across the plot
const runAt = computed(() => new Map(drawing.value.runs.map((run) => [run.x, run.label])))
const middle = computed(() => ({
  x: (plot.value.left + plot.value.right) / 2,
  y: (plot.value.top + plot.value.bottom) / 2,
}))

// The time under a place across the plot
const timeAt = (x: number) => {
  const { left, right } = plot.value,
    share = Math.max(0, Math.min(1, (x - left) / (right - left)))
  return flow.range.from + share * (flow.range.to - flow.range.from)
}
const across = (event: MouseEvent, element: Element) => event.clientX - element.getBoundingClientRect().left

const hover = ref<number | null>(null)
// The stretch being dragged out, as two places across the plot
const selection = ref<{ from: number; to: number } | null>(null)
// Whether the graph is being worked with the keyboard, when it is outlined: a click on it is not
const keyed = ref(false)
function pressed(event: PointerEvent) {
  keyed.value = false
  if (event.button !== 0) return
  const svg = event.currentTarget as SVGSVGElement,
    x = across(event, svg)
  if (x < plot.value.left || x > plot.value.right) return
  svg.setPointerCapture(event.pointerId)
  selection.value = { from: x, to: x }
}
function moved(event: PointerEvent) {
  const x = across(event, event.currentTarget as Element),
    { left, right } = plot.value
  if (selection.value) selection.value.to = Math.max(left, Math.min(right, x))
  hover.value = x >= left && x <= right ? x : null
  emit('hover', hover.value === null ? null : timeAt(x))
}
function released() {
  const dragged = selection.value
  selection.value = null
  if (!dragged || Math.abs(dragged.to - dragged.from) < DRAG_PX) return
  flow.setRange({ from: timeAt(Math.min(dragged.from, dragged.to)), to: timeAt(Math.max(dragged.from, dragged.to)) })
}
function left() {
  hover.value = null
  emit('hover', null)
}
// A pinch, or the wheel with Ctrl held, zooms about the pointer. A sideways scroll moves along the history. The
// wheel alone is left to scroll the page
function wheel(event: WheelEvent) {
  const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault()
    flow.zoomBy(WHEEL_ZOOM ** event.deltaY, timeAt(across(event, event.currentTarget as Element)))
  } else if (sideways && flow.zoomed) {
    event.preventDefault()
    const pixels = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    flow.pan((pixels / (plot.value.right - plot.value.left)) * (flow.range.to - flow.range.from))
  }
}
function key(event: KeyboardEvent) {
  const span = flow.range.to - flow.range.from
  if (event.key === 'ArrowLeft') flow.pan(-span / 10)
  else if (event.key === 'ArrowRight') flow.pan(span / 10)
  else if (event.key === '+' || event.key === '=') flow.zoomBy(0.5)
  else if (event.key === '-') flow.zoomBy(2)
  else if (event.key === 'Escape' || event.key === '0') flow.setRange(null)
  else return
  event.preventDefault()
}

// The strip beneath: the part in view is dragged along it, and a press elsewhere brings the view there
let grip: number | null = null
function stripAt(event: PointerEvent) {
  const strip = event.currentTarget as SVGSVGElement,
    span = flow.range.to - flow.range.from,
    time = (across(event, strip) / stripWidth.value) * duration(flow.history)
  if (grip === null) grip = time >= flow.range.from && time <= flow.range.to ? time - flow.range.from : span / 2
  flow.setRange({ from: time - grip, to: time - grip + span })
}
function stripPressed(event: PointerEvent) {
  if (event.button !== 0 || !flow.zoomed) return
  ;(event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId)
  grip = null
  stripAt(event)
}
const stripMoved = (event: PointerEvent) => grip !== null && stripAt(event)
const stripReleased = () => (grip = null)

let resized: ResizeObserver | null = null
onMounted(() => {
  resized = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    if (width > 0 && height > 0) size.value = { width: Math.round(width), height: Math.round(height) }
  })
  resized.observe(frame.value!)
})
onBeforeUnmount(() => resized?.disconnect())
</script>

<template>
  <div class="flow-graph">
    <div ref="frame" class="flow-frame">
      <!-- The top scale's title, with how its distance is counted beside it -->
      <label
        v-if="drawing.distance.length"
        class="flow-distance-title"
        :style="{ left: `${middle.x}px` }"
        :data-tooltip="t('Panels.FlowGraph.SignedTip')"
      >
        {{ flow.signed ? t('Panels.FlowGraph.AxisDisplacement') : t('Panels.FlowGraph.AxisDistance') }}
        <span aria-hidden="true">·</span>
        <input v-model="flow.signed" type="checkbox" />{{ t('Panels.FlowGraph.Signed') }}
      </label>
      <!-- The zoom is worked where it shows: in the plot's corner, faint until it is pointed at -->
      <div
        class="flow-buttons flow-zoom"
        :style="{ top: `${plot.top + 13}px`, right: `${size.width - plot.right + 6}px` }"
      >
        <button type="button" :aria-label="t('Panels.FlowGraph.ZoomInLabel')" @click="flow.zoomBy(0.5)">
          {{ SIGNS.in }}
        </button>
        <button
          type="button"
          :aria-label="t('Panels.FlowGraph.ZoomOutLabel')"
          :disabled="!flow.zoomed"
          @click="flow.zoomBy(2)"
        >
          {{ SIGNS.out }}
        </button>
        <button type="button" :disabled="!flow.zoomed" @click="flow.setRange(null)">
          {{ t('Panels.FlowGraph.ShowAll') }}
        </button>
      </div>
      <svg
        class="flow-plot"
        role="img"
        :class="{ keyed }"
        tabindex="0"
        :aria-label="t('Panels.FlowGraph.GraphLabel')"
        :width="size.width"
        :height="size.height"
        :viewBox="`0 0 ${size.width} ${size.height}`"
        @pointerdown="pressed"
        @pointermove="moved"
        @pointerup="released"
        @pointercancel="released"
        @pointerleave="left"
        @dblclick="flow.setRange(null)"
        @wheel="wheel"
        @keydown="key"
        @keyup="keyed = true"
        @blur="keyed = false"
      >
        <defs>
          <clipPath id="flow-clip">
            <rect :x="plot.left" :y="plot.top" :width="plot.right - plot.left" :height="plot.bottom - plot.top" />
          </clipPath>
        </defs>
        <g class="flow-grid">
          <line
            v-for="tick in drawing.time"
            :key="`t${tick.at}`"
            :x1="tick.at"
            :x2="tick.at"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <line
            v-for="tick in drawing.sensor"
            :key="`s${tick.at}`"
            :x1="plot.left"
            :x2="plot.right"
            :y1="tick.at"
            :y2="tick.at"
          />
        </g>
        <rect
          class="flow-box"
          :x="plot.left"
          :y="plot.top"
          :width="plot.right - plot.left"
          :height="plot.bottom - plot.top"
        />
        <g clip-path="url(#flow-clip)">
          <rect
            v-if="drawing.band"
            class="flow-band"
            :x="plot.left"
            :y="drawing.band.top"
            :width="plot.right - plot.left"
            :height="drawing.band.bottom - drawing.band.top"
            :data-tooltip="t('Panels.FlowGraph.Tips.EncBand')"
          />
          <line
            v-for="at in drawing.limits"
            :key="`limit${at}`"
            class="flow-limit"
            :x1="plot.left"
            :x2="plot.right"
            :y1="at"
            :y2="at"
          />
          <line
            v-for="at in drawing.resets"
            :key="`reset${at}`"
            class="flow-reset"
            :x1="at"
            :x2="at"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <!-- Wider than the line it lies on, so that the line can be pointed at for which run begins there -->
          <line
            v-for="at in drawing.resets"
            :key="`run${at}`"
            class="flow-reset-hit"
            :data-tooltip="runAt.get(at) ?? t('Panels.FlowGraph.Tips.Reset')"
            :x1="at"
            :x2="at"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <line
            v-if="drawing.cursor !== null"
            class="flow-cursor"
            :x1="drawing.cursor"
            :x2="drawing.cursor"
            :y1="plot.top"
            :y2="plot.bottom"
          >
            <title>{{ t('Panels.FlowGraph.CursorTip') }}</title>
          </line>
          <path
            v-for="line in drawing.lines"
            :key="`${line.name}${line.inactive ? ' idle' : ''}`"
            class="flow-line"
            :class="{ idle: line.inactive }"
            :data-trace="line.name"
            :d="line.path"
          />
          <path
            v-for="(note, index) in drawing.notes"
            :key="`note${index}`"
            class="flow-note"
            :data-tooltip="note.note"
            :d="`M${note.x - 3} ${note.y - 3}l6 6m0 -6l-6 6`"
          />
          <line
            v-for="trip in drawing.otherTrips"
            :key="`other${trip.x}`"
            class="flow-trip other"
            :x1="trip.x"
            :x2="trip.x"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <line
            v-for="trip in drawing.trips"
            :key="`trip${trip.x}`"
            class="flow-trip"
            :x1="trip.x"
            :x2="trip.x"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <circle
            v-for="(point, index) in drawing.autotune"
            :key="`auto${index}`"
            class="flow-autotune"
            :data-tooltip="point.note"
            :cx="point.x"
            :cy="point.y"
            r="3.5"
          />
          <!-- When the extruder moved, just under the top edge -->
          <path class="flow-moves" :d="drawing.moves.map((at) => `M${at} ${plot.top + 1}v5`).join('')" />
          <rect
            v-if="selection"
            class="flow-selection"
            :x="Math.min(selection.from, selection.to)"
            :y="plot.top"
            :width="Math.abs(selection.to - selection.from)"
            :height="plot.bottom - plot.top"
          />
          <line
            v-else-if="hover !== null"
            class="flow-cursor"
            :x1="hover"
            :x2="hover"
            :y1="plot.top"
            :y2="plot.bottom"
          />
        </g>
        <g class="flow-scale">
          <g v-for="tick in drawing.time" :key="`time${tick.at}`">
            <line :x1="tick.at" :x2="tick.at" :y1="plot.bottom" :y2="plot.bottom + 4" />
            <text :x="tick.at" :y="plot.bottom + 14" text-anchor="middle">{{ tick.label }}</text>
          </g>
          <g v-for="tick in drawing.distance" :key="`mm${tick.at}`" class="flow-distance">
            <line :x1="tick.at" :x2="tick.at" :y1="plot.top" :y2="plot.top - 4" />
            <text :x="tick.at" :y="plot.top - 7" text-anchor="middle">{{ tick.label }}</text>
          </g>
          <g v-for="tick in drawing.left" :key="`left${tick.at}`">
            <line :x1="plot.left" :x2="plot.left - 4" :y1="tick.at" :y2="tick.at" />
            <text :x="plot.left - 6" :y="tick.at + 3" text-anchor="end">{{ tick.label }}</text>
          </g>
          <g v-for="tick in drawing.sensor" :key="`sensor${tick.at}`">
            <line :x1="plot.right" :x2="plot.right + 4" :y1="tick.at" :y2="tick.at" />
            <text :x="plot.right + 6" :y="tick.at + 3">{{ tick.label }}</text>
          </g>
          <g v-for="tick in drawing.spring" :key="`spring${tick.at}`" class="flow-distance">
            <line :x1="plot.right + 48" :x2="plot.right + 52" :y1="tick.at" :y2="tick.at" />
            <text :x="plot.right + 54" :y="tick.at + 3">{{ tick.label }}</text>
          </g>
          <line
            v-if="drawing.spring.length"
            class="flow-distance"
            :x1="plot.right + 48"
            :x2="plot.right + 48"
            :y1="plot.top"
            :y2="plot.bottom"
          />
          <!-- A trip is marked on the time scale too, where it is found at a glance -->
          <circle
            v-for="trip in drawing.otherTrips"
            :key="`otherTripped${trip.x}`"
            class="flow-trip-dot other"
            :data-tooltip="
              flow.view === 'encoder' ? t('Panels.FlowGraph.Tips.TripBuffer') : t('Panels.FlowGraph.Tips.TripEncoder')
            "
            :cx="trip.x"
            :cy="plot.bottom"
            r="4"
          />
          <circle
            v-for="trip in drawing.trips"
            :key="`tripped${trip.x}`"
            class="flow-trip-dot"
            :cx="trip.x"
            :cy="plot.bottom"
            r="4"
          />
        </g>
        <g class="flow-titles">
          <text v-if="drawing.leftKind" :transform="`translate(7 ${middle.y}) rotate(-90)`" text-anchor="middle">
            {{
              drawing.leftKind === 'rd'
                ? t('Panels.FlowGraph.AxisRd')
                : drawing.leftKind === 'encoder'
                  ? t('Panels.FlowGraph.AxisEncoder')
                  : t('Panels.FlowGraph.AxisCorrection')
            }}
          </text>
          <text :transform="`translate(${plot.right + 38} ${middle.y}) rotate(-90)`" text-anchor="middle">
            {{ drawing.right === 'percent' ? t('Panels.FlowGraph.AxisFlow') : t('Panels.FlowGraph.AxisSensor') }}
          </text>
          <!-- What each end of the sensor's scale means, beside it -->
          <template v-if="drawing.right === 'sensor'">
            <text
              class="flow-end"
              :transform="`translate(${plot.right + 38} ${plot.top}) rotate(-90)`"
              text-anchor="end"
            >
              {{ t('Panels.FlowGraph.AxisCompression') }}
            </text>
            <text class="flow-end" :transform="`translate(${plot.right + 38} ${plot.bottom}) rotate(-90)`">
              {{ t('Panels.FlowGraph.AxisTension') }}
            </text>
          </template>
          <text
            v-if="drawing.spring.length"
            class="flow-distance"
            :transform="`translate(${plot.right + 84} ${middle.y}) rotate(-90)`"
            text-anchor="middle"
          >
            {{ t('Panels.FlowGraph.AxisSpring') }}
          </text>
        </g>
      </svg>
    </div>
    <svg
      class="flow-strip"
      preserveAspectRatio="none"
      :class="{ zoomed: flow.zoomed }"
      role="img"
      :aria-label="t('Panels.FlowGraph.OverviewLabel')"
      :width="stripWidth"
      :height="OVERVIEW_HEIGHT"
      :viewBox="`0 0 ${stripWidth} ${OVERVIEW_HEIGHT}`"
      :style="{
        marginLeft: `${plot.left - STRIP_BORDER}px`,
        width: `${stripWidth + 2 * STRIP_BORDER}px`,
        height: `${OVERVIEW_HEIGHT + 2 * STRIP_BORDER}px`,
      }"
      @pointerdown="stripPressed"
      @pointermove="stripMoved"
      @pointerup="stripReleased"
      @pointercancel="stripReleased"
    >
      <path v-for="line in overview.lines" :key="line.name" class="flow-line" :data-trace="line.name" :d="line.path" />
      <line
        v-for="at in overview.trips"
        :key="`trip${at}`"
        class="flow-trip"
        :x1="at"
        :x2="at"
        y1="0"
        :y2="OVERVIEW_HEIGHT"
      />
      <rect
        v-if="flow.zoomed"
        class="flow-viewed"
        :x="viewed.x"
        y="0.5"
        :width="viewed.width"
        :height="OVERVIEW_HEIGHT - 1"
      />
    </svg>
    <!-- What the panel says of the place pointed at, which is under the plot and as wide -->
    <slot :left="plot.left" :width="stripWidth" />
    <!-- What tripped FlowGuard in the stretch in view: under all of that, above the legend -->
    <p
      v-if="drawing.banner"
      class="flow-banner"
      role="status"
      @click="followParameterLink"
      @keydown="followParameterLink"
    >
      <strong>{{ drawing.banner.kind.toLocaleUpperCase() }}</strong>
      {{ ' ' }}
      <template v-for="(part, index) in reason" :key="index">
        <span
          v-if="part.parameter && !page.offline"
          class="flow-parameter"
          role="button"
          tabindex="0"
          :data-parameter="part.parameter"
          :data-unit="tripUnit >= 0 ? tripUnit : undefined"
          :aria-label="t('Toolhead.Edit', { name: part.parameter })"
          >{{ part.text }}</span
        >
        <template v-else>{{ part.text }}</template>
      </template>
    </p>
  </div>
</template>
