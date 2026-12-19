<!--
  Happy Hare Console
  Scene part: toolhead references

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The toolhead's reference lines, each with its distance from the nozzle, and the cooling tube's
        measurements

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { EXTRUDER_X as E } from '../../core/scene-geometry.ts'
import type { references } from '../model/references.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: ReturnType<typeof references>['referenceDrawing'] }>()
const BORDER = 'var(--scene-border, #96abba)',
  MUTED = 'var(--scene-muted, #6e8190)'
</script>

<template>
  <g v-for="(line, index) in drawing.lines" :key="index" class="toolhead-reference">
    <path v-if="line.d" :d="line.d" fill="none" :stroke="BORDER" :stroke-width="line.titled ? 1 : undefined" />
    <text
      v-bind="line.link"
      :x="line.x"
      :y="line.y"
      :text-anchor="line.d ? 'end' : 'start'"
      dominant-baseline="middle"
      font-size="10"
      :fill="MUTED"
    >
      <tspan v-if="line.titled" class="reference-title">{{ line.text }}</tspan>
      <template v-else>{{ line.text }}</template>
    </text>
    <text
      v-if="line.note"
      id="nozzle-size"
      :x="line.note.x"
      :y="line.note.y"
      text-anchor="end"
      font-size="8"
      :fill="MUTED"
      :data-tooltip="t('Scene.NozzleSizeTooltip')"
      >{{ line.note.text }}</text
    >
  </g>
  <g v-if="drawing.cooling" class="cooling-measurements" :fill="MUTED" font-size="10">
    <path
      :d="`M${E - 25} ${drawing.cooling.startY} H${E - 70} M${E - 25} ${drawing.cooling.endY} H${E - 70}`"
      fill="none"
      :stroke="BORDER"
    />
    <path data-part="cooling-length-arrow" :d="drawing.cooling.arrow" fill="none" :stroke="BORDER" />
    <text
      v-bind="drawing.cooling.position.link"
      :x="E - 76"
      :y="drawing.cooling.startY"
      text-anchor="end"
      dominant-baseline="middle"
      >{{ drawing.cooling.position.text }}</text
    >
    <text
      v-bind="drawing.cooling.length.link"
      :x="E - 63"
      :y="drawing.cooling.length.y"
      text-anchor="end"
      dominant-baseline="middle"
      >{{ drawing.cooling.length.text }}</text
    >
  </g>
  <g v-if="drawing.cut" class="cut-measurements" :fill="MUTED" font-size="10">
    <path
      :d="`M${E + 50} ${drawing.cut.startY} H${E + 62} M${E + 50} ${drawing.cut.endY} H${E + 62}`"
      fill="none"
      :stroke="BORDER"
    />
    <path data-part="cut-fragment-arrow" :d="drawing.cut.arrow" fill="none" :stroke="BORDER" />
    <text v-bind="drawing.cut.pushback.link" :x="E + 66" :y="drawing.cut.startY" dominant-baseline="middle">{{
      drawing.cut.pushback.text
    }}</text>
    <text v-bind="drawing.cut.fragment.link" :x="E + 66" :y="drawing.cut.fragment.y" dominant-baseline="middle">{{
      drawing.cut.fragment.text
    }}</text>
  </g>
</template>
