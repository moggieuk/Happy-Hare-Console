<!--
  Happy Hare Console
  FlowGuard graph panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The graph of sync feedback and FlowGuard over a print, as Happy Hare's `make plot_sync` draws it: from a
        `sync_<gate>.jsonl` log dropped on the page, or from the status of the printer being followed

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import FlowGraph from '../components/FlowGraph.vue'
import { useRecordingDrop } from '../composables/useRecordingDrop'
import {
  TRACE_INFO,
  WATCHED,
  flowReadout,
  gateUnit,
  reasonParts,
  shownTraces,
  tracePlaces,
  tripNear,
} from '../core/flow-graph.ts'
import { followParameterLink } from '../composables/useParameterLink'
import { useFrame } from '../composables/useFrame'
import type { FlowView, TraceName } from '../core/flow-history.ts'
import type { MessageKey } from '../core/i18n.ts'
import { key } from '../core/i18n.ts'
import { useFlowGraph } from '../stores/flowGraph'
import { usePage } from '../stores/page'
import { useUi } from '../stores/ui'
import { t } from '../composables/useI18n'

const flow = useFlowGraph(),
  ui = useUi(),
  page = usePage(),
  published = useFrame()
// What the zoom buttons are marked with
const recordingDrop = useRecordingDrop()
const panel = ref<InstanceType<typeof Panel> | null>(null)
const picker = ref<HTMLInputElement | null>(null)

// A trace by Happy Hare's own name for it, or failing one by ours
const named = (name: TraceName) => TRACE_INFO[name].text ?? t(TRACE_INFO[name].label!)
const traces = computed(() => shownTraces(flow.history, ui.debug.flowDebug))
const legend = computed(() => [
  traces.value.filter((name) => !TRACE_INFO[name].debug),
  traces.value.filter((name) => TRACE_INFO[name].debug),
])
// Whether FlowGuard was ever not watching, which what it watches is then drawn differently for
const idle = computed(() => flow.history.active.includes(false))
const present = computed(() => flow.history.t.length > 1)
const marks = computed(() => ({
  autotune: flow.history.autotune.length > 0,
  note: flow.history.notes.length > 0,
  reset: flow.history.resets.length > 0,
  trip: flow.history.trips.length > 0,
  otherTrip: (flow.history.otherTrips?.length ?? 0) > 0,
}))
// What is drawn: the file or the gate, what the controller said of its sensor when it started, and whether
// FlowGuard has tripped
const summary = computed(() => {
  const { sensor_type: type, twolevel_active: twolevel, gate, unit, encoder } = flow.history.header,
    encoderView = flow.view === 'encoder',
    trip = flow.history.trips.at(-1),
    other = flow.history.otherTrips?.at(-1),
    stream = flow.showingLog || flow.source === 'stream'
  return [
    flow.showingLog ? t('Panels.FlowGraph.File', { name: flow.logName }) : !page.offline && t('Panels.FlowGraph.Live'),
    stream && gate !== undefined && t('Panels.FlowGraph.Gate', { gate }),
    stream && unit,
    encoderView && t('Panels.FlowGraph.EncoderNamed', { name: encoder?.name ?? '' }).trim(),
    !encoderView &&
      type &&
      (twolevel ? t('Panels.FlowGraph.SensorTwoLevel', { type }) : t('Panels.FlowGraph.Sensor', { type })),
    trip && t('Panels.FlowGraph.Tripped', { kind: trip.kind.toLocaleUpperCase() }),
    // A trip the gate's other detector made is said too, with which it was: its graph is the one to look at
    other &&
      (encoderView
        ? t('Panels.FlowGraph.TrippedBuffer', { kind: other.kind.toLocaleUpperCase() })
        : t('Panels.FlowGraph.TrippedEncoder', { kind: other.kind.toLocaleUpperCase() })),
  ]
    .filter(Boolean)
    .join(' · ')
})
// What tripped FlowGuard is said under the legend, and only while it matters: while a trip is pointed at on the
// graph, or near enough, and while a printer that is followed still says it has tripped, which Happy Hare does for
// as long as the print it paused is paused
const TRIP_REACH_PX = 12,
  // How long a trip pointed at goes on being said once the pointer has left the graph: time to reach its link
  TRIP_LINGER_MS = 1500
