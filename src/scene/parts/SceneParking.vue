<!--
  Happy Hare Console
  Scene part: parking dimensions

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Where an unload and a preload park the filament, each measured from its own endstop, and the MMU
        cutter's blade

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onMounted, onUpdated, ref } from 'vue'
import type { parking } from '../model/references.ts'

defineProps<{ dimensions: ReturnType<typeof parking>['parkingDrawing'] }>()
// Each value sits under its label, centered on it once the label has been measured
const titles = ref<SVGTSpanElement[]>([]),
  lengths = ref<number[]>([])
function measure() {
  const measured = titles.value.map((title) => title.getComputedTextLength?.() ?? 0)
  if (measured.join() !== lengths.value.join()) lengths.value = measured
}
onMounted(measure)
onUpdated(measure)
</script>

<template>
  <g
    v-for="(dimension, index) in dimensions"
    :key="index"
    class="parking-dimension"
    :data-part="dimension.part"
    :data-endstop="dimension.endstop ?? undefined"
    :data-open="dimension.open ? 'true' : undefined"
    fill="var(--scene-muted, #6e8190)"
    font-size="10"
  >
    <path :d="dimension.d" fill="none" stroke="var(--scene-border, #96abba)" />
    <text
      v-bind="dimension.link"
      :x="dimension.x"
      :y="dimension.y - (dimension.value ? 6.5 : 0)"
      text-anchor="start"
      dominant-baseline="middle"
    >
      <tspan ref="titles" class="parking-title">{{ dimension.title }}</tspan>
      <tspan
        v-if="dimension.value"
        class="parking-value"
        :x="dimension.x + (lengths[index] ?? 0) / 2"
        dy="13"
        text-anchor="middle"
        >{{ dimension.value }}</tspan
      >
    </text>
  </g>
</template>
