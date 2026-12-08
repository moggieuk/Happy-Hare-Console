<!--
  Happy Hare Console
  Scene part: cutters

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The cutter blades, with the section of Bowden an MMU cutter bends aside and the piece it cuts off

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import ShapedTip from './ShapedTip.vue'
import type { cutters } from '../model/cutters.ts'

defineProps<{ blades: ReturnType<typeof cutters>['cutterDrawing'] }>()
</script>

<template>
  <template v-for="blade in blades" :key="blade.kind">
    <g v-if="blade.section" data-part="mmu-cut-section" :data-slide="blade.section.pressed">
      <path :d="blade.section.straight" fill="none" stroke="var(--scene-background, white)" stroke-width="22" />
      <path :d="blade.section.bent" fill="none" stroke="var(--scene-tube-border, #b1c4d2)" stroke-width="19.25" />
      <path :d="blade.section.bent" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75" />
      <g
        v-if="blade.section.piece"
        data-part="mmu-offcut"
        :transform="`translate(0 ${blade.section.piece.fall})`"
        :opacity="blade.section.piece.opacity"
      >
        <path :d="blade.section.piece.d" fill="none" :stroke="`#${blade.section.piece.color}`" stroke-width="7" />
        <ShapedTip v-if="blade.section.piece.tip" :tip="blade.section.piece.tip" />
      </g>
    </g>
    <g class="cutter-blade" :aria-label="blade.label">
      <path
        data-part="blade"
        :data-pressed="blade.pressed"
        :d="blade.blade"
        fill="var(--scene-nozzle, #9cafbe)"
        stroke="var(--scene-spoke, #526f86)"
      />
      <g
        data-part="cutter-icon"
        v-bind="blade.link"
        :transform="blade.icon"
        fill="none"
        stroke="#53b9b0"
        stroke-width="1.6"
        stroke-linecap="round"
      >
        <rect x="-9" y="-7" width="19" height="14" stroke="none" fill="transparent" />
        <circle cx="-5" cy="-3.6" r="2.4" />
        <circle cx="-5" cy="3.6" r="2.4" />
        <path d="M-3 -2.2 L8 3.6 M-3 2.2 L8 -3.6" />
      </g>
    </g>
  </template>
</template>
