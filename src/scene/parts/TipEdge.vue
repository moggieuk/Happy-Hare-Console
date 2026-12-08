<!--
  Happy Hare Console
  Scene part: a tip's edge

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The outline of a tip's cone, which shows while the cone is in the melt

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { ShapedTip } from '../model/tips.ts'

defineProps<{ tip: ShapedTip }>()
</script>

<template>
  <path
    v-if="tip.edge"
    data-part="cone-edge"
    :opacity="tip.edge.opacity"
    :d="tip.edge.d"
    fill="none"
    :stroke="`color-mix(in srgb, #${tip.color}, black 40%)`"
    stroke-width="0.6"
  />
</template>
