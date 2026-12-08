<!--
  Happy Hare Console
  Scene part: the rack's edge fade

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Fades the ends of the rack to nothing beneath each scroll arrow (a luminance mask: white shows, black
        hides)

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import { SCENE_WIDTH } from '../../core/scene-geometry.ts'
import type { rack } from '../model/rack.ts'

const props = defineProps<{ fade: NonNullable<ReturnType<typeof rack>['rackFade']> }>()
const inner = 18,
  reach = 48 // Arrow width plus a little clearance
const x0 = computed(() => -props.fade.bleed),
  width = computed(() => SCENE_WIDTH + 2 * props.fade.bleed)
const stops = computed(() => {
  const { left, right } = props.fade
  const start = x0.value,
    end = start + width.value
  const stop = (x: number, white: boolean) => ({ offset: (x - start) / width.value, color: white ? 'white' : 'black' })
  return [
    ...(left
      ? [stop(start, false), stop(start + inner, false), stop(start + inner + reach, true)]
      : [stop(start, true)]),
    ...(right ? [stop(end - inner - reach, true), stop(end - inner, false), stop(end, false)] : [stop(end, true)]),
  ]
})
</script>

<template>
  <defs>
    <linearGradient id="rack-fade-gradient" gradientUnits="userSpaceOnUse" :x1="x0" :x2="x0 + width" y1="0" y2="0">
      <stop v-for="(stop, index) in stops" :key="index" :offset="stop.offset" :stop-color="stop.color" />
    </linearGradient>
    <mask id="rack-edge-fade" maskUnits="userSpaceOnUse" :x="x0" y="0" :width="width" height="2000">
      <rect :x="x0" y="0" :width="width" height="2000" fill="white" />
      <rect :x="x0" :y="fade.top" :width="width" :height="fade.bottom - fade.top" fill="url(#rack-fade-gradient)" />
    </mask>
  </defs>
</template>
