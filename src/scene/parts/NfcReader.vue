<!--
  Happy Hare Console
  Scene part: a unit's shared reader

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The shared NFC reader in a unit's footer, or the off-path TD-1 scanner in its place, with what it holds

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject } from 'vue'
import Td1Lens from './Td1Lens.vue'
import { SCENE_MENU } from './keys.ts'
import type { readerDrawing } from '../nfc-reader.ts'

const props = defineProps<{ reader: ReturnType<typeof readerDrawing> }>()
const menu = inject(SCENE_MENU, () => {})
// The reader has its own menu; a scanner's lens, in it or in its place, has the off-path scanner's
const unit = () => Number(props.reader.unit)
function clicked(event: MouseEvent) {
  if (props.reader.part === 'nfc-reader') menu({ nfc: unit() }, event)
  else if (props.reader.part !== 'next-spool') menu({ offpath: unit() }, event)
}
</script>

<template>
  <g
    :data-part="reader.part"
    :data-unit="reader.unit"
    :data-captured="String(reader.captured)"
    :data-tooltip="reader.tooltip"
    font-size="10"
    @click="clicked"
  >
    <g v-if="reader.pulse" data-part="nfc-reader-pulse" pointer-events="none">
      <circle
        v-for="(ring, index) in reader.pulse"
        :key="index"
        :cx="reader.x"
        :cy="reader.y"
        :r="ring.radius"
        fill="none"
        :stroke="ring.color"
        stroke-width="1.4"
        :opacity="ring.opacity"
      />
    </g>
    <template v-if="reader.arc">
      <circle
        data-part="nfc-reader-countdown-edge"
        :cx="reader.x"
        :cy="reader.y"
        :r="reader.ring"
        fill="none"
        :stroke-dasharray="reader.arc.dash"
        :transform="reader.arc.turn"
        :stroke="`color-mix(in srgb, ${reader.arc.color}, black 60%)`"
        stroke-width="5"
      />
      <circle
        data-part="nfc-reader-countdown"
        :cx="reader.x"
        :cy="reader.y"
        :r="reader.ring"
        fill="none"
        :stroke-dasharray="reader.arc.dash"
        :transform="reader.arc.turn"
        :stroke="reader.arc.color"
        stroke-width="3.2"
      />
    </template>
    <template v-if="reader.target !== null">
      <circle :cx="reader.target" :cy="reader.y" r="5" fill="#fff" stroke="#698394" />
      <circle :cx="reader.target" :cy="reader.y" r="2.2" fill="#c62828" />
    </template>
    <g v-if="reader.lens" data-part="td1-waiting" @click.stop="menu({ offpath: unit() }, $event)">
      <Td1Lens :x="reader.lens.x" :y="reader.y" :color="reader.lens.color" :scale="reader.lens.scale" />
    </g>
    <g text-anchor="end">
      <text
        v-for="(label, index) in reader.labels"
        :key="index"
        :data-part="label.part"
        :x="label.x"
        :y="label.y"
        dominant-baseline="central"
        :font-weight="label.weight"
        :font-size="label.size"
        :fill="label.fill"
        >{{ label.text }}</text
      >
    </g>
  </g>
</template>
