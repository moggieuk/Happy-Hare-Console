<!--
  Happy Hare Console
  Scene part: the encoder

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The encoder's wheel, turned by what it has measured, and its last reading

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { t } from '../../composables/useI18n'
import type { devices } from '../model/devices.ts'

defineProps<{ encoder: NonNullable<ReturnType<typeof devices>['deviceDrawing']['encoder']> }>()
</script>

<template>
  <g id="encoder-marker">
    <g :transform="`rotate(${encoder.angle} ${encoder.x} ${encoder.y})`">
      <circle :cx="encoder.x" :cy="encoder.y" r="11" fill="#faf4d9" stroke="#9d8e52" />
      <path
        :d="`M${encoder.x - 7} ${encoder.y} H${encoder.x + 7} M${encoder.x} ${encoder.y - 7} V${encoder.y + 7}`"
        stroke="#9d8e52"
      />
      <circle :cx="encoder.x - 7" :cy="encoder.y" r="2" fill="#9d8e52" />
    </g>
    <text
      id="encoder-label"
      :x="encoder.x - 46"
      :y="encoder.reading ? encoder.y - 6.5 : encoder.y"
      dominant-baseline="central"
      text-anchor="middle"
      font-size="10"
      fill="var(--scene-text, #456078)"
    >
      <tspan>{{ t('Scene.Encoder') }}</tspan>
      <tspan v-if="encoder.reading" :x="encoder.x - 46" dy="13">{{ encoder.reading }}</tspan>
    </text>
  </g>
</template>
