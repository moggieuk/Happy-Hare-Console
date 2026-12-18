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
    <g
      v-for="wheel in encoder.wheels"
      :key="wheel.gate ?? -1"
      :data-part="wheel.gate === null ? undefined : 'encoder-wheel'"
      :data-gate="wheel.gate ?? undefined"
      :opacity="wheel.gate === null ? undefined : wheel.lit"
      :transform="`rotate(${wheel.angle} ${wheel.x} ${wheel.y})`"
    >
      <circle :cx="wheel.x" :cy="wheel.y" r="11" fill="#faf4d9" stroke="#9d8e52" />
      <path
        :d="`M${wheel.x - 7} ${wheel.y} H${wheel.x + 7} M${wheel.x} ${wheel.y - 7} V${wheel.y + 7}`"
        stroke="#9d8e52"
      />
      <circle :cx="wheel.x - 7" :cy="wheel.y" r="2" fill="#9d8e52" />
    </g>
    <text
      id="encoder-label"
      :x="encoder.labelX"
      :y="encoder.reading ? encoder.y - 6.5 : encoder.y"
      dominant-baseline="central"
      text-anchor="middle"
      font-size="10"
      fill="var(--scene-text, #456078)"
    >
      <tspan>{{ t('Scene.Encoder') }}</tspan>
      <tspan v-if="encoder.reading" :x="encoder.labelX" dy="13">{{ encoder.reading }}</tspan>
    </text>
  </g>
</template>