const perPixel = ref(0)
function pointedAt(time: number | null, seconds: number) {
  flow.pointed = time
  perPixel.value = seconds
}
// What tripped, and where: the gate a recorded trip was on, or the unit a printer's own trip is in
type Said = { kind: string; reason: string; gate?: number; unit?: string; detector: FlowView | null }
// The detector is named where it is not the one whose graph is drawn
const pointedTrip = computed<Said | null>(() => {
  const trip = flow.pointed === null ? null : tripNear(flow.history, flow.pointed, TRIP_REACH_PX * perPixel.value)
  if (!trip) return null
  const drawn = flow.view,
    detector = trip.other ? (drawn === 'encoder' ? 'buffer' : 'encoder') : null
  return { kind: trip.kind, reason: trip.reason, gate: trip.gate, detector }
})
const standingTrip = computed<Said | null>(() => {
  // The printer's own status, as the dials have it: a step of telemetry being played does not carry it
  const metered = live.value ? published.value?.metered : null,
    flowguard = metered?.flow?.flowguard
  if (!flowguard?.trigger) return null
  const by: FlowView = flowguard.source === 'encoder' ? 'encoder' : 'buffer'
  return {
    kind: flowguard.trigger,
    reason: flowguard.reason ?? '',
    // The unit the printer has selected, which is the one that tripped: not that of the gate whose graph is chosen
    unit: metered?.unit ?? '',
    detector: flow.views.length > 1 && by !== flow.view ? by : null,
  }
})
// The trip last pointed at, kept while the pointer is on what says it and for a moment after it leaves the graph
const lingering = ref<Said | null>(null),
  overBanner = ref(false)
let fading: ReturnType<typeof setTimeout> | null = null
watch(pointedTrip, (trip, before) => {
  if (fading) clearTimeout(fading)
  fading = null
  if (trip) lingering.value = trip
  else if (flow.pointed !== null) lingering.value = null
  else if (before)
    fading = setTimeout(() => {
      fading = null
      if (!overBanner.value) lingering.value = null
    }, TRIP_LINGER_MS)
})
function leftBanner() {
  overBanner.value = false
  if (!fading && !pointedTrip.value) lingering.value = null
}
const banner = computed(() => pointedTrip.value ?? lingering.value ?? standingTrip.value)
// What tripped it, with the parameter it names a link to that parameter while there is a printer to ask for it
const reason = computed(() => reasonParts(banner.value?.reason ?? ''))
// The unit of the printer followed that holds the gate it tripped on, for the link to look in: -1 where it has none,
// as a log of another printer's may
const tripUnit = computed(() => {
  const layouts = published.value?.state.unit_layouts,
    said = banner.value
  return said?.unit !== undefined
    ? (layouts ?? []).findIndex((unit) => unit.name === said.unit)
    : gateUnit(layouts, said?.gate ?? flow.history.header.gate)
})

// What the legend's Trip says when pointed at: a trip the gate's other detector made is said to be that one's
const otherTip = computed(() =>
  flow.view === 'encoder' ? t('Panels.FlowGraph.Tips.TripBuffer') : t('Panels.FlowGraph.Tips.TripEncoder'),
)
const tripTip = computed(() =>
  [marks.value.trip && t('Panels.FlowGraph.Tips.Trip'), marks.value.otherTrip && otherTip.value]
    .filter(Boolean)
    .join('\n'),
)
// Whether it is the printer being followed that is drawn, which a dot beside the summary then says
const live = computed(() => !flow.showingLog && !page.offline)
// The gate to draw, as the list has it: none is the one that is loaded
const FOLLOW = 'follow'
// The triangle opens the list as a press anywhere on it does, and closes one that was open
const gateSelect = ref<HTMLSelectElement | null>(null),
  gateWasOpen = ref(false)
function gateOpen() {
  try {
    return Boolean(gateSelect.value?.matches(':open'))
  } catch {
    return false // A browser without the selector
  }
}
const choice = computed({
  get: () => (flow.chosen === null ? FOLLOW : String(flow.chosen)),
  set: (value) => flow.choose(value === FOLLOW ? null : Number(value)),
})

// What following reads as: the gate being followed while it is
const following = computed(() => {
  const gate = flow.history.header.gate
  return flow.chosen === null && gate !== undefined
    ? t('Panels.FlowGraph.Following', { gate })
    : t('Panels.FlowGraph.Follow')
})
// The list's widest entry, which gives the list its width: it is then the same whatever is chosen
const widest = computed(() =>
  t('Panels.FlowGraph.Following', { gate: Math.max(...flow.gates, flow.history.header.gate ?? 0) }),
)

