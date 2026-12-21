<!--
  Happy Hare Console
  Scene part: the filament path

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The toolhead's body and nozzle, the Bowden tube with the selected gate's filament in it, and the
        Bowden's length

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onMounted, onUpdated, ref } from 'vue'
import { BUFFER_CENTER_X, EXTRUDER_X as E, SCENE_WIDTH } from '../../core/scene-geometry.ts'
import { round1 } from '../../core/util.ts'
import { MASK_HEIGHT } from '../model/context.ts'
import type { pathLayout } from '../model/path.ts'
import { t } from '../../composables/useI18n'

const props = defineProps<{
  drawing: ReturnType<typeof pathLayout>['pathDrawing']
  filament: { dash: string; opacity: number; hidden: boolean }
}>()
// Where the middle of the Bowden's length is, for the label centered over it
const emit = defineEmits<{ measured: [center: number] }>()
const label = ref<SVGTextElement | null>(null)
function measure() {
  const bounds = label.value?.getBBox?.()
  if (bounds) emit('measured', bounds.x + bounds.width / 2)
}
onMounted(measure)
onUpdated(measure)
const shade = () => props.drawing.branchMask?.shade
</script>

<template>
  <defs v-if="drawing.branchMask">
    <mask id="virtual-selection-fade" maskUnits="userSpaceOnUse" x="0" y="0" :width="SCENE_WIDTH" :height="MASK_HEIGHT">
      <rect :width="SCENE_WIDTH" :height="MASK_HEIGHT" fill="white" />
      <rect
        x="0"
        :y="drawing.branchMask.joined"
        :width="BUFFER_CENTER_X"
        :height="MASK_HEIGHT - drawing.branchMask.joined"
        :fill="`rgb(${shade()},${shade()},${shade()})`"
      />
    </mask>
  </defs>
  <path
    id="extruder-body"
    :d="`M${E - 10} ${drawing.bodyTop} H${E - 18} Q${E - 20} ${drawing.bodyTop} ${E - 20} ${drawing.bodyTop + 2} V435 H${E + 20} V${drawing.bodyTop + 2} Q${E + 20} ${drawing.bodyTop} ${E + 18} ${drawing.bodyTop} H${E + 10}`"
    fill="var(--scene-body, #edf2f6)"
    stroke="var(--scene-border, #96abba)"
  />
  <rect :x="E - 47" y="375" width="94" height="58" rx="5" fill="var(--scene-heater, #c4d3df)" />
  <rect id="nozzle-collar" :x="E - 20" y="433" width="40" height="2" fill="var(--scene-nozzle, #9cafbe)" />
  <path id="nozzle-body" :d="drawing.nozzleBody" fill="var(--scene-nozzle, #9cafbe)" />
  <path id="nozzle-bore" :d="drawing.nozzleFunnel" fill="var(--scene-tube, #edf4f8)" />
  <g>
    <g :mask="drawing.branchMask ? 'url(#virtual-selection-fade)' : undefined">
      <path id="tube" :d="drawing.path" fill="none" stroke="none" />
      <defs v-if="drawing.openEnd">
        <linearGradient
          id="bowden-open-gradient"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          :y1="drawing.openEnd.top"
          :y2="drawing.openEnd.bottom"
        >
          <stop stop-color="white" />
          <stop offset="1" stop-color="black" />
        </linearGradient>
        <mask id="bowden-open-end" maskUnits="userSpaceOnUse" x="0" y="0" :width="SCENE_WIDTH" :height="MASK_HEIGHT">
          <rect :width="SCENE_WIDTH" :height="MASK_HEIGHT" fill="white" />
          <rect
            x="0"
            :y="drawing.openEnd.top"
            :width="BUFFER_CENTER_X"
            :height="MASK_HEIGHT - drawing.openEnd.top"
            fill="url(#bowden-open-gradient)"
          />
        </mask>
      </defs>
      <g :mask="drawing.openEnd ? 'url(#bowden-open-end)' : undefined">
        <g :mask="drawing.buffered ? 'url(#buffer-tube-gap)' : undefined">
          <path :d="drawing.bowdenPath" fill="none" stroke="var(--scene-tube-border, #b1c4d2)" stroke-width="19.25" />
          <path :d="drawing.bowdenPath" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75" />
        </g>
      </g>
      <path id="nozzle-entrance" :d="drawing.nozzleEntrance" fill="var(--scene-tube, #edf4f8)" />
      <path
        id="filament"
        mask="url(#bowden-end-fade)"
        :d="drawing.path"
        fill="none"
        :stroke="`#${drawing.filamentColor}`"
        stroke-width="7"
        :stroke-dasharray="filament.dash"
        :opacity="filament.opacity"
        :visibility="filament.hidden ? 'hidden' : 'visible'"
      />
    </g>
  </g>
  <text
    v-bind="drawing.bowdenLink"
    id="bowden-length"
    ref="label"
    :x="E + 16"
    y="60"
    text-anchor="start"
    fill="var(--scene-muted, #6e8190)"
    font-size="13"
  >
    <template v-if="drawing.bowdenLabel.length > 1">
      <tspan :x="E + 16" y="44">{{ drawing.bowdenLabel[0] }}</tspan>
      <tspan :x="E + 16" y="60">{{ drawing.bowdenLabel[1] }}</tspan>
    </template>
    <template v-else>{{ drawing.bowdenLabel[0] }}</template>
    <tspan v-if="drawing.bowdenProgress" id="bowden-progress" :x="E + 16" y="73" font-size="10">{{
      drawing.bowdenProgress
    }}</tspan>
  </text>
  <text
    v-if="drawing.toolheadName.length"
    id="toolhead-name"
    text-anchor="start"
    dominant-baseline="central"
    font-size="10"
    fill="var(--scene-muted, #6e8190)"
    :data-tooltip="t('Scene.ToolheadNameTooltip')"
  >
    <tspan
      v-for="(line, index) in drawing.toolheadName"
      :key="index"
      :x="E + 54"
      :y="404 + (index - (drawing.toolheadName.length - 1) / 2) * 12"
      >{{ line }}</tspan
    >
  </text>
  <text
    v-if="drawing.extruderTarget !== null"
    id="extruder-temperature"
    :x="E - 42"
    y="426"
    text-anchor="start"
    font-size="9"
    fill="var(--scene-text, #304c65)"
    :data-tooltip="t('Scene.ExtruderTargetTooltip')"
    >{{ t('Scene.ExtruderTarget', { degrees: round1(drawing.extruderTarget) }) }}</text
  >
</template>
