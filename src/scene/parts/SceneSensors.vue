<!--
  Happy Hare Console
  Scene part: sensor markers

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The sensors along the path, each with its name and state, and the rings of one being homed to or
        changing

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject } from 'vue'
import SensorRings from './SensorRings.vue'
import { SCENE_MENU } from './keys.ts'
import type { sensorMarkers } from '../model/markers.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: ReturnType<typeof sensorMarkers>['sensorDrawing'] }>()
const menu = inject(SCENE_MENU, () => {})
</script>

<template>
  <template v-for="marker in drawing.markers" :key="marker.name">
    <g
      :class="['sensor-marker', { 'virtual-gate-sensor': marker.lit !== null, 'sensor-disabled': marker.disabled }]"
      :data-sensor="marker.name"
      :style="marker.lit !== null ? `--sensor-lit:${marker.lit}` : undefined"
      @click="menu({ sensor: marker.name }, $event)"
    >
      <text
        v-if="marker.label"
        :x="marker.label.x"
        :y="marker.y"
        dominant-baseline="central"
        :text-anchor="marker.label.anchor"
        font-size="10"
        fill="var(--scene-text, #456078)"
        >{{ marker.label.text }}</text
      >
      <circle :cx="marker.x" :cy="marker.y" r="5" :fill="marker.fill" stroke="#698394" />
    </g>
    <SensorRings :x="marker.x" :y="marker.y" :homing="marker.homing" :pulse="marker.pulse" />
  </template>
  <g
    v-for="marker in drawing.unreported"
    :key="`unreported-${marker.gate}-${marker.y}`"
    class="sensor-marker virtual-gate-sensor"
    data-part="sensor-unreported"
    :data-gate="marker.gate"
    :style="`--sensor-lit:${marker.lit}`"
    :data-tooltip="t('Scene.Unreported')"
  >
    <text
      v-if="marker.label"
      :x="marker.x - 29"
      :y="marker.y"
      dominant-baseline="central"
      text-anchor="end"
      font-size="10"
      fill="var(--scene-text, #456078)"
      >{{ marker.label }}</text
    >
    <circle :cx="marker.x - 16" :cy="marker.y" r="5" fill="none" stroke="#698394" stroke-dasharray="2 2" />
  </g>
</template>
