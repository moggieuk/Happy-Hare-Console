<!--
  Happy Hare Console
  Scene part: purged material

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: What the nozzle has extruded: the strand falling from it and the pile it coils into, with the strand's
        length

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { EXTRUDER_X as E } from '../../core/scene-geometry.ts'
import type { purge } from '../model/nozzle.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: NonNullable<ReturnType<typeof purge>['purgeDrawing']> }>()
</script>

<template>
  <defs>
    <clipPath id="purge-screen"><rect :x="E - 100" y="435" width="150" height="70" /></clipPath>
  </defs>
  <g clip-path="url(#purge-screen)">
    <g id="purge-pile" :transform="`translate(0,${drawing.drop})`" :aria-label="t('Scene.ExtrudedFilament')">
      <template v-for="(coil, index) in drawing.coils" :key="index">
        <path
          :d="coil.path"
          fill="none"
          stroke-linecap="round"
          pathLength="100"
          :stroke-dasharray="coil.reveal"
          :stroke="`color-mix(in srgb, #${coil.color}, black 28%)`"
          :stroke-width="drawing.strandWidth"
          :transform="`translate(0,${drawing.strandWidth * 0.1})`"
        />
        <path
          data-part="purge-material"
          :d="coil.path"
          fill="none"
          stroke-linecap="round"
          pathLength="100"
          :stroke-dasharray="coil.reveal"
          :stroke="`#${coil.color}`"
          :stroke-width="drawing.strandWidth"
        />
        <path
          :d="coil.path"
          fill="none"
          stroke-linecap="round"
          pathLength="100"
          :stroke-dasharray="coil.reveal"
          :stroke="`color-mix(in srgb, #${coil.color}, white 38%)`"
          :stroke-width="drawing.strandWidth * 0.2"
          :transform="`translate(0,${-drawing.nozzleWidth * 0.26})`"
        />
      </template>
      <path
        data-part="purge-stream"
        :d="drawing.stream"
        fill="none"
        :stroke="`#${drawing.streamColor}`"
        :stroke-width="drawing.strandWidth"
      />
    </g>
  </g>
  <text :x="E + 43" y="491" text-anchor="start" font-size="10" fill="var(--scene-muted, #6e8190)">{{
    drawing.length
  }}</text>
</template>
