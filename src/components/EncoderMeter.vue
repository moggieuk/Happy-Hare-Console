<!--
  Happy Hare Console
  Encoder clog meter

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The encoder's clog detection as a dial: how much of the detection length has gone, and the least
        headroom there has been

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import { CIRCUMFERENCE, METER_RADIUS, METER_SIZE, dialPoint } from '../core/flow-meters.ts'
import type { EncoderMeter } from '../core/flow-meters.ts'
import { useDialSweep } from '../composables/useDialSweep'
import { t } from '../composables/useI18n'

const props = defineProps<{ meter: EncoderMeter }>()
const C = METER_SIZE / 2
// The dial's two ends: nothing used at the lower left, the whole detection length at the lower right
const START = dialPoint(120, 63),
  END = dialPoint(60, 63)
const level = useDialSweep(() => props.meter.dash)
const label = computed(() =>
  t('Panels.FlowGuard.EncoderLabel', { heading: props.meter.heading, value: props.meter.value }),
)
</script>

<template>
  <div class="flow-meter" :class="{ dimmed: meter.dimmed }" :data-tooltip="meter.tooltip || undefined">
    <svg :viewBox="`0 0 ${METER_SIZE} ${METER_SIZE}`" role="img" :aria-label="label" data-meter="encoder">
      <g :transform="`rotate(120 ${C} ${C})`">
        <circle
          class="dial-track"
          :cx="C"
          :cy="C"
          :r="METER_RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="CIRCUMFERENCE / 6"
        />
        <circle class="dial-level" :cx="C" :cy="C" :r="METER_RADIUS" :stroke-dasharray="CIRCUMFERENCE" :style="level" />
      </g>
      <g :transform="`rotate(${meter.headroom.rotate} ${C} ${C})`">
        <circle
          class="dial-band"
          :cx="C"
          :cy="C"
          :r="METER_RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="meter.headroom.dash"
        />
      </g>
      <line
        class="dial-mark least"
        :class="{ warning: meter.least.warning }"
        :x1="meter.least.x"
        :y1="meter.least.y"
        :x2="C"
        :y2="C"
        stroke-dasharray="23,63"
      />
      <line class="dial-mark zero" :x1="START.x" :y1="START.y" :x2="C" :y2="C" stroke-dasharray="22,63" />
      <line class="dial-mark warning" :x1="END.x" :y1="END.y" :x2="C" :y2="C" stroke-dasharray="22,63" />
      <text class="dial-heading dial-name" :x="C" y="64" text-anchor="middle">{{ meter.heading }}</text>
      <text class="dial-value" :class="{ warning: meter.triggered }" :x="C" y="79" text-anchor="middle">
        {{ meter.value }}
      </text>
      <text v-if="meter.mode" class="dial-heading" :x="C" y="122" text-anchor="middle">{{ meter.mode }}</text>
      <text class="dial-heading" x="32" y="139" text-anchor="end">{{ meter.length }}</text>
      <text class="dial-heading" x="106" y="139">{{ t('Panels.FlowGuard.Millimeters', { value: 0 }) }}</text>
    </svg>
    <div class="flow-caption">{{ t('Panels.FlowGuard.EncoderCaption') }}</div>
  </div>
</template>
