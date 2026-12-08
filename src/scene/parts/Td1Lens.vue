<!--
  Happy Hare Console
  Scene part: a TD-1 lens

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A TD-1 scanner's lens: the color read, dark with a small x where there is none, ringed by the spectrum

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { LENS, LENS_RING, SEGMENT } from '../td1.ts'

withDefaults(defineProps<{ x: number; y: number; color?: string | null; scale?: number; band?: string }>(), {
  color: null,
  scale: 1,
  band: '#34424e',
})
</script>

<template>
  <g :transform="scale === 1 ? undefined : `translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`">
    <circle :cx="x" :cy="y" :r="LENS + 1" :fill="band" />
    <circle v-if="color" data-part="td1-lens" :cx="x" :cy="y" r="4.2" :fill="`#${color}`" />
    <template v-else>
      <circle data-part="td1-lens" data-empty="true" :cx="x" :cy="y" r="4.2" fill="#1f2a33" />
      <path
        data-part="td1-none"
        :d="`M${x - 2} ${y - 2} L${x + 2} ${y + 2} M${x - 2} ${y + 2} L${x + 2} ${y - 2}`"
        stroke="#8fa3b1"
        stroke-width="1.1"
        stroke-linecap="round"
      />
    </template>
    <circle
      v-for="segment in LENS_RING"
      :key="segment.turn"
      :cx="x"
      :cy="y"
      :r="LENS"
      fill="none"
      :stroke="segment.shade"
      stroke-width="2"
      :stroke-dasharray="`${SEGMENT.toFixed(2)} 99`"
      :transform="`rotate(${segment.turn} ${x} ${y})`"
    />
  </g>
</template>
