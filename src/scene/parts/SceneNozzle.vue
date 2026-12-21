<!--
  Happy Hare Console
  Scene part: the nozzle

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Filament inside the toolhead: what the last filament left, a cut fragment, the tip arriving and the
        nozzle filling

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import ShapedTip from './ShapedTip.vue'
import TipClip from './TipClip.vue'
import TipEdge from './TipEdge.vue'
import { EXTRUDER_X as E } from '../../core/scene-geometry.ts'
import type { nozzle } from '../model/nozzle.ts'
import { t } from '../../composables/useI18n'

// `center` is the middle of the Bowden's length, once measured: the excess filament is centered over it
defineProps<{ drawing: ReturnType<typeof nozzle>['nozzleDrawing']; center: number | null }>()
const MUTED = 'var(--scene-muted, #6e8190)'
</script>

<template>
  <text
    v-if="drawing.excess"
    id="bowden-excess"
    :x="drawing.excess.x"
    :y="drawing.excess.y"
    font-size="10"
    fill="var(--scene-text, #304c65)"
    :text-anchor="center !== null ? 'middle' : undefined"
  >
    <tspan :x="center ?? drawing.excess.lineX">{{ t('Scene.ExcessFilament') }}</tspan>
    <tspan :x="center ?? drawing.excess.lineX" dy="14">{{ drawing.excess.text }}</tspan>
  </text>
  <template v-if="drawing.residual">
    <path
      id="residual-filament"
      :d="`M${E} ${drawing.residual.top} L${E} ${drawing.nozzleZero}`"
      fill="none"
      :stroke="`#${drawing.residual.color}`"
      stroke-width="7"
    />
    <text
      id="residual-dimension"
      v-bind="drawing.residual.link"
      :x="E + 19"
      y="452"
      text-anchor="start"
      font-size="9"
      :fill="MUTED"
      >{{ t('Scene.Residual', { mm: drawing.residual.mm }) }}</text
    >
  </template>
  <text
    v-if="drawing.retraction"
    id="retraction-dimension"
    :x="E + 19"
    y="462.5"
    text-anchor="start"
    font-size="8"
    :fill="MUTED"
    >{{ drawing.retraction }}</text
  >
  <template v-if="drawing.retained">
    <path
      id="retained-fragment"
      :d="`M${E} ${drawing.retained.top} L${E} ${drawing.retained.bottom}`"
      fill="none"
      :stroke="`#${drawing.retained.color}`"
      stroke-width="7"
    />
    <g v-if="drawing.retained.label" id="cut-fragment-label">
      <path
        v-if="drawing.retained.label.pointer !== null"
        id="cut-fragment-pointer"
        :d="`M${E + 73} ${drawing.retained.label.y} H${E + 65} L${E + 6} ${drawing.retained.label.pointer}`"
        fill="none"
        stroke="var(--scene-border, #96abba)"
      />
      <text
        id="cut-fragment-length"
        :x="E + 76"
        :y="drawing.retained.label.y"
        text-anchor="start"
        dominant-baseline="middle"
        font-size="9"
        :fill="MUTED"
        >{{ drawing.retained.label.text }}</text
      >
    </g>
    <template v-if="drawing.retained.tip">
      <defs>
        <clipPath id="fragment-tip-clip">
          <rect :x="E - 10" :y="drawing.retained.top" width="20" :height="drawing.retained.tip.clipHeight" />
        </clipPath>
      </defs>
      <g clip-path="url(#fragment-tip-clip)"><ShapedTip :tip="drawing.retained.tip.shape" /></g>
    </template>
  </template>
  <path
    v-if="drawing.joint"
    id="cut-joint-gap"
    :d="`M${E - 3.5} ${drawing.joint.y} H${E + 3.5}`"
    stroke="var(--scene-tube, #edf4f8)"
    stroke-width="0.75"
    :opacity="drawing.joint.opacity"
  />
  <!-- The fade is drawn in place of the funnel where it has come down, not over it: a translucent melt is drawn once -->
  <path
    v-if="drawing.funnel"
    id="nozzle-funnel"
    :d="drawing.clip.funnel"
    :fill="drawing.funnel"
    :clip-path="drawing.fill ? 'url(#nozzle-funnel-clip)' : undefined"
  />
  <template v-if="drawing.fill">
    <defs>
      <clipPath id="nozzle-funnel-clip">
        <rect :x="E - 10" :y="drawing.nozzleZero + drawing.fill.height" width="20" height="100" />
      </clipPath>
      <linearGradient
        id="nozzle-fill-gradient"
        gradientUnits="userSpaceOnUse"
        :x1="E"
        :x2="E"
        :y1="drawing.nozzleZero"
        :y2="drawing.fill.bottom"
      >
        <stop :stop-color="`#${drawing.fill.from}`" />
        <stop offset="1" :stop-color="`#${drawing.fill.to}`" />
      </linearGradient>
      <clipPath id="nozzle-fill-clip">
        <rect :x="E - 10" :y="drawing.nozzleZero" width="20" :height="drawing.fill.height" />
      </clipPath>
    </defs>
    <path
      id="nozzle-fill-front"
      :d="drawing.clip.funnel"
      fill="url(#nozzle-fill-gradient)"
      clip-path="url(#nozzle-fill-clip)"
    />
  </template>
  <template v-if="drawing.attached">
    <TipClip id="tip-nozzle-clip" :zero="drawing.nozzleZero" v-bind="drawing.clip" />
    <g :opacity="drawing.tipOpacity" mask="url(#bowden-end-fade)" clip-path="url(#tip-nozzle-clip)">
      <!-- The tip is in front of the melt, not mixed with it: what is behind a translucent one is taken away first -->
      <path
        id="tip-ground"
        :d="`${drawing.attached.hair ?? ''}${drawing.attached.cone}`"
        fill="var(--scene-tube, #edf4f8)"
      />
      <ShapedTip :tip="drawing.attached" />
    </g>
    <template v-if="drawing.edge">
      <TipClip id="tip-edge-clip" :zero="drawing.nozzleZero" v-bind="drawing.clip" />
      <g :opacity="drawing.tipOpacity" mask="url(#bowden-end-fade)" clip-path="url(#tip-edge-clip)">
        <TipEdge :tip="drawing.attached" />
      </g>
    </template>
  </template>
  <path
    id="nozzle-side-shadows"
    :d="drawing.shadows"
    fill="none"
    stroke="color-mix(in srgb, var(--scene-nozzle, #9cafbe), black 50%)"
    stroke-width="0.8"
    stroke-linecap="round"
  />
</template>
