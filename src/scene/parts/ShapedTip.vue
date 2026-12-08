<!--
  Happy Hare Console
  Scene part: a filament tip

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: One shaped tip: its cone, the hair drawn out of it, and the cone's edge where it is in the melt

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import TipEdge from './TipEdge.vue'
import type { ShapedTip } from '../model/tips.ts'

defineProps<{ tip: ShapedTip }>()
</script>

<template>
  <g :data-part="tip.part">
    <path v-if="tip.hair" data-part="filament-hair" :d="tip.hair" :fill="`#${tip.color}`" />
    <path :d="tip.cone" :fill="`#${tip.color}`" />
    <TipEdge v-if="tip.edge && tip.part !== 'attached-tip'" :tip="tip" />
  </g>
</template>
