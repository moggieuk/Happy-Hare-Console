<!--
  Happy Hare Console
  Scene part: the gears

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The MMU's gear wheels and the extruder's, turned by how far each has driven the filament

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { gears } from '../model/indicators.ts'

defineProps<{ wheels: ReturnType<typeof gears>['gearDrawing'] }>()
</script>

<template>
  <g
    v-for="(wheel, index) in wheels"
    :key="index"
    :data-part="`${wheel.type}-wheel`"
    :opacity="wheel.opacity"
    :transform="`translate(${wheel.x} ${wheel.y}) rotate(${wheel.angle}) scale(.75)`"
  >
    <circle r="19" fill="var(--scene-gear, #d8e4ed)" stroke="var(--scene-border, #6d899f)" />
    <path d="M-14 0 H14 M0 -14 V14" stroke="var(--scene-spoke, #526f86)" />
    <circle class="gear-center" r="3" fill="var(--scene-spoke, #526f86)" />
  </g>
</template>
