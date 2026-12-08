<!--
  Happy Hare Console
  Scene part: a TD-1 scanner's name

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A scanner's name beside it, reading away from it, with the gate's TD centered under the name

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { TD1_NAME_WIDTH } from '../td1.ts'

defineProps<{ x: number; y: number; side: number; td: number | null }>()
</script>

<template>
  <text
    :x="x"
    :y="y"
    dominant-baseline="central"
    :text-anchor="side > 0 ? 'start' : 'end'"
    font-size="10"
    fill="var(--scene-text, #456078)"
    >TD-1</text
  >
  <text
    v-if="td !== null"
    data-part="td1-td"
    :x="x + (side * TD1_NAME_WIDTH) / 2"
    :y="y + 10"
    dominant-baseline="central"
    text-anchor="middle"
    font-size="8"
    fill="var(--scene-muted, #6e8190)"
    >{{ td.toFixed(2) }}</text
  >
</template>
