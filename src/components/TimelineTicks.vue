<script setup lang="ts">
import type { Tick } from '../stores/trace'

defineProps<{ ticks: Tick[] }>()
</script>

<template>
  <span v-for="(tick, at) in ticks" :key="at" :style="{ left: tick.left }"
    ><small v-if="tick.label" :class="{ above: tick.above }">{{ tick.label }}</small></span
  >
</template>
