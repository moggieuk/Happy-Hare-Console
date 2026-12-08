<!--
  Happy Hare Console
  Scene part: the gates' branches

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Each gate's own tube with its parked filament, behind the selected gate's tube

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import ShapedTip from './ShapedTip.vue'
import type { tips } from '../model/tips.ts'

defineProps<{ branches: ReturnType<typeof tips>['branches'] }>()
</script>

<template>
  <g v-for="branch in branches" :key="branch.gate" opacity=".4">
    <path
      data-part="virtual-gate-tube"
      :data-gate="branch.gate"
      :d="branch.path"
      fill="none"
      stroke="var(--scene-tube-border, #b1c4d2)"
      stroke-width="19.25"
    />
    <path :d="branch.path" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75" />
    <path
      v-if="branch.parked"
      data-part="virtual-parked-filament"
      :data-gate="branch.gate"
      mask="url(#bowden-end-fade)"
      :d="`M${branch.parked.x} ${branch.parked.top} V${branch.parked.bottom}`"
      fill="none"
      :stroke="`#${branch.color}`"
      stroke-width="7"
    />
    <path
      v-if="branch.bend"
      data-part="virtual-parked-filament"
      :data-gate="branch.gate"
      :d="branch.bend.d"
      fill="none"
      :stroke="`#${branch.color}`"
      stroke-width="7"
      :stroke-dasharray="branch.bend.dash"
    />
    <ShapedTip v-if="branch.tip" :tip="branch.tip" />
  </g>
</template>
