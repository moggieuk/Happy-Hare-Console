<!--
  Happy Hare Console
  Scene part: devices on the path

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: What stays in place of the devices on the path: the gates' scanner name, the encoder's offset from the
        gate endstop, and the sync-feedback buffer. The encoder and the scanners themselves are raised above the
        spools

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onMounted, onUpdated, ref } from 'vue'
import BufferView from './BufferView.vue'
import Td1Label from './Td1Label.vue'
import type { devices } from '../model/devices.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: ReturnType<typeof devices>['deviceDrawing'] }>()
// The value sits under its label, centered on it once the label has been measured
const title = ref<SVGTSpanElement | null>(null),
  titleLength = ref(0)
function measure() {
  titleLength.value = title.value?.getComputedTextLength?.() ?? 0
}
onMounted(measure)
onUpdated(measure)
</script>

<template>
  <g v-if="drawing.scannerLabel" data-part="td1-label" font-size="10">
    <Td1Label v-bind="drawing.scannerLabel" />
  </g>
  <g v-if="drawing.buffer && drawing.bufferFirst" data-part="buffer-layer" :opacity="drawing.buffer.shown">
    <BufferView :buffer="drawing.buffer" />
  </g>
  <g v-if="drawing.offset" id="encoder-offset" fill="var(--scene-muted, #6e8190)" font-size="10">
    <path :d="drawing.offset.d" fill="none" stroke="var(--scene-border, #96abba)" />
    <text
      v-bind="drawing.offset.link"
      :x="drawing.offset.x"
      :y="drawing.offset.y"
      text-anchor="end"
      dominant-baseline="middle"
    >
      <tspan ref="title" class="encoder-offset-title">{{ t('Scene.EncoderOffsetTitle') }}</tspan>
      <tspan class="encoder-offset-value" :x="drawing.offset.x - titleLength / 2" dy="13" text-anchor="middle">{{
        drawing.offset.value
      }}</tspan>
    </text>
  </g>
  <g v-if="drawing.buffer && !drawing.bufferFirst" data-part="buffer-layer" :opacity="drawing.buffer.shown">
    <BufferView :buffer="drawing.buffer" />
  </g>
</template>
