<!--
  Happy Hare Console
  Scene part: the end of the Bowden and the sync indicators

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The fade that ends the filament at the selected spool, and the marks that say the gears are synced or
        gripped

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { SCENE_WIDTH } from '../../core/scene-geometry.ts'
import { MASK_HEIGHT } from '../model/context.ts'
import type { syncIndicators } from '../model/indicators.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: ReturnType<typeof syncIndicators>['syncDrawing'] }>()
</script>

<template>
  <defs>
    <linearGradient
      id="bowden-fade-gradient"
      gradientUnits="userSpaceOnUse"
      x1="0"
      x2="0"
      :y1="drawing.top"
      :y2="drawing.fadeEnd"
    >
      <stop :stop-color="`rgb(${drawing.shade},${drawing.shade},${drawing.shade})`" />
      <stop offset="1" stop-color="black" />
    </linearGradient>
    <mask id="bowden-end-fade" maskUnits="userSpaceOnUse" x="0" y="0" :width="SCENE_WIDTH" :height="MASK_HEIGHT">
      <rect :width="SCENE_WIDTH" :height="MASK_HEIGHT" fill="white" />
      <rect
        :x="drawing.column.x"
        :y="drawing.top"
        :width="drawing.column.width"
        height="230"
        :fill="drawing.solid ? 'black' : 'url(#bowden-fade-gradient)'"
      />
    </mask>
  </defs>
  <template v-if="drawing.synced">
    <g id="extruder-synced-indicator" :aria-label="t('Scene.GearsSynced')">
      <g
        :transform="`translate(${drawing.synced.extruder.x} ${drawing.synced.extruder.y}) scale(0.7) rotate(35)`"
        fill="none"
        stroke="#53b9b0"
        stroke-width="2.2"
      >
        <rect x="-12" y="-5" width="15" height="10" rx="5" />
        <rect x="-3" y="-5" width="15" height="10" rx="5" />
      </g>
    </g>
    <g id="synced-indicator" :aria-label="t('Scene.GearsSynced')">
      <g
        :transform="`translate(${drawing.synced.x} ${drawing.synced.y}) scale(1) rotate(35)`"
        fill="none"
        stroke="#53b9b0"
        stroke-width="2.2"
      >
        <rect x="-12" y="-5" width="15" height="10" rx="5" />
        <rect x="-3" y="-5" width="15" height="10" rx="5" />
      </g>
      <text
        :x="drawing.synced.x + 17"
        :y="drawing.synced.y"
        dominant-baseline="central"
        font-size="10"
        fill="var(--scene-text, #304c65)"
        >{{ t('Scene.Synced') }}</text
      >
    </g>
  </template>
  <text
    v-if="drawing.gripped"
    id="grip-indicator"
    :x="drawing.gripped.x"
    :y="drawing.gripped.y"
    dominant-baseline="middle"
    text-anchor="middle"
    font-size="10"
    fill="var(--scene-text, #304c65)"
    >{{ t('Scene.Gripped') }}</text
  >
</template>
