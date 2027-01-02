<!--
  Happy Hare Console
  FlowGuard meter

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Sync-feedback FlowGuard as a dial: how far the filament's flow has gone toward a tangle or a clog, the
        furthest it has been each way, and what tripped it

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import { CIRCUMFERENCE, DANGER, METER_RADIUS, METER_SIZE, dialPoint } from '../core/flow-meters.ts'
import type { FlowguardMeter } from '../core/flow-meters.ts'
import { useDialSweep } from '../composables/useDialSweep'
import { t } from '../composables/useI18n'

const props = defineProps<{ meter: FlowguardMeter }>()
const C = METER_SIZE / 2
// A tangle at the lower left, a clog at the lower right and neither at the top
const TANGLE = dialPoint(120, 63),
  CLOG = dialPoint(60, 63),
  ZERO = dialPoint(270, 59)
// The last of the way to each end, where the level is a warning
const BAND = ((1 - DANGER) * 150) / 360
const level = useDialSweep(() => props.meter.dash)
const upper = (text: string) => text.toLocaleUpperCase()
const label = computed(() =>
  t('Panels.FlowGuard.FlowguardLabel', { heading: props.meter.heading, value: props.meter.value }),
)
</script>

<template>
  <div class="flow-meter" :class="{ dimmed: meter.dimmed }" :data-tooltip="meter.tooltip || undefined">
    <svg :viewBox="`0 0 ${METER_SIZE} ${METER_SIZE}`" role="img" :aria-label="label" data-meter="flowguard">
      <g :transform="`rotate(120 ${C} ${C})`">
        <circle
          class="dial-track"
          :cx="C"
          :cy="C"
          :r="METER_RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="CIRCUMFERENCE / 6"
        />
      </g>
      <g :transform="`rotate(270 ${C} ${C})`">
        <circle class="dial-level" :cx="C" :cy="C" :r="METER_RADIUS" :stroke-dasharray="CIRCUMFERENCE" :style="level" />
      </g>
      <g :transform="`rotate(60 ${C} ${C})`">
        <circle
          class="dial-band"
          :cx="C"
          :cy="C"
          :r="METER_RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="CIRCUMFERENCE * (1 + BAND)"
        />
      </g>
      <g :transform="`rotate(120 ${C} ${C})`">
        <circle
          class="dial-band"
          :cx="C"
          :cy="C"
          :r="METER_RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="CIRCUMFERENCE * (1 - BAND)"
        />
      </g>
      <line
        class="dial-mark furthest"
        :class="{ warning: meter.clog.warning }"
        :x1="meter.clog.x"
        :y1="meter.clog.y"
        :x2="C"
        :y2="C"
        stroke-dasharray="18,63"
      />
      <line
        class="dial-mark furthest"
        :class="{ warning: meter.tangle.warning }"
        :x1="meter.tangle.x"
        :y1="meter.tangle.y"
        :x2="C"
        :y2="C"
        stroke-dasharray="18,63"
      />
      <line class="dial-mark warning" :x1="TANGLE.x" :y1="TANGLE.y" :x2="C" :y2="C" stroke-dasharray="22,63" />
      <line class="dial-mark warning" :x1="CLOG.x" :y1="CLOG.y" :x2="C" :y2="C" stroke-dasharray="22,63" />
      <line class="dial-mark zero" :x1="ZERO.x" :y1="ZERO.y" :x2="C" :y2="C" stroke-dasharray="18,63" />
      <text class="dial-heading dial-name" :x="C" y="64" text-anchor="middle">{{ meter.heading }}</text>
      <text class="dial-value" :class="{ warning: meter.triggered }" :x="C" y="79" text-anchor="middle">
        {{ meter.value }}
      </text>
      <template v-if="meter.prevention">
        <text class="dial-note" :x="C" y="93" text-anchor="middle">
          {{ upper(t('Panels.FlowGuard.TanglePrevention')) }}
        </text>
        <text class="dial-note" :class="{ boosted: meter.prevention.boosted }" :x="C" y="101" text-anchor="middle">
          {{ meter.prevention.text }}
        </text>
      </template>
      <text class="dial-heading" x="58" y="139" text-anchor="end">{{ upper(t('Panels.FlowGuard.Tangle')) }}</text>
      <text class="dial-heading" x="86" y="139">{{ upper(t('Panels.FlowGuard.Clog')) }}</text>
    </svg>
    <div class="flow-caption">{{ t('Panels.FlowGuard.BufferCaption') }}</div>
  </div>
</template>