const readout = computed(() =>
  flow.pointed === null ? null : flowReadout(flow.history, flow.pointed, ui.debug.flowDebug),
)
// The two graphs a gate with a buffer and an encoder has, as the switch between them names them
const VIEW_NAMES: Record<FlowView, MessageKey> = {
  buffer: key('Panels.FlowGraph.ViewBuffer'),
  encoder: key('Panels.FlowGraph.ViewEncoder'),
}

function picked() {
  const file = picker.value?.files?.[0]
  if (file) flow.load(file)
  picker.value!.value = ''
}
function save() {
  const url = URL.createObjectURL(new Blob([flow.saved()], { type: 'application/x-ndjson' }))
  const link = document.createElement('a')
  link.href = url
  link.download = flow.savedName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
// A log is loaded to be looked at
watch(
  () => flow.opened,
  () => panel.value?.expand(),
)
// Folded away it has no list to choose a gate from: it follows again, and its heading says what that is
watch(
  () => panel.value?.collapsed,
  (collapsed) => collapsed && flow.chosen !== null && flow.choose(null),
)
</script>

<template>
  <Panel
    id="flow-graph"
    ref="panel"
    class="card"
    panel="flow-graph"
    :name="t('Panels.FlowGraph.Title')"
    start-collapsed
    heading-class=""
    @dragover="recordingDrop.dragover"
    @dragleave="recordingDrop.dragleave"
    @drop="recordingDrop.drop"
  >
    <template #heading>
      <h2 :data-short="t('Panels.FlowGraph.Short')">{{ t('Panels.FlowGraph.Title') }}</h2>
      <span class="flow-summary" role="status" :class="{ live }">{{ summary }}</span>
    </template>
    <div class="flow-tools">
      <label v-if="!flow.showingLog && flow.source === 'stream' && flow.gates.length" class="flow-gate">
        {{ t('Panels.FlowGraph.GateLabel') }}
        <span class="flow-gate-choice">
          <span class="flow-gate-widest" aria-hidden="true">{{ widest }}</span>
          <select ref="gateSelect" v-model="choice" :aria-description="t('Panels.FlowGraph.GateTip')">
            <option :value="FOLLOW">{{ following }}</option>
            <option v-for="gate in flow.gates" :key="gate" :value="String(gate)">
              {{ t('Panels.FlowGraph.Gate', { gate }) }}
            </option>
          </select>
          <!-- The tooltip is the triangle's alone, as the URL's is: over the title or the list it would be in the way -->
          <span
            class="flow-gate-arrow"
            aria-hidden="true"
            :data-tooltip="t('Panels.FlowGraph.GateTip')"
            @pointerdown="gateWasOpen = gateOpen()"
            @click="gateWasOpen || gateSelect?.showPicker?.()"
          ></span>
        </span>
      </label>
      <span
        v-if="flow.views.length > 1"
        class="flow-buttons flow-view"
        role="group"
        :aria-label="t('Panels.FlowGraph.ViewLabel')"
        :data-tooltip="t('Panels.FlowGraph.ViewTip')"
      >
        <button
          v-for="view in flow.views"
          :key="view"
          type="button"
          :aria-pressed="flow.view === view"
          @click="flow.setView(view)"
        >
          {{ t(VIEW_NAMES[view]) }}
        </button>
      </span>
      <div class="flow-buttons flow-files">
        <button
          v-if="flow.showingLog"
          type="button"
          :data-tooltip="t('Panels.FlowGraph.CloseFileTip')"
          @click="flow.closeFile()"
        >
          {{ page.offline ? t('Panels.FlowGraph.Recording') : t('Panels.FlowGraph.Live') }}
        </button>
        <button type="button" :data-tooltip="t('Panels.FlowGraph.LoadTip')" @click="picker?.click()">
          {{ t('Panels.FlowGraph.Load') }}
        </button>
        <button type="button" :disabled="!present" @click="save">{{ t('Common.Save') }}</button>
        <input ref="picker" type="file" accept=".jsonl,.json,.log,.txt" hidden @change="picked" />
      </div>
    </div>
    <p v-if="!present" class="flow-empty">{{ t('Panels.FlowGraph.Empty') }}</p>
    <template v-else>
      <FlowGraph v-slot="{ left, width }" @hover="pointedAt">
        <div class="flow-readout" aria-live="off" :style="{ marginLeft: `${left}px`, width: `${width}px` }">
          <template v-if="readout">
            <span>{{ t('Panels.FlowGraph.ReadTime', { seconds: readout.time.toFixed(1) }) }}</span>
            <span>{{
              t('Panels.FlowGraph.ReadDistance', { mm: (flow.signed ? readout.signed : readout.mm).toFixed(1) })
            }}</span>
            <span v-for="{ name, value } in readout.values" :key="name" class="flow-value" :data-trace="name"
              >{{ named(name) }} <b>{{ value.toFixed(tracePlaces(name)) }}</b></span
            >
            <span v-if="readout.active === false">{{ t('Panels.FlowGraph.NotActive') }}</span>
          </template>
          <template v-else>{{ t('Panels.FlowGraph.Hint') }}</template>
        </div>
      </FlowGraph>
      <div class="flow-legend">
        <!-- The usual traces, then the marks, then the debug traces where they are asked for -->
        <template v-for="(names, at) in legend" :key="at">
          <button
            v-for="name in names"
            :key="name"
            type="button"
            class="flow-key"
            :data-trace="name"
            :data-tooltip="t(TRACE_INFO[name].tip)"
            :aria-pressed="!flow.hidden.includes(name)"
            @click="flow.toggle(name)"
          >
            <svg viewBox="0 0 22 8" aria-hidden="true"><path class="flow-line" :data-trace="name" d="M1 4H21" /></svg
            >{{ named(name) }}
          </button>
          <span
            v-for="name in names.filter((name) => idle && WATCHED.includes(name))"
            :key="`${name} idle`"
            class="flow-key"
            :data-tooltip="t('Panels.FlowGraph.Tips.NotActive')"
            ><svg viewBox="0 0 22 8" aria-hidden="true">
              <path class="flow-line idle" :data-trace="name" d="M1 4H21" /></svg
            ><!-- Straight after the trace it is of, whose name says FlowGuard, it need not say it again -->{{
              names.at(-1) === name && name === 'headroom'
                ? t('Panels.FlowGraph.NotActiveShort')
                : t('Panels.FlowGraph.NotActive')
            }}</span
          >
          <template v-if="at === 0">
            <span v-if="marks.autotune" class="flow-key" :data-tooltip="t('Panels.FlowGraph.Tips.Autotune')"
              ><svg viewBox="0 0 10 8" aria-hidden="true"><circle class="flow-autotune" cx="5" cy="4" r="3" /></svg
              >{{ t('Panels.FlowGraph.Autotune') }}</span
            >
            <span v-if="marks.note" class="flow-key" :data-tooltip="t('Panels.FlowGraph.Tips.RdNote')"
              ><svg viewBox="0 0 10 8" aria-hidden="true"><path class="flow-note" d="M2 1l6 6m0 -6l-6 6" /></svg
              >{{ t('Panels.FlowGraph.RdNote') }}</span
            >
            <span v-if="marks.trip || marks.otherTrip" class="flow-key" :data-tooltip="tripTip"
              ><svg viewBox="0 0 10 8" aria-hidden="true">
                <path class="flow-trip" :class="{ other: !marks.trip }" d="M5 -1V6" />
                <circle
                  class="flow-trip-dot"
                  :class="{ other: !marks.trip }"
                  cx="5"
                  :cy="marks.trip ? 7 : 6.5"
                  :r="marks.trip ? 2 : 1.5"
                /></svg
              >{{ t('Panels.FlowGraph.Trip') }}</span
            >
            <span v-if="marks.reset" class="flow-key" :data-tooltip="t('Panels.FlowGraph.Tips.Reset')"
              ><svg viewBox="0 0 10 8" aria-hidden="true"><path class="flow-reset" d="M5 0V8" /></svg
              >{{ t('Panels.FlowGraph.Reset') }}</span
            >
          </template>
        </template>
      </div>
      <!-- What tripped FlowGuard, under the legend so that nothing above it moves when it comes and goes -->
      <p
        v-if="banner"
        class="flow-banner"
        role="status"
        @click="followParameterLink"
        @keydown="followParameterLink"
        @pointerenter="overBanner = true"
        @pointerleave="leftBanner"
      >
        <strong>{{
          banner.detector === 'encoder'
            ? t('Panels.FlowGraph.BannerEncoder', { kind: banner.kind.toLocaleUpperCase() })
            : banner.detector === 'buffer'
              ? t('Panels.FlowGraph.BannerBuffer', { kind: banner.kind.toLocaleUpperCase() })
              : banner.kind.toLocaleUpperCase()
        }}</strong>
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
      <p v-if="!flow.showingLog && flow.source === 'status'" class="flow-note-line">
        {{ t('Panels.FlowGraph.LiveLimits') }}
      </p>
    </template>
  </Panel>
</template>
