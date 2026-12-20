<!--
  Happy Hare Console
  Scene part: the body of the scene

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Everything but the rack's scroll arrows and the raised devices, in the order it is painted, under the
        fade that hides the MMU side while the Bowden is away from the selected gate

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { ref } from 'vue'
import SceneBranches from './SceneBranches.vue'
import SceneCutters from './SceneCutters.vue'
import SceneDevices from './SceneDevices.vue'
import SceneGears from './SceneGears.vue'
import SceneNozzle from './SceneNozzle.vue'
import SceneParking from './SceneParking.vue'
import ScenePath from './ScenePath.vue'
import ScenePurge from './ScenePurge.vue'
import SceneRack from './SceneRack.vue'
import SceneReferences from './SceneReferences.vue'
import SceneSensors from './SceneSensors.vue'
import SceneSync from './SceneSync.vue'
import { BUFFER_CENTER_X } from '../../core/scene-geometry.ts'
import type { Drawing } from '../model/scene.ts'

defineProps<{ drawing: Drawing }>()
const bowdenCenter = ref<number | null>(null)
// The parking dimensions' names end a little past the buffer's center
const PARKING_NAMES = 10
</script>

<template>
  <!-- Away from the exit, everything attached to the MMU side fades: Bowden, branches, gears, sensors, tips. The mask
       covers only the scene above the unit enclosures and left of just past the buffer's center, so the rack, the toolhead and
       the top of the Bowden stay put -->
  <defs>
    <linearGradient
      id="bowden-reach-gradient"
      gradientUnits="userSpaceOnUse"
      x1="0"
      x2="0"
      :y1="drawing.reach.cut - 40"
      :y2="drawing.reach.cut"
    >
      <stop stop-color="white" />
      <stop offset="1" stop-color="black" />
    </linearGradient>
    <mask id="bowden-reach-fade" maskUnits="userSpaceOnUse" x="-1000" y="-100" width="3000" height="4000">
      <rect x="-1000" y="-100" width="3000" height="4000" fill="white" />
      <rect
        x="-1000"
        y="0"
        :width="1000 + BUFFER_CENTER_X + PARKING_NAMES"
        :height="474 + drawing.reach.mmuOffset"
        fill="url(#bowden-reach-gradient)"
      />
      <path :d="drawing.reach.enclosurePaths" fill="white" />
    </mask>
  </defs>
  <g mask="url(#bowden-reach-fade)">
    <path
      v-if="drawing.rack"
      data-part="spool-enclosure"
      :d="drawing.rack.enclosure"
      fill="color-mix(in srgb, var(--scene-body, #edf2f6), black 12%)"
    />
    <SceneBranches :branches="drawing.branches" />
    <ScenePath :drawing="drawing.path" :filament="drawing.filament" @measured="bowdenCenter = $event" />
    <SceneRack v-if="drawing.rack" :drawing="drawing.rack" />
    <SceneSync :drawing="drawing.sync" />
    <SceneReferences :drawing="drawing.references" />
    <SceneSensors :drawing="drawing.sensors" />
    <SceneGears :wheels="drawing.gears" />
    <SceneDevices :drawing="drawing.devices" />
    <SceneParking :dimensions="drawing.parking" />
    <SceneNozzle :drawing="drawing.nozzle" :center="bowdenCenter" />
    <ScenePurge v-if="drawing.purge" :drawing="drawing.purge" />
    <SceneCutters :blades="drawing.cutters" />
  </g>
</template>
