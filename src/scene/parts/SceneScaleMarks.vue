<!--
  Happy Hare Console
  Debug (temporary): scale boundary marks

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Ticks across the path where the scale changes, each named for what is there, with the scales either side on hover. Part of
        the temporary debug controls: remove with them

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { scaleMarks } from '../model/scale-marks.ts'

defineProps<{ drawing: ReturnType<typeof scaleMarks>['scaleMarkDrawing'] }>()
</script>

<template>
  <g id="scale-marks" fill="#e0218a" font-size="6">
    <path id="scale-ticks" :d="drawing.ticks" stroke="#e0218a" stroke-width="0.75" opacity="0.55" />
    <g v-for="mark in drawing.marks" :key="mark.key" :data-tooltip="mark.label">
      <path :d="mark.d" stroke="#e0218a" stroke-width="1.5" />
      <!-- Sized by the letter count: nothing here is measured -->
      <rect
        :x="mark.x - 2"
        :y="mark.y - 4.5"
        :width="mark.name.length * 3.4 + 4"
        height="9"
        rx="2"
        fill="var(--scene-background, white)"
        opacity="0.85"
      />
      <text :x="mark.x" :y="mark.y" dominant-baseline="central">{{ mark.name }}</text>
    </g>
  </g>
</template>
