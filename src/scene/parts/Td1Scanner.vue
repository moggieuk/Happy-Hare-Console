<!--
  Happy Hare Console
  Scene part: a TD-1 scanner

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A TD-1 scanner on a tube: its housing across the tube around the lens, and its name where there is room

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject } from 'vue'
import Td1Label from './Td1Label.vue'
import Td1Lens from './Td1Lens.vue'
import { SCENE_MENU } from './keys.ts'
import { td1Opacity, td1Tooltip } from '../td1.ts'
import type { devices } from '../model/devices.ts'

defineProps<{ place: ReturnType<typeof devices>['deviceDrawing']['scanners'][number] }>()
const menu = inject(SCENE_MENU, () => {})
</script>

<template>
  <g
    data-part="td1"
    :data-gate="place.scanner.gate"
    :data-shared="String(place.scanner.shared)"
    :data-tooltip="td1Tooltip(place.scanner)"
    :opacity="td1Opacity(place.scanner, place.lit)"
    font-size="10"
    @click="menu({ gate: place.scanner.gate }, $event)"
  >
    <g :transform="place.angle ? `rotate(${place.angle.toFixed(1)} ${place.x} ${place.y})` : undefined">
      <!-- A grey the scene shows through, so the housing sits as well on a light page as on a dark one -->
      <rect
        :x="place.x - 14"
        :y="place.y - 9"
        width="28"
        height="18"
        rx="4"
        fill="#9e9e9e"
        fill-opacity="0.4"
        stroke="#808080"
      />
      <Td1Lens :x="place.x" :y="place.y" :color="place.scanner.color" />
    </g>
    <Td1Label
      v-if="place.label ?? true"
      :x="place.x + 20 * place.side"
      :y="place.y"
      :side="place.side"
      :td="place.scanner.td"
    />
  </g>
</template>
