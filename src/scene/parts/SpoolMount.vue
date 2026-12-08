<!--
  Happy Hare Console
  Scene part: a spool

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: A gate's spool. Its nodes are the spool renderer's, kept from one drawing to the next: nothing is
        rendered inside it

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BYPASS } from '../../core/bypass.ts'
import { SpoolRenderer } from '../spool.ts'
import type { rack } from '../model/rack.ts'
import { SCENE_MENU, SPOOL_RENDERERS } from './keys.ts'

type Spool = NonNullable<ReturnType<typeof rack>['rackDrawing']>['spools'][number]
const props = defineProps<{ spool: Spool }>()
// The scene turns the spools between drawings, through the renderers kept here
const renderers = inject(SPOOL_RENDERERS)!
const menu = inject(SCENE_MENU, () => {})
const host = ref<SVGGElement | null>(null)
let renderer: SpoolRenderer | null = null
onMounted(() => {
  renderer = new SpoolRenderer(host.value!)
  renderer.update(props.spool.request)
  renderers.set(props.spool.index, renderer)
})
watch(
  () => props.spool.request,
  (request) => renderer?.update(request),
  { flush: 'post' },
)
onBeforeUnmount(() => {
  if (renderers.get(props.spool.index) === renderer) renderers.delete(props.spool.index)
})
</script>

<template>
  <g
    ref="host"
    data-part="espooler"
    :data-gate="spool.index"
    :data-bypass="spool.bypass ? '' : undefined"
    :data-spool-id="!spool.bypass && spool.spoolId !== null ? spool.spoolId : undefined"
    :data-active="String(spool.active)"
    :data-fill-percent="spool.percent"
    :data-tooltip="spool.tooltip"
    :transform="`translate(${spool.x} ${spool.y}) scale(${spool.scale})`"
    filter="url(#spool-separation-shadow)"
    @click="menu(spool.bypass ? BYPASS : spool.index, $event)"
  />
</template>
