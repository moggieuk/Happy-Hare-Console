<!--
  Happy Hare Console
  Toolhead movement panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The chart of where the toolhead is and has been, with its readout and notes

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { followParameterLink } from '../composables/useParameterLink'
import {
  keyPositions,
  heightMarks,
  toolheadMapChart,
  textScale,
  nameRoom,
  positionText,
  parkStatus,
} from '../core/toolhead-map.ts'
import type { OriginCorner } from '../core/settings.ts'
import { toolheadSource } from '../core/view-model.ts'
import { useSettings } from '../stores/settings'
import { t } from '../composables/useI18n'

const settings = useSettings(),
  frame = useFrame()
const map = ref<SVGSVGElement | null>(null)
const shown = reactive({ present: false, readout: '', status: '', note: '', viewBox: '0 0 1 1', markup: '', text: 1 })
let drawn = ''
function render() {
  const view = frame.value
  if (!view || !map.value) return
  const store = engine().store,
    source = toolheadSource(store, view, engine().toolheadTrail()),
    corner = settings.values.originCorner
  const zMarks = source ? heightMarks(source.macros) : []
  // What it parked for is Happy Hare's to say, and a recording does not hold it
  const parked = source
    ? parkStatus(
        source.macros,
        store.viewMode === 'live' ? source.operation : '',
        Number(view.state?.filament?.retracted_length) || 0,
      )
    : ''
  const inputs = source && {
    limits: source.limits,
    origin: source.origin,
    markers: keyPositions(source.macros, source.limits),
    path: source.path,
    head: source.head,
    zMarks,
    flipX: corner.endsWith('right'),
    flipY: corner.startsWith('rear'),
    text: Number(textScale(map.value.clientWidth, map.value.clientHeight, source.limits, nameRoom(zMarks)).toFixed(2)),
  }
  const key = JSON.stringify([inputs, source?.note, parked])
  if (key === drawn) return
  drawn = key
  shown.present = Boolean(source)
  if (!source || !inputs) return
  Object.assign(shown, {
    readout: positionText(source.head),
    status: parked,
    note: source.note || '',
    text: inputs.text,
    ...toolheadMapChart(inputs),
  })
}
watch([frame, () => settings.values.originCorner], render)
// The names keep their size as the chart narrows, so it is drawn again at its new width
let resized: ResizeObserver | null = null
onMounted(() => {
  resized = new ResizeObserver(render)
  resized.observe(map.value!)
})
onBeforeUnmount(() => resized?.disconnect())
</script>

<template>
  <Panel
    id="toolhead-movement"
    class="card collapsible"
    panel="toolhead-movement"
    :name="t('Panels.Toolhead.Title')"
    start-collapsed
    heading-class=""
    :hidden="!shown.present"
  >
    <template #heading>
      <h2 :data-short="t('Panels.Toolhead.Short')">{{ t('Panels.Toolhead.Title') }}</h2>
      <span id="thm-status" class="thm-status" role="status">{{ shown.status }}</span>
      <label class="thm-corner"
        >{{ t('Panels.Toolhead.Origin') }}
        <select
          id="thm-corner"
          :value="settings.values.originCorner"
          :aria-label="t('Panels.Toolhead.OriginLabel')"
          @change="settings.set('originCorner', ($event.target as HTMLSelectElement).value as OriginCorner)"
        >
          <option value="front-left">{{ t('Panels.Toolhead.FrontLeft') }}</option>
          <option value="front-right">{{ t('Panels.Toolhead.FrontRight') }}</option>
          <option value="rear-left">{{ t('Panels.Toolhead.RearLeft') }}</option>
          <option value="rear-right">{{ t('Panels.Toolhead.RearRight') }}</option>
        </select>
      </label>
    </template>
    <div id="thm-readout" class="thm-readout">{{ shown.readout }}</div>
    <p id="thm-note" :hidden="!shown.note">{{ shown.note }}</p>
    <svg
      id="thm-map"
      ref="map"
      role="img"
      :aria-label="t('Panels.Toolhead.MapLabel')"
      :viewBox="shown.viewBox"
      :style="{ '--thm-text': shown.text }"
      @click="followParameterLink"
      @keydown="followParameterLink"
      v-html="shown.markup"
    />
  </Panel>
</template>
