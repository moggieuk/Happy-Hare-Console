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
import { TRACE_INFO, WATCHED, flowReadout, shownTraces, tracePlaces } from '../core/flow-graph.ts'
import type { FlowView, TraceName } from '../core/flow-history.ts'
import type { MessageKey } from '../core/i18n.ts'
import { key } from '../core/i18n.ts'
import { useFlowGraph } from '../stores/flowGraph'
import { usePage } from '../stores/page'
import { useUi } from '../stores/ui'
import { t } from '../composables/useI18n'

const flow = useFlowGraph(),
  ui = useUi(),
  page = usePage()
// What the zoom buttons are marked with
const SIGNS = { in: '+', out: '−' }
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
}))
// What is drawn: the file or the gate, what the controller said of its sensor when it started, and whether
// FlowGuard has tripped
const summary = computed(() => {
  const { sensor_type: type, twolevel_active: twolevel, gate, tool, unit, encoder } = flow.history.header,
    encoderView = flow.view === 'encoder',
    trip = flow.history.trips.at(-1),
    stream = flow.showingLog || flow.source === 'stream'
  return [
    flow.showingLog ? t('Panels.FlowGraph.File', { name: flow.logName }) : !page.offline && t('Panels.FlowGraph.Live'),
    stream && gate !== undefined && t('Panels.FlowGraph.Gate', { gate }),
    stream && tool !== undefined && t('Panels.FlowGraph.Tool', { tool }),
    stream && unit,
    !flow.showingLog &&
      flow.source === 'stream' &&
      gate !== undefined &&
      (flow.loaded ? t('Panels.FlowGraph.Loaded') : t('Panels.FlowGraph.NotLoaded')),
    encoderView && t('Panels.FlowGraph.EncoderNamed', { name: encoder?.name ?? '' }).trim(),
    !encoderView &&
      type &&
      (twolevel ? t('Panels.FlowGraph.SensorTwoLevel', { type }) : t('Panels.FlowGraph.Sensor', { type })),
    trip && t('Panels.FlowGraph.Tripped', { kind: trip.kind.toLocaleUpperCase() }),
  ]
    .filter(Boolean)
    .join(' · ')
})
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

// What following reads as: the tool being followed while it is, since the graph no longer names it
const following = computed(() => {
  const tool = flow.history.header.tool
  return flow.chosen === null && tool !== undefined
    ? t('Panels.FlowGraph.Following', { tool })
    : t('Panels.FlowGraph.Follow')
})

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
      <div class="flow-buttons">
        <button
          type="button"
          :aria-label="t('Panels.FlowGraph.ZoomInLabel')"
          :disabled="!present"
          @click="flow.zoomBy(0.5)"
        >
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
      <label v-if="!flow.showingLog && flow.source === 'stream' && flow.gates.length" class="flow-gate">
        {{ t('Panels.FlowGraph.GateLabel') }}
        <span class="flow-gate-choice">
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
      <label v-if="flow.view !== 'encoder'"
        ><input v-model="flow.ticks" type="checkbox" />{{ t('Panels.FlowGraph.Ticks') }}</label
      >
      <label :data-tooltip="t('Panels.FlowGraph.SignedTip')"
        ><input v-model="flow.signed" type="checkbox" />{{ t('Panels.FlowGraph.Signed') }}</label
      >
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
    <p v-if="flow.error" class="flow-note-line error" role="alert">{{ flow.error }}</p>
    <p v-if="!present" class="flow-empty">{{ t('Panels.FlowGraph.Empty') }}</p>
    <template v-else>
      <FlowGraph v-slot="{ left, width }" @hover="flow.pointed = $event">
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
            >{{ t('Panels.FlowGraph.NotActive') }}</span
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
            <span v-if="marks.trip" class="flow-key" :data-tooltip="t('Panels.FlowGraph.Tips.Trip')"
              ><svg viewBox="0 0 10 8" aria-hidden="true">
                <path class="flow-trip" d="M5 -1V6" />
                <circle class="flow-trip-dot" cx="5" cy="7" r="2" /></svg
              >{{ t('Panels.FlowGraph.Trip') }}</span
            >
            <span v-if="marks.reset" class="flow-key" :data-tooltip="t('Panels.FlowGraph.Tips.Reset')"
              ><svg viewBox="0 0 10 8" aria-hidden="true"><path class="flow-reset" d="M5 0V8" /></svg
              >{{ t('Panels.FlowGraph.Reset') }}</span
            >
          </template>
        </template>
      </div>
      <p v-if="!flow.showingLog && flow.source === 'status'" class="flow-note-line">
        {{ t('Panels.FlowGraph.LiveLimits') }}
      </p>
    </template>
  </Panel>
</template>
