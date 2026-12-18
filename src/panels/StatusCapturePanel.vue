<!--
  Happy Hare Console
  Status capture panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: List the status updates a subscription delivered, with a timeline to return to one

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
import { useCapture } from '../stores/capture'
import { usePage } from '../stores/page'
import { useSettings } from '../stores/settings'
import { t } from '../composables/useI18n'

const recordingDrop = useRecordingDrop()
const page = usePage(),
  capture = useCapture(),
  settings = useSettings()
const list = ref<HTMLElement | null>(null)
const about = computed(() =>
  t('Panels.StatusCapture.About', { count: settings.values.statusHistory.toLocaleString('en-US') }),
)
// A list already at its end follows the updates added to it
watch(
  () => capture.groups,
  async () => {
    const box = list.value
    if (!box || box.scrollHeight - box.scrollTop - box.clientHeight >= 32) return
    await nextTick()
    box.scrollTop = box.scrollHeight
  },
)
// The update of the step shown is brought into view when it is not simply the latest
watch(
  () => [capture.selected, capture.reveal],
  async () => {
    if (!capture.reveal) return
    await nextTick()
    const view = list.value,
      row = view?.querySelector('.capture-group.selected')
    if (!view || !row) return
    const box = row.getBoundingClientRect(),
      bounds = view.getBoundingClientRect()
    if (box.top < bounds.top) view.scrollTop -= bounds.top - box.top
    else if (box.bottom > bounds.bottom) view.scrollTop += box.bottom - bounds.bottom
  },
)
// A step of the capture shown from its row in the list
function chosen(event: MouseEvent, seq: number | null) {
  if (seq !== null && !(event.target as Element).closest('summary')) engine().seekStatus(seq)
}
</script>

<template>
  <Panel
    id="status-capture-card"
    class="card"
    panel="trace"
    view="status-capture"
    :name="t('Panels.StatusCapture.Title')"
    heading-class="trace-heading"
    :hidden="!page.ready || page.viewMode !== 'live'"
    v-on="recordingDrop"
  >
    <template #heading
      ><h2 id="capture-title" tabindex="0" :data-tooltip="about" :aria-description="about">
        {{ t('Panels.StatusCapture.Title') }}
      </h2></template
    >
    <div id="status-capture" ref="list" role="log" :aria-label="t('Panels.StatusCapture.Title')">
      <div
        v-for="(group, at) in capture.groups"
        :key="group.seq ?? `at-${at}`"
        v-memo="[group, group.seq !== null && capture.selected === group.seq]"
        class="capture-group"
        :class="{ 'capture-initial': group.initial, selected: group.seq !== null && capture.selected === group.seq }"
        :data-seq="group.seq ?? undefined"
        @click="chosen($event, group.seq)"
      >
        <span class="capture-time"
          ><template v-if="group.seq !== null"
            ><span class="capture-seq">{{ group.seq }}</span> · </template
          >{{ group.time }}</span
        >
        <div class="capture-body">
          <StatusRow
            v-for="row in group.rows"
            :key="row.heading"
            :heading="row.heading"
            :fields="row.fields"
            :note="row.note"
          />
        </div>
      </div>
    </div>
    <div class="trace-footer">
      <div class="controls timeline-control" :class="{ 'has-labels': capture.ticks.some((tick) => tick.label) }">
        <input
          id="status-timeline"
          :aria-label="t('Panels.StatusCapture.Position')"
          type="range"
          min="0"
          :max="capture.last"
          :value="capture.index"
          @input="engine().seekStatusIndex(Number(($event.target as HTMLInputElement).value))"
        />
        <div id="status-ticks" class="slider-ticks" aria-hidden="true"><TimelineTicks :ticks="capture.ticks" /></div>
      </div>
      <button
        id="save-status"
        type="button"
        :aria-label="t('Panels.StatusCapture.SaveLabel')"
        :disabled="!capture.count"
        @click="engine().saveStatus()"
      >
        {{ t('Common.Save') }}
      </button>
    </div>
  </Panel>
</template>
