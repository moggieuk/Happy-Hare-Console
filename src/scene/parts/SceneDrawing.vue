<!--
  Happy Hare Console
  Scene drawing

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The filament path as one drawing from the scene's model: the body of the scene, the rack's scroll arrows
        over it, and the encoder and scanners raised above the spools

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { provide } from 'vue'
import EncoderMarker from './EncoderMarker.vue'
import RackFadeMask from './RackFadeMask.vue'
import SceneBody from './SceneBody.vue'
import SceneScaleMarks from './SceneScaleMarks.vue'
import Td1Scanner from './Td1Scanner.vue'
import { SPOOL_RENDERERS } from './keys.ts'
import type { Drawing } from '../model/scene.ts'
import type { SpoolRenderer } from '../spool.ts'

const props = defineProps<{ drawing: Drawing; renderers: Map<number, SpoolRenderer> }>()
defineEmits<{ scroll: [side: number] }>()
provide(SPOOL_RENDERERS, props.renderers)
</script>

<template>
  <template v-if="drawing.rackFade">
    <RackFadeMask :fade="drawing.rackFade" />
    <g mask="url(#rack-edge-fade)"><SceneBody :drawing="drawing" /></g>
  </template>
  <SceneBody v-else :drawing="drawing" />
  <g
    v-for="arrow in drawing.rack?.arrows"
    :key="arrow.side"
    data-part="rack-scroll"
    :data-direction="arrow.side"
    role="button"
    tabindex="0"
    :aria-label="arrow.label"
    :data-tooltip="arrow.label"
    @click="$emit('scroll', arrow.side)"
    @keydown.enter.prevent="$emit('scroll', arrow.side)"
    @keydown.space.prevent="$emit('scroll', arrow.side)"
  >
    <rect
      :x="arrow.x"
      :y="arrow.y"
      :width="arrow.width"
      :height="arrow.height"
      rx="4"
      fill="var(--scene-body, #edf2f6)"
      fill-opacity=".85"
      stroke="var(--scene-border, #96abba)"
      stroke-width=".8"
    />
    <path
      :d="arrow.d"
      fill="none"
      stroke="var(--scene-text, #304c65)"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </g>
  <!-- Raised above the spools, but still faded with the rest of the MMU side -->
  <g v-if="drawing.devices.encoder || drawing.devices.scanners.length" mask="url(#bowden-reach-fade)">
    <EncoderMarker v-if="drawing.devices.encoder" :encoder="drawing.devices.encoder" />
    <Td1Scanner v-for="place in drawing.devices.scanners" :key="place.scanner.gate" :place="place" />
  </g>
  <!-- Debug (temporary): above everything else -->
  <SceneScaleMarks v-if="drawing.scaleMarks.marks.length" :drawing="drawing.scaleMarks" />
</template>
