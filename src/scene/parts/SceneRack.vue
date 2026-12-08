<!--
  Happy Hare Console
  Scene part: the rack of units

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The units side by side: their spools under glass, the gate pills, and each unit's footer with its reader

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { inject } from 'vue'
import NfcReader from './NfcReader.vue'
import SpoolMount from './SpoolMount.vue'
import UnitFooter from './UnitFooter.vue'
import { SCENE_MENU } from './keys.ts'
import { BYPASS } from '../../core/bypass.ts'
import { readerDrawing } from '../nfc-reader.ts'
import type { rack } from '../model/rack.ts'
import { t } from '../../composables/useI18n'

defineProps<{ drawing: NonNullable<ReturnType<typeof rack>['rackDrawing']> }>()
const menu = inject(SCENE_MENU, () => {})
const BODY = 'var(--scene-body, #edf2f6)',
  BORDER = 'var(--scene-border, #96abba)'
</script>

<template>
  <defs>
    <linearGradient id="spool-shelf-fade" x1="0" y1="0" x2="0" y2="1">
      <stop :stop-color="`color-mix(in srgb, ${BODY}, white 18%)`" />
      <stop offset=".12" :stop-color="BODY" />
      <stop offset=".65" :stop-color="BODY" />
      <stop offset="1" :stop-color="BODY" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="spool-glass" x1="0" y1="0" x2=".3" y2="1">
      <stop stop-color="white" stop-opacity=".22" />
      <stop offset=".12" stop-color="white" stop-opacity=".07" />
      <stop offset=".3" stop-color="white" stop-opacity=".02" />
      <stop offset="1" stop-color="black" stop-opacity=".1" />
    </linearGradient>
    <linearGradient id="spool-cabinet" x1="0" y1="0" x2="0" y2="1">
      <stop :stop-color="`color-mix(in srgb, ${BODY}, white 18%)`" />
      <stop offset=".055" :stop-color="BODY" />
      <stop offset="1" :stop-color="`color-mix(in srgb, ${BODY}, black 18%)`" />
    </linearGradient>
    <mask id="outside-mmu" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="2000">
      <rect width="1200" height="2000" fill="white" />
      <path :d="drawing.enclosurePath" fill="black" />
    </mask>
    <clipPath id="spool-cover-clip"><path :d="drawing.enclosurePath" /></clipPath>
  </defs>
  <template v-if="drawing.heating">
    <defs>
      <radialGradient id="mmu-heating-glow" cx=".5" cy=".9" r=".85">
        <stop stop-color="#ffbd59" stop-opacity=".65" />
        <stop offset=".45" stop-color="#ef8d27" stop-opacity=".3" />
        <stop offset="1" stop-color="#e87516" stop-opacity="0" />
      </radialGradient>
    </defs>
    <g data-part="heating-preview" clip-path="url(#spool-cover-clip)" pointer-events="none">
      <rect
        v-for="(glow, index) in drawing.heating"
        :key="index"
        data-part="heating-glow"
        :x="glow.x"
        :y="glow.y"
        :width="glow.width"
        height="105"
        fill="url(#mmu-heating-glow)"
      />
    </g>
  </template>
  <defs>
    <filter id="spool-separation-shadow" x="-30%" y="-20%" width="160%" height="145%">
      <feDropShadow dx="1.2" dy=".8" stdDeviation=".6" flood-color="#000" flood-opacity=".65" />
    </filter>
  </defs>
  <g id="espooler-indicators" clip-path="url(#spool-cover-clip)">
    <template v-for="spool in drawing.spools" :key="spool.index">
      <template v-if="spool.feed">
        <defs>
          <linearGradient
            :id="`spool-feed-fade-${spool.index}`"
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="0"
            :y1="spool.feed.top"
            :y2="spool.feed.bottom"
          >
            <stop :stop-color="`#${spool.feed.color}`" :stop-opacity="spool.feed.opacity" />
            <stop offset="1" :stop-color="`#${spool.feed.color}`" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path
          data-part="virtual-spool-feed"
          :data-gate="spool.index"
          :d="`M${spool.feed.x} ${spool.feed.feedTop} V${spool.feed.bottom}`"
          :stroke="`url(#spool-feed-fade-${spool.index})`"
          stroke-width="7"
          fill="none"
        />
      </template>
      <defs>
        <linearGradient
          :id="`spool-shelf-edge-${spool.index}`"
          gradientUnits="userSpaceOnUse"
          x1="0"
          :y1="spool.shelfY - 3"
          x2="0"
          :y2="spool.shelfY"
        >
          <stop stop-color="white" />
          <stop offset="1" stop-color="black" />
        </linearGradient>
        <mask
          :id="`spool-shelf-mask-${spool.index}`"
          maskUnits="userSpaceOnUse"
          :x="spool.x - 80"
          :y="spool.y - 70"
          width="160"
          height="150"
        >
          <rect
            :x="spool.x - 80"
            :y="spool.y - 70"
            width="160"
            height="150"
            :fill="`url(#spool-shelf-edge-${spool.index})`"
          />
        </mask>
      </defs>
      <g :mask="`url(#spool-shelf-mask-${spool.index})`"><SpoolMount :spool="spool" /></g>
    </template>
  </g>
  <path
    v-if="drawing.lowerHousingPath"
    data-part="spool-lower-housing"
    :d="drawing.lowerHousingPath"
    fill="none"
    :stroke="`color-mix(in srgb, ${BORDER}, transparent 60%)`"
    stroke-width=".6"
  />
  <path
    data-part="spool-glass-cover"
    :d="drawing.glassPath"
    fill="url(#spool-glass)"
    :stroke="`color-mix(in srgb, ${BORDER}, transparent 55%)`"
    stroke-width=".8"
    pointer-events="none"
  />
  <g clip-path="url(#spool-cover-clip)" pointer-events="none">
    <template v-for="divider in drawing.dividers" :key="divider.id">
      <defs>
        <filter
          :id="divider.id"
          filterUnits="userSpaceOnUse"
          :x="divider.x - 8"
          :y="divider.top - 5"
          :width="divider.shift + 16"
          :height="divider.bottom - divider.top + 10"
        >
          <feGaussianBlur stdDeviation="1.3" />
        </filter>
      </defs>
      <g data-part="spool-glass-divider">
        <path
          data-part="spool-divider-shadow"
          :d="divider.d"
          transform="translate(-2.2 0)"
          fill="none"
          stroke="black"
          stroke-opacity=".2"
          stroke-width="3"
          :filter="`url(#${divider.id})`"
        />
        <path :d="divider.d" fill="none" stroke="black" stroke-opacity=".17" stroke-width="2" />
        <path
          :d="divider.d"
          transform="translate(.9 0)"
          fill="none"
          stroke="white"
          stroke-opacity=".18"
          stroke-width="1.1"
        />
      </g>
    </template>
  </g>
  <defs>
    <filter id="spool-glass-soften" x="-5%" y="-25%" width="110%" height="150%">
      <feGaussianBlur stdDeviation=".7" />
    </filter>
    <linearGradient id="spool-glass-reflection">
      <stop stop-color="white" stop-opacity="0" />
      <stop offset=".15" stop-color="white" stop-opacity=".25" />
      <stop offset=".55" stop-color="white" stop-opacity=".08" />
      <stop offset="1" stop-color="white" stop-opacity="0" />
    </linearGradient>
  </defs>
  <path
    v-for="(highlight, index) in drawing.highlights"
    :key="`highlight-${index}`"
    data-part="spool-glass-highlight"
    filter="url(#spool-glass-soften)"
    :d="highlight"
    fill="none"
    stroke="url(#spool-glass-reflection)"
    stroke-width="2"
    stroke-linecap="round"
    pointer-events="none"
  />
  <rect
    v-for="(cabinet, index) in drawing.cabinets"
    :key="`cabinet-${index}`"
    data-part="spool-cabinet"
    :x="cabinet.x"
    :y="cabinet.y"
    :width="cabinet.width"
    height="84"
    rx="6"
    fill="url(#spool-cabinet)"
    :stroke="`color-mix(in srgb, ${BORDER}, transparent 60%)`"
    stroke-width=".6"
  />
  <rect
    v-for="(shelf, index) in drawing.shelves"
    :key="`shelf-${index}`"
    data-part="spool-row-shelf"
    :x="shelf.x"
    :y="shelf.y"
    :width="shelf.width"
    height="49"
    rx="5"
    fill="url(#spool-shelf-fade)"
  />
  <g
    v-for="pill in drawing.pills"
    :key="`pill-${pill.index}`"
    data-part="gate-status-pill"
    :data-gate="pill.index"
    :data-bypass="pill.bypass ? '' : undefined"
    :data-tooltip="pill.tooltip"
    @click="menu(pill.bypass ? BYPASS : pill.index, $event)"
  >
    <rect
      :x="pill.x - pill.half"
      :y="pill.y"
      :width="2 * pill.half"
      height="18"
      rx="9"
      :fill="pill.selected ? '#36ca42' : `color-mix(in srgb, ${BODY}, black 12%)`"
      :stroke="pill.border"
      stroke-width="2"
    />
    <text
      :x="pill.x"
      :y="pill.y + 9"
      dominant-baseline="central"
      text-anchor="middle"
      :font-size="pill.bypass ? 9 : 11"
      font-weight="700"
      :fill="pill.selected ? '#102514' : 'var(--scene-text, #304c65)'"
      >{{ pill.bypass ? t('Scene.BypassPill') : pill.index }}</text
    >
    <g v-if="pill.tool" data-part="gate-tool">
      <rect
        :x="pill.tool.x"
        :y="pill.tool.y"
        :width="pill.tool.width"
        height="11"
        rx="5.5"
        :fill="`color-mix(in srgb, ${BODY}, black 12%)`"
      />
      <text
        :x="pill.tool.x + pill.tool.width / 2"
        :y="pill.tool.y + 5.5"
        dominant-baseline="central"
        text-anchor="middle"
        font-size="8"
        font-weight="600"
        fill="var(--scene-muted, #6e8190)"
        >{{ pill.tool.label }}</text
      >
    </g>
  </g>
  <template v-for="footer in drawing.footers" :key="`footer-${footer.key}`">
    <UnitFooter v-if="footer.strip" :strip="footer.strip" />
    <NfcReader v-if="footer.reader" :reader="readerDrawing(footer.reader)" />
  </template>
</template>
