<!--
  Happy Hare Console
  Scene part: where a tip may show

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The clip for a tip in the toolhead: below the nozzle's zero only the MMU column and the nozzle's bore
        may show filament

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { SCENE_WIDTH } from '../../core/scene-geometry.ts'
import { MASK_HEIGHT } from '../model/context.ts'

defineProps<{ id: string; zero: number; column: number; funnel: string }>()
</script>

<template>
  <defs>
    <clipPath :id="id">
      <rect x="0" y="0" :width="SCENE_WIDTH" :height="zero" />
      <rect x="0" :y="zero" :width="column" :height="MASK_HEIGHT - zero" />
      <path :d="funnel" />
    </clipPath>
  </defs>
</template>
