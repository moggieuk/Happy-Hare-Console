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
    <path
      v-if="line.derived"
      class="reference-derived"
      data-part="cut-fragment-span"
      :d="line.derived"
      fill="none"
      :stroke="BORDER"
    />
    <text
      v-bind="line.link"
      :class="line.derived ? 'reference-derived' : undefined"
      :x="line.x"
      :y="line.y"
      :text-anchor="line.d || line.beside ? 'end' : 'start'"
      dominant-baseline="middle"
      :font-size="line.derived ? 9 : 10"
      :fill="MUTED"
    >
      <tspan v-if="line.titled" class="reference-title">{{ line.text }}</tspan>
      <template v-else>{{ line.text }}</template>
    </text>
    <g v-if="line.hint" class="reference-hint">
      <path :d="line.hint.d" fill="none" :stroke="BORDER" />
      <text
        :x="line.hint.x"
        :y="line.hint.y"
        text-anchor="end"
        dominant-baseline="middle"
        font-size="10"
        :fill="MUTED"
        >{{ line.hint.text }}</text
      >
    </g>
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
  <path
    v-if="drawing.pushback"
    class="cut-measurements"
    data-part="cut-pushback-arrow"
    :d="drawing.pushback"
    fill="none"
    :stroke="BORDER"
  />
</template>
