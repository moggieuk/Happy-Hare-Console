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
import type { parking } from '../model/references.ts'

defineProps<{ dimensions: ReturnType<typeof parking>['parkingDrawing'] }>()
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
    <text v-bind="dimension.link" :x="dimension.x" :y="dimension.y" text-anchor="start" dominant-baseline="middle">
      {{ dimension.title }}
    </text>
  </g>
</template>
