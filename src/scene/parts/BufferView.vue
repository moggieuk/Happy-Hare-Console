<!--
  Happy Hare Console
  Scene part: the sync-feedback buffer

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The buffer in the Bowden: its housing and piston, springs, travel limits and the sensors at each end

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject } from 'vue'
import SensorRings from './SensorRings.vue'
import { SCENE_MENU } from './keys.ts'
import type { devices } from '../model/devices.ts'
import { t } from '../../composables/useI18n'

defineProps<{ buffer: NonNullable<ReturnType<typeof devices>['deviceDrawing']['buffer']> }>()
const menu = inject(SCENE_MENU, () => {})
const BORDER = 'var(--scene-border, #96abba)',
  TEXT = 'var(--scene-text, #304c65)',
  TUBE = 'var(--scene-tube-border, #b1c4d2)'
</script>

<template>
  <defs>
    <mask id="buffer-tube-gap" maskUnits="userSpaceOnUse" x="0" y="0" :width="buffer.width" height="700">
      <rect :width="buffer.width" height="700" fill="white" />
      <rect
        :x="buffer.center - 38"
        y="50"
        :width="buffer.pistonRight - 4 - buffer.center + 38"
        height="50"
        :fill="buffer.gapFill"
      />
    </mask>
  </defs>
  <g id="sync-buffer">
    <path
      data-part="buffer-filament-guide"
      :d="`M${buffer.pistonRight - 4} 66.5 H${buffer.center - 38} M${buffer.pistonRight - 4} 83.5 H${buffer.center - 38}`"
      fill="none"
      :stroke="TUBE"
      stroke-width="1.2"
      opacity="0.3"
    />
    <text class="buffer-title" :x="buffer.center" y="38" text-anchor="middle" font-size="10" :fill="TEXT">{{
      t('Scene.BufferTitle')
    }}</text>
    <g v-if="buffer.dimensions" class="buffer-dimensions" font-size="9" fill="var(--scene-muted, #6e8190)">
      <template v-for="span in buffer.dimensions" :key="span.label">
        <path :d="span.d" fill="none" :stroke="BORDER" />
        <text :x="span.x" :y="span.y" text-anchor="end" dominant-baseline="central">{{ span.label }}</text>
      </template>
      <text :x="buffer.center + 48" y="38" text-anchor="start" font-size="10" :fill="TEXT">{{
        t('Scene.BufferTitle')
      }}</text>
    </g>
    <g fill="none" :stroke="BORDER" stroke-width="1.5">
      <rect id="buffer-housing" :x="buffer.center - 42" y="46" width="84" height="51.88" rx="6.4" />
      <rect id="buffer-piston" :x="buffer.edge" y="59" width="80" height="32" rx="5.6" />
    </g>
    <g :fill="TUBE">
      <rect data-part="buffer-housing-port" :x="buffer.center - 44.4" y="62.2" width="4.8" height="25.6" rx="2.4" />
      <rect data-part="buffer-piston-port" :x="buffer.pistonRight - 2.4" y="62.2" width="4.8" height="25.6" rx="2.4" />
    </g>
    <template v-if="buffer.springs.length">
      <defs>
        <linearGradient id="buffer-coil-shading" gradientUnits="userSpaceOnUse" x1="0" y1="48.8" x2="0" y2="56.2">
          <stop offset="0" :stop-color="`color-mix(in srgb, ${BORDER}, white 45%)`" />
          <stop offset="0.45" :stop-color="`color-mix(in srgb, ${BORDER}, white 15%)`" />
          <stop offset="1" :stop-color="`color-mix(in srgb, ${BORDER}, black 30%)`" />
        </linearGradient>
      </defs>
      <g id="buffer-springs" opacity="0.5" fill="none" :stroke="BORDER" stroke-width="1.2" stroke-linejoin="round">
        <path
          v-for="spring in buffer.springs"
          :key="spring.side"
          data-part="buffer-spring"
          :data-side="spring.side"
          stroke="url(#buffer-coil-shading)"
          :d="spring.d"
        />
        <circle data-part="buffer-spring-anchor" :cx="buffer.edge" cy="52.5" r="1.5" :fill="BORDER" stroke="none" />
        <circle
          v-for="spring in buffer.springs"
          :key="`anchor-${spring.side}`"
          data-part="buffer-spring-wall-anchor"
          :cx="spring.wall"
          cy="52.5"
          r="1.5"
          :fill="BORDER"
          stroke="none"
        />
        <path
          data-part="buffer-spring-piston-tick"
          :d="`M${buffer.edge} 48.5 V56.5`"
          stroke-width="1.8"
          opacity="0.9"
        />
      </g>
    </template>
    <path
      v-for="(limit, index) in buffer.limits"
      :key="index"
      data-part="buffer-maxrange-tick"
      opacity="0.4"
      :d="`M${limit.x} 93.88 V101.88`"
      :stroke="BORDER"
      stroke-width="1.5"
      :data-tooltip="t('Scene.TravelLimit', { mm: limit.travel })"
    />
    <template v-for="(sensor, index) in buffer.sensors" :key="sensor.end">
      <path v-if="index" :d="`M${buffer.middle} 95.08 V101.08`" :stroke="BORDER" stroke-width="1.5" />
      <g
        :class="['sensor-marker', { 'sensor-disabled': sensor.disabled }]"
        :data-sensor="sensor.name"
        @click="menu({ sensor: sensor.name }, $event)"
      >
        <circle :cx="sensor.x" cy="97.88" r="5" :fill="sensor.fill" stroke="#698394" />
        <text
          :x="sensor.x"
          y="116.88"
          :text-anchor="sensor.end === 'compression' ? 'start' : 'end'"
          font-size="9"
          :fill="TEXT"
          >{{ sensor.label }}</text
        >
      </g>
      <SensorRings :x="sensor.x" :y="97.88" :homing="sensor.homing" :pulse="sensor.pulse" />
    </template>
    <text
      v-if="buffer.reading !== null"
      id="buffer-reading"
      :x="buffer.center"
      y="128.88"
      text-anchor="middle"
      font-size="10"
      :fill="TEXT"
      >{{ buffer.reading }}</text
    >
  </g>
</template>
