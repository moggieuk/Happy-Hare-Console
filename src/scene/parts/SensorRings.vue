<!--
  Happy Hare Console
  Scene part: a sensor's rings

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The ring that closes on a sensor being homed to, and the one that spreads from a sensor as it changes

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { Ring } from '../model/rings.ts'

defineProps<{ x: number; y: number; homing: Ring | null; pulse: Ring | null }>()
</script>

<template>
  <circle
    v-if="homing"
    data-part="homing-sensor-ring"
    :cx="x"
    :cy="y"
    :r="homing.radius"
    fill="none"
    :stroke="homing.color"
    stroke-width="2"
    :opacity="homing.opacity"
    pointer-events="none"
  />
  <circle
    v-if="pulse"
    data-part="sensor-pulse"
    :cx="x"
    :cy="y"
    :r="pulse.radius"
    fill="none"
    :stroke="pulse.color"
    stroke-width="2.5"
    :opacity="pulse.opacity"
  />
</template>
