<!--
  Happy Hare Console
  Movement trace panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: List the steps of the telemetry, with a timeline to go to one

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import StatusRow from '../components/StatusRow.vue'
import TimelineTicks from '../components/TimelineTicks.vue'
import { engine } from '../composables/useEngine'
import { useRecordingDrop } from '../composables/useRecordingDrop'
import { useFrame } from '../composables/useFrame'
import { connectionControls } from '../core/telemetry-stream.ts'
import { usePage } from '../stores/page'
import { useSettings } from '../stores/settings'
import { useTrace } from '../stores/trace'
import { t } from '../composables/useI18n'

const page = usePage(),
  trace = useTrace(),
  settings = useSettings(),
  frame = useFrame()
const list = ref<HTMLElement | null>(null)
const recordingDrop = useRecordingDrop()
const about = computed(() => t('Panels.Trace.About', { count: settings.values.statusHistory.toLocaleString('en-US') }))
const save = computed(() =>
  connectionControls({
    kind: page.kind,
    offline: page.offline,
    connected: page.connected,
    viewMode: page.viewMode,
    telemetryAvailable: page.telemetryAvailable,
    records: page.records,
  }),
)
// The step shown is scrolled to if it is out of sight
watch(
  () => [trace.selected, trace.rows],
  async () => {
    await nextTick()
    const view = list.value,
      row = view?.querySelector(`:scope > [data-seq="${trace.selected}"]`)
    if (!view || !row) return
    const box = row.getBoundingClientRect(),
      bounds = view.getBoundingClientRect()
    if (box.top < bounds.top) view.scrollTop -= bounds.top - box.top
    else if (box.bottom > bounds.bottom) view.scrollTop += box.bottom - bounds.bottom
  },
)
</script>

<template>
  <Panel
    class="card"
    panel="trace"
    :name="t('Panels.Trace.Title')"
    heading-class="trace-heading"
    :hidden="page.ready && page.viewMode === 'live'"
    v-on="recordingDrop"
  >
    <template #heading>
      <h2
        id="trace-title"
        tabindex="0"
        :data-short="t('Panels.Trace.Short')"
        :data-tooltip="about"
        :aria-description="about"
      >
        {{ t('Panels.Trace.Title') }}
      </h2>
      <label class="trace-options"
        ><input
          id="show-internal"
          v-model="trace.showDetails"
          type="checkbox"
          :data-tooltip="t('Panels.Trace.ShowInternalTooltip')"
        />{{ t('Panels.Trace.ShowInternal') }}</label
      >
    </template>
    <div id="trace" ref="list" role="log">
      <component
        :is="row.internal ? 'details' : 'div'"
        v-for="row in trace.rows"
        :key="row.seq"
        v-memo="[row, trace.selected === row.seq]"
        :class="[row.internal ? 'trace-internal' : 'trace-event', { selected: trace.selected === row.seq }]"
        :data-seq="row.seq"
        :aria-current="trace.selected === row.seq ? 'step' : undefined"
      >
        <template v-if="row.internal">
          <summary :data-tooltip="row.tooltip">
            {{ row.lead }}<span class="trace-type" data-type="internal">{{ t('Panels.Trace.Internal') }}</span
            >{{ row.text }}
          </summary>
          <div v-if="row.body?.changes" class="capture-body trace-changes">
            <StatusRow
              v-for="[heading, fields] in row.body.changes"
              :key="heading"
              :heading="heading"
              :fields="fields"
            />
          </div>
          <pre v-else>{{ row.body?.json }}</pre>
        </template>
        <template v-else>
          <button :data-tooltip="row.tooltip" @click="engine().seekStep(row.seq)">
            {{ row.lead }}<span class="trace-type" :data-type="row.kind">{{ row.type }}</span
            ><template v-if="row.heading !== undefined">
              · <strong>{{ row.heading }}</strong><span class="trace-details">{{ row.details }}</span
              ><span v-if="row.toolhead" class="trace-toolhead">{{ row.toolhead }}</span></template
            ><template v-else>{{ row.text }}</template>
          </button>
          <details v-if="row.telemetry" class="trace-telemetry" :data-seq="row.seq">
            <summary>{{ t('Panels.Trace.TelemetryDetails') }}</summary>
            <div v-if="row.telemetry.changes" class="capture-body trace-changes">
              <StatusRow
                v-for="[heading, fields] in row.telemetry.changes"
                :key="heading"
                :heading="heading"
                :fields="fields"
              />
            </div>
            <pre v-else>{{ row.telemetry.json }}</pre>
          </details>
        </template>
      </component>
    </div>
    <div class="trace-footer">
      <div class="controls timeline-control" :class="{ 'has-labels': trace.ticks.some((tick) => tick.label) }">
        <input
          id="timeline"
          :aria-label="t('Panels.Trace.Position')"
          type="range"
          min="0"
          :max="Math.max(0, (frame?.count ?? 1) - 1)"
          :value="frame?.timelineValue ?? 0"
          @input="engine().seek(Number(($event.target as HTMLInputElement).value))"
        />
        <div id="toolchange-ticks" aria-hidden="true"><TimelineTicks :ticks="trace.ticks" /></div>
      </div>
      <button
        id="save-motion"
        type="button"
        :aria-label="t('Panels.Trace.SaveLabel')"
        :hidden="!save.save"
        :disabled="!save.saveEnabled"
        @click="engine().saveTelemetry()"
      >
        {{ t('Common.Save') }}
      </button>
    </div>
  </Panel>
</template>
