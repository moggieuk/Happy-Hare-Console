<!--
  Happy Hare Console
  Timeline ticks

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The marks along a timeline, with a label where one is given

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { Tick } from '../stores/trace'

defineProps<{ ticks: Tick[] }>()
</script>

<template>
  <span v-for="(tick, at) in ticks" :key="at" :style="{ left: tick.left }" :data-kind="tick.kind"
    ><small v-if="tick.label" :class="{ above: tick.above }">{{ tick.label }}</small></span
  >
</template>
